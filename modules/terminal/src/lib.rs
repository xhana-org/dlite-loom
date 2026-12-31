//! A terminal tab's shell: run in a PTY, read through a VT engine (alacritty_terminal), shown as
//! frames of styled rows, and typed into. One session per tab, each with its own shell, screen
//! and writer; readers get the rows they lack by revision.

mod command_line;
mod display;
mod input;
mod shell_marks;
pub use command_line::CommandLine;
pub use display::{Frame, TerminalUpdate};
pub use input::Input;

use alacritty_terminal::{
    Term,
    event::{Event, EventListener, WindowSize},
    grid::Dimensions,
    term::Config,
    vte::ansi::Processor,
};
use loom_contract::Shell;
use serde::Serialize;
use shell_marks::{Mark, Piece};
use std::{
    collections::HashMap,
    io::{Read, Write},
    sync::{
        Arc, Condvar, Mutex,
        atomic::{AtomicU64, Ordering},
        mpsc::{SyncSender, sync_channel},
    },
    thread,
    time::{Duration, Instant},
};

type Result<T> = std::result::Result<T, &'static str>;
const HISTORY_LIMIT: usize = 512;
/// Output a waiting reader is woken by is gathered this long, so a burst goes out as one update.
const GATHER: Duration = Duration::from_millis(16);
/// Live sessions at once, one per terminal tab. Starting one more is refused.
pub const MAX_SESSIONS: usize = 64;

/// Summary of a running terminal tab for the sidebar: its shell and last entered command.
#[derive(Serialize, Clone, PartialEq, Eq, Debug)]
pub struct TerminalIdentity {
    pub shell: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_command: Option<String>,
}

const MAX_COMMAND_TITLE_CHARS: usize = 120;

/// What is typed now goes to a program that hides it, as a password prompt does: the terminal says so
/// (`hidden`, from `Shell::hides_input`), or, where it cannot tell (Windows, a program over ssh), the
/// line asks for one. The one answer the tab's name, the app's command history and the command bar's
/// mask go by.
fn secret_input(hidden: Option<bool>, e: &Engine) -> bool {
    !e.ended && (hidden == Some(true) || !e.shell.at_prompt && command_line::asks_secret(&e.term))
}

fn clean_command_title(raw: &str) -> Option<String> {
    if raw.starts_with(' ') {
        return None;
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains(['\r', '\n']) {
        return None;
    }
    Some(trimmed.chars().take(MAX_COMMAND_TITLE_CHARS).collect())
}

#[derive(Clone, Copy)]
struct Size(u16, u16);
impl Dimensions for Size {
    fn columns(&self) -> usize {
        self.0 as usize
    }
    fn screen_lines(&self) -> usize {
        self.1 as usize
    }
    fn total_lines(&self) -> usize {
        self.screen_lines()
    }
}

/// The terminal's own answers to the program (cursor reports, colors, size) go to the PTY.
struct Replies {
    tx: SyncSender<Vec<u8>>,
    size: Arc<Mutex<Size>>,
}
impl EventListener for Replies {
    fn send_event(&self, e: Event) {
        let reply = match e {
            Event::PtyWrite(s) => s,
            Event::ColorRequest(i, f) => f(display::palette(i)),
            Event::TextAreaSizeRequest(f) => {
                let Size(num_cols, num_lines) = *self.size.lock().unwrap();
                f(WindowSize { num_cols, num_lines, cell_width: 8, cell_height: 22 })
            }
            _ => return,
        };
        let _ = self.tx.send(reply.into_bytes());
    }
}

struct Engine {
    term: Term<Replies>,
    parser: Processor,
    scanner: shell_marks::Scanner,
    shell: shell_marks::ShellState,
    dirty: bool,
    ended: bool,
    /// Set by `Console::rest`; runs once at the next output.
    wake: Option<Box<dyn FnOnce() + Send>>,
    /// Notified whenever the screen may have changed, for readers waiting on it (`Console::next_update`).
    changed: Arc<Condvar>,
}
impl Engine {
    fn feed(&mut self, bytes: &[u8]) {
        let Self { term, parser, scanner, shell, .. } = self;
        scanner.scan(bytes, |piece| match piece {
            Piece::Output(bytes) => parser.advance(term, bytes),
            Piece::Mark(Mark::Prompt) => {
                shell.seen = true;
                shell.at_prompt = true;
                shell.line = None;
                shell.typed = Some(CommandLine::default());
            }
            Piece::Mark(Mark::Input) => shell.line = command_line::Start::at_cursor(term, true),
            Piece::Mark(Mark::Command) => {
                shell.at_prompt = false;
                shell.typed = None;
            }
            Piece::Mark(Mark::Done { failed }) => {
                shell.at_prompt = false;
                shell.typed = None;
                shell.failed = failed;
            }
            Piece::Mark(Mark::Directory(path)) => shell.directory = Some(path),
        });
        self.touch();
    }
    /// The screen may have changed: the next capture takes it, and waiting readers wake.
    fn touch(&mut self) {
        self.dirty = true;
        self.changed.notify_all();
    }
    /// Ends a synchronized update (`?2026h`) the program never closed in time.
    fn flush_sync(&mut self) {
        if self.parser.sync_timeout().sync_timeout().is_some_and(|t| t <= Instant::now() || self.ended) {
            self.parser.stop_sync(&mut self.term);
            self.dirty = true;
        }
    }
}

/// Who types into a session.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Writer {
    Desktop,
    /// A paired device, by its id.
    Device(String),
}

/// A session stays with its active writer until idle.
pub const HOLD: std::time::Duration = std::time::Duration::from_secs(5);

/// The last writer of a session and when it typed.
#[derive(Default)]
struct Hold(Option<(Writer, Instant)>);

impl Hold {
    /// Whether `by` may type now; if so it becomes the writer.
    fn take(&mut self, by: &Writer, now: Instant) -> bool {
        if let Some((writer, at)) = &self.0
            && writer != by
            && now.duration_since(*at) < HOLD
        {
            return false;
        }
        self.0 = Some((by.clone(), now));
        true
    }
}

struct Session<P> {
    shell: P,
    engine: Arc<Mutex<Engine>>,
    size: Arc<Mutex<Size>>,
    tx: SyncSender<Vec<u8>>,
    hold: Hold,
    /// What relative links resolve against: the shell's reported folder, or a prompt's.
    directory: display::Directory,
    /// The last command entered at the shell prompt.
    last_command: Option<String>,
    /// `Shell::hides_input` at the last capture: it changes without output.
    hidden: Option<bool>,
    /// The last capture and its revision; a capture that differs gets a new revision.
    frame: Option<Arc<Frame>>,
    revision: u64,
}

/// Terminal sessions by tab id. The map lock is held only to find or swap a session, so one
/// tab's work never waits on another's.
pub struct Console<P>(Mutex<HashMap<String, Arc<Mutex<Session<P>>>>>);
impl<P> Default for Console<P> {
    fn default() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

impl<P: Shell> Console<P>
where
    P::Reader: Read + Send + 'static,
    P::Writer: Write + Send + 'static,
{
    fn session(&self, tab: &str) -> Result<Arc<Mutex<Session<P>>>> {
        self.0.lock().unwrap().get(tab).cloned().ok_or("closed")
    }

    /// Starts the tab's shell in `directory` with `env` added, or lets a running one be shown again.
    /// `shell` is this tab's own (empty: the one the computer picks); None: the settings' `terminal.shell`.
    /// Returns true when a new shell process was started.
    pub fn start(&self, tab: &str, shell: Option<&str>, cols: u16, rows: u16, directory: Option<&P::Directory>, env: &[(&str, &str)]) -> Result<bool> {
        let mut sessions = self.0.lock().unwrap();
        if let Some(s) = sessions.get(tab) {
            if !s.lock().unwrap().engine.lock().unwrap().ended {
                return Ok(false);
            }
        } else if sessions.len() >= MAX_SESSIONS {
            return Err("sessions");
        }
        let initial = Size(cols.clamp(10, 320), rows.clamp(3, 120));
        let (shell, mut reader, mut writer) = match shell {
            Some(shell) => P::open(shell, initial.0, initial.1, directory, env),
            None => P::open(&loom_policy::store().terminal_shell(), initial.0, initial.1, directory, env),
        }?;
        let (tx, rx) = sync_channel::<Vec<u8>>(64);
        let size = Arc::new(Mutex::new(initial));
        let replies = Replies { tx: tx.clone(), size: size.clone() };
        let term = Term::new(Config { scrolling_history: HISTORY_LIMIT, kitty_keyboard: true, ..Config::default() }, &initial, replies);
        let engine = Arc::new(Mutex::new(Engine {
            term,
            parser: Processor::new(),
            scanner: Default::default(),
            shell: Default::default(),
            dirty: true,
            ended: false,
            wake: None,
            changed: Default::default(),
        }));
        // One writer thread: user input and the terminal's replies never interleave mid-write.
        thread::spawn(move || {
            for bytes in rx {
                if writer.write_all(&bytes).and_then(|_| writer.flush()).is_err() {
                    break;
                }
            }
        });
        let output = engine.clone();
        thread::spawn(move || {
            let mut buf = [0; 16384];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let wake = {
                            let mut e = output.lock().unwrap();
                            e.feed(&buf[..n]);
                            e.wake.take()
                        };
                        if let Some(wake) = wake {
                            wake();
                        }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            let wake = {
                let mut e = output.lock().unwrap();
                e.ended = true;
                e.touch();
                e.wake.take()
            };
            if let Some(wake) = wake {
                wake();
            }
        });
        let replaced = sessions.insert(tab.to_owned(), Arc::new(Mutex::new(Session {
            shell,
            engine,
            size,
            tx,
            hold: Hold::default(),
            directory: Default::default(),
            last_command: None,
            hidden: None,
            frame: None,
            revision: 0,
        })));
        drop(sessions);
        drop(replaced);
        Ok(true)
    }

    /// Running terminal summaries (shell name and last command) for the requested tab ids.
    pub fn identities(&self, tabs: &[String]) -> HashMap<String, TerminalIdentity> {
        let sessions: Vec<(String, Arc<Mutex<Session<P>>>)> = {
            let map = self.0.lock().unwrap();
            tabs.iter()
                .filter_map(|tab| map.get(tab).map(|s| (tab.clone(), s.clone())))
                .collect()
        };
        sessions
            .into_iter()
            .map(|(tab, session)| {
                let s = session.lock().unwrap();
                (tab, TerminalIdentity {
                    shell: s.shell.name().to_owned(),
                    last_command: s.last_command.clone(),
                })
            })
            .collect()
    }

    /// Ends the tab's shell (the shell process is killed when its session drops).
    pub fn close(&self, tab: &str) {
        let removed = self.0.lock().unwrap().remove(tab);
        drop(removed);
    }

    /// Ends every shell, as the app quits.
    pub fn close_all(&self) {
        let removed: Vec<_> = self.0.lock().unwrap().drain().collect();
        drop(removed);
    }

    /// Opens `target` only if the tab's screen shows it as a link.
    pub fn open_link<T>(&self, tab: &str, target: &str, open: impl FnOnce(&str) -> Result<T>) -> Result<T> {
        let shown = self.session(tab).is_ok_and(|s| s.lock().unwrap().frame.as_ref().is_some_and(|f| f.links().any(|l| l == target)));
        if !shown {
            return Err("link");
        }
        open(target)
    }

    /// Types into the tab's shell. Another writer gets `held` while the session's active writer
    /// typed within `HOLD`; a resize follows the size setting and is nobody's typing.
    /// Returns true when the tab's last entered command changed.
    pub fn input(&self, tab: &str, by: &Writer, input: Input) -> Result<bool> {
        let session = self.session(tab)?;
        let mut guard = session.lock().unwrap();
        let s = &mut *guard;
        let mut e = s.engine.lock().unwrap();
        if e.ended {
            return Err("closed");
        }
        if let Input::Resize { cols, rows } = input {
            let next = Size(cols.clamp(10, 320), rows.clamp(3, 120));
            if !s.shell.resize(next.0, next.1) {
                return Err("resize");
            }
            *s.size.lock().unwrap() = next;
            e.term.resize(next);
            e.touch();
            return Ok(false);
        }
        if !s.hold.take(by, Instant::now()) {
            return Err("held");
        }
        if let Input::Click { x, y } | Input::Wheel { x, y, .. } = input {
            let size = s.size.lock().unwrap();
            if x == 0 || y == 0 || x > size.0 || y > size.1 {
                return Err("mouse");
            }
        }
        // A shell that marks only its prompt has drawn it by the time someone types.
        if e.shell.at_prompt && e.shell.line.is_none() {
            e.shell.line = command_line::Start::at_cursor(&e.term, false);
        }
        let entered = matches!(&input, Input::Submit(_))
            || matches!(&input, Input::Key { key, ctrl: false, alt: false, .. } if key == "Enter");
        let submitted = if entered && e.shell.at_prompt && !secret_input(s.shell.hides_input(), &e) {
            match &input {
                Input::Submit(text) => clean_command_title(text),
                _ => e
                    .shell
                    .typed
                    .as_ref()
                    .map(|l| l.text.clone())
                    .or_else(|| e.shell.line.as_ref().and_then(|start| start.read(&e.term)).map(|l| l.text))
                    .and_then(|text| clean_command_title(&text)),
            }
        } else {
            None
        };
        let next_typed = if entered || !e.shell.at_prompt {
            None
        } else {
            let base = e
                .shell
                .typed
                .clone()
                .or_else(|| e.shell.line.as_ref().and_then(|start| start.read(&e.term)));
            base.and_then(|line| line.apply_input(&input))
        };
        let bytes = input.encode(*e.term.mode())?;
        s.tx.try_send(bytes).map_err(|_| "busy")?;
        let mut changed = false;
        if let Some(cmd) = submitted
            && s.last_command.as_deref() != Some(cmd.as_str())
        {
            s.last_command = Some(cmd);
            changed = true;
        }
        // The command runs until the shell marks its next prompt.
        if entered {
            e.shell.at_prompt = false;
            e.shell.typed = None;
            e.touch();
        } else if e.shell.at_prompt {
            e.shell.typed = next_typed;
        }
        Ok(changed)
    }

    /// For a tab whose reader holds `revision`: when nothing new waits to be read, keeps
    /// `wake` to run once at the shell's next output and returns true, so the reader can stop
    /// reading until then.
    pub fn rest(&self, tab: &str, revision: u64, wake: impl FnOnce() + Send + 'static) -> bool {
        let Ok(session) = self.session(tab) else { return false };
        let s = session.lock().unwrap();
        let mut e = s.engine.lock().unwrap();
        let quiet = !e.dirty && !e.ended && e.parser.sync_timeout().sync_timeout().is_none() && s.revision == revision
            && s.shell.hides_input() == s.hidden;
        if quiet {
            e.wake = Some(Box::new(wake));
        }
        quiet
    }

    /// What a reader holding the frame of `revision` (0: none) lacks: None when that is still the
    /// screen; else the screen without the rows it already has at the top.
    pub fn terminal_update(&self, tab: &str, revision: u64) -> Option<TerminalUpdate> {
        let session = self.session(tab).ok()?;
        let mut s = session.lock().unwrap();
        let base = (revision != 0 && revision == s.revision).then(|| s.frame.clone()).flatten();
        Self::capture(&mut s);
        if base.is_some() && s.revision == revision {
            return None;
        }
        let frame = Frame::clone(s.frame.as_deref()?);
        Some(frame.terminal_update(s.revision, base.as_deref()))
    }

    /// As `terminal_update`, but while the screen is still the one of `revision`, waits up to `wait` for
    /// it to change before answering (None when it did not). `closed` when the tab has no shell.
    pub fn next_update(&self, tab: &str, revision: u64, wait: Duration) -> Result<Option<TerminalUpdate>> {
        let engine = self.session(tab)?.lock().unwrap().engine.clone();
        if let Some(update) = self.terminal_update(tab, revision) {
            return Ok(Some(update));
        }
        let changed = {
            let deadline = Instant::now() + wait;
            let mut e = engine.lock().unwrap();
            let signal = e.changed.clone();
            // An unclosed synchronized update ends by time, not by output.
            while !e.dirty && e.parser.sync_timeout().sync_timeout().is_none() {
                let left = deadline.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    break;
                }
                e = signal.wait_timeout(e, left).unwrap().0;
            }
            e.dirty || e.parser.sync_timeout().sync_timeout().is_some()
        };
        if !changed {
            return Ok(None);
        }
        thread::sleep(GATHER);
        Ok(self.terminal_update(tab, revision))
    }

    /// Captures the screen when it changed since the last capture.
    fn capture(s: &mut Session<P>) {
        static NEXT: AtomicU64 = AtomicU64::new(1);
        let mut e = s.engine.lock().unwrap();
        e.flush_sync();
        let hidden = s.shell.hides_input();
        if hidden != s.hidden {
            s.hidden = hidden;
            e.dirty = true;
        }
        if !e.dirty && s.frame.is_some() {
            return;
        }
        e.dirty = false;
        if let Some(path) = &e.shell.directory {
            s.directory.path.clone_from(path);
            s.directory.from_shell = true;
        }
        let mut frame = Frame::capture(&e.term, e.ended, s.frame.as_deref(), &mut s.directory);
        frame.shell_prompt = e.shell.seen && e.shell.at_prompt;
        frame.command_failed = e.shell.failed;
        frame.secret_input = secret_input(hidden, &e);
        if frame.shell_prompt && !e.ended {
            frame.command_line = match &e.shell.line {
                Some(start) => start.read(&e.term),
                None => Some(Default::default()),
            };
        }
        if s.frame.as_deref() != Some(&frame) {
            s.revision = NEXT.fetch_add(1, Ordering::Relaxed);
            s.frame = Some(Arc::new(frame));
        }
    }
}

#[cfg(test)]
mod tests;
