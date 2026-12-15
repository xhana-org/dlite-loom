mod patterns;
pub use patterns::{load_patterns, DEFAULT_PATTERNS};
mod display;
mod input;
mod launch;
pub use launch::{shell_env, Catalog, Choice, CustomAgents, CustomEntry};
mod reports;
mod shell_marks;
pub use display::{AgentKnown, AgentWait, ChatStore, ChatView, Frame, Unsent};
pub use loom_contract::{AgentCall, ChatCursor};
use loom_contract::ChatOrigin;
pub use input::Input;

use alacritty_terminal::{
    Term,
    event::{Event, EventListener, WindowSize},
    grid::Dimensions,
    term::Config,
    vte::ansi::Processor,
};
use loom_contract::{Agent, AgentSessions, Shell};
use shell_marks::{Mark, Piece};
use std::{
    collections::HashMap,
    io::{Read, Write},
    sync::{
        Arc, Mutex,
        mpsc::{SyncSender, sync_channel},
    },
    thread,
    time::Instant,
};

type Result<T> = std::result::Result<T, &'static str>;
const HISTORY_LIMIT: usize = 512;
/// Live sessions at once, one per sidebar tab. Starting one more is refused.
pub const MAX_SESSIONS: usize = 64;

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
type WriteRequest = (Vec<u8>, Option<display::Submission>, Option<SyncSender<()>>);
struct Replies {
    tx: SyncSender<WriteRequest>,
    size: Arc<Mutex<Size>>,
}
impl EventListener for Replies {
    fn send_event(&self, e: Event) {
        let reply = match e {
            Event::PtyWrite(s) => s,
            Event::ColorRequest(i, f) => f(display::palette(i)),
            Event::TextAreaSizeRequest(f) => {
                let Size(num_cols, num_lines) = *self.size.lock().unwrap();
                f(WindowSize {
                    num_cols,
                    num_lines,
                    cell_width: 8,
                    cell_height: 22,
                })
            }
            _ => return,
        };
        let _ = self.tx.send((reply.into_bytes(), None, None));
    }
}
struct Engine {
    term: Term<Replies>,
    parser: Processor,
    scanner: shell_marks::Scanner,
    shell: shell_marks::ShellState,
    dirty: bool,
    ended: bool,
    /// When the program last wrote to the screen; a still screen means the agent is idle.
    output_at: Instant,
    /// Set by `Console::rest`; runs once at the next output.
    wake: Option<Box<dyn FnOnce() + Send>>,
}
impl Running {
    fn new(agent: Agent, directory: Option<String>, first_turn: u64) -> Self {
        let now = now_ms();
        Self { agent, directory, since_ms: now, first_turn, told_ms: now, next_read: Instant::now() }
    }
}
impl Engine {
    fn feed(&mut self, bytes: &[u8]) {
        let Self { term, parser, scanner, shell, output_at, .. } = self;
        scanner.scan(bytes, |piece| match piece {
            Piece::Output(bytes) => {
                *output_at = Instant::now();
                parser.advance(term, bytes);
            }
            Piece::Mark(Mark::Prompt) => {
                shell.seen = true;
                shell.at_prompt = true;
                shell.input = None;
            }
            Piece::Mark(Mark::Input) => shell.input = Some(display::input_position(term)),
            Piece::Mark(Mark::Command) => {
                shell.at_prompt = false;
                shell.input = None;
            }
            Piece::Mark(Mark::Directory(path)) => shell.directory = Some(path),
        });
        self.dirty = true;
    }
    fn flush_sync(&mut self) {
        if self
            .parser
            .sync_timeout()
            .sync_timeout()
            .is_some_and(|t| t <= Instant::now() || self.ended)
        {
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

#[derive(Default)]
struct WriteLog {
    entries: Vec<display::Submission>,
    changed: bool,
}

/// Text sent to an initially empty agent editor. Navigation and editing keys
/// hand ownership of the draft back to the TUI until the next submission.
#[derive(Default)]
enum TerminalDraft {
    #[default]
    Ready,
    Appending(String),
    Editing,
}

impl TerminalDraft {
    fn sent(&mut self, input: &Input, previous: Option<&Frame>) {
        match input {
            Input::Text(text) | Input::Paste(text) => {
                if matches!(self, Self::Ready) {
                    *self = if previous.and_then(Frame::editor_draft).as_deref() == Some("") {
                        Self::Appending(String::new())
                    } else {
                        Self::Editing
                    };
                }
                if let Self::Appending(draft) = self {
                    if draft.len() + text.len() <= 65536 {
                        draft.push_str(text);
                    } else {
                        *self = Self::Editing;
                    }
                }
            }
            Input::Submit(_) => *self = Self::Ready,
            Input::Key { key, ctrl: false, alt: false, shift: false } if key == "Enter" => *self = Self::Ready,
            Input::Click { .. } if matches!(self, Self::Ready) => {}
            Input::Wheel { .. } => {}
            _ => *self = Self::Editing,
        }
    }
}

struct Session<P> {
    directory: display::Directory,
    cadence: display::ChatCadence,
    view_changed: bool,
    startup: display::startup::Startup,
    menu_revision: u32,
    terminal_draft: TerminalDraft,
    hold: Hold,
    reports: reports::Reports,
    shell: P,
    engine: Arc<Mutex<Engine>>,
    size: Arc<Mutex<Size>>,
    tx: SyncSender<WriteRequest>,
    previous: Option<Arc<Frame>>,
    submitted: Arc<Mutex<WriteLog>>,
    /// Submissions numbered so far; the next one gets this number.
    turns: u64,
    /// The choice this window started the running agent with, including switches still
    /// waiting in `queue`; cleared at the next shell prompt.
    launched: Option<Choice>,
    /// The choice the agent runs now: `launched` without the switches still waiting.
    applied: Option<Choice>,
    /// Which parts of `applied` are known rather than left blank.
    known: AgentKnown,
    /// The agent the shell's marks say was started at the prompt, whose log `follow` reads.
    running: Option<Running>,
    /// The agent that ran last, once back at the prompt: its log still tells what its turns did.
    last_run: Option<Running>,
    queue: launch::Queue,
    /// Chat turns frozen out of the grid; the writer side of `chat`.
    archive: display::Archive,
    /// What chat readers see, published by `archive`.
    chat: Arc<ChatStore>,
    /// The agent shows its tool details after its expand key; the next prompt hides them first.
    detail: bool,
    /// The last prompts the queue gave up on.
    unsent: Option<Unsent>,
}
/// A model or effort picked in chat while the agent this window started runs: the CLI's own
/// commands wait for the agent to be idle with an empty editor. A change the CLI cannot make
/// itself, or one for another agent, waits for the next launch instead.
fn switch(launched: &mut Option<Choice>, applied: Option<&Choice>, queue: &mut launch::Queue, choice: Choice) {
    if queue.has_prompt() {
        return;
    }
    let Some(lines) = applied.and_then(|applied| applied.switch_lines(&choice)) else {
        return;
    };
    if lines.is_empty() {
        queue.clear();
    } else {
        queue.wait(lines, Instant::now());
    }
    *launched = Some(choice);
}
/// An agent started at the shell prompt, by a chat send or by typing its command.
struct Running {
    agent: Agent,
    /// The folder the shell reported when the agent started.
    directory: Option<String>,
    /// When it started, Unix milliseconds.
    since_ms: i64,
    /// The first submission sent to it; earlier ones went to the shell.
    first_turn: u64,
    /// When this window last told the agent its model or effort; older log lines are stale.
    told_ms: i64,
    next_read: Instant,
}
/// How often the agent's own log is read for its model and effort.
const FOLLOW: std::time::Duration = std::time::Duration::from_secs(2);
fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}
/// Terminal sessions by tab id. Each has its own shell, screen, chat pacing and queues; the map
/// lock is held only to find or swap a session, so one tab's work never waits on another's.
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
    /// Starts the tab's shell in `directory`, or lets a running one be shown again.
    pub fn start(&self, tab: &str, cols: u16, rows: u16, directory: Option<&P::Directory>) -> Result<()> {
        let mut sessions = self.0.lock().unwrap();
        if let Some(s) = sessions.get(tab) {
            let mut s = s.lock().unwrap();
            if !s.engine.lock().unwrap().ended {
                s.previous = None;
                return Ok(());
            }
        } else if sessions.len() >= MAX_SESSIONS {
            return Err("sessions");
        }
        let initial = Size(cols.clamp(10, 320), rows.clamp(3, 120));
        let (shell, mut reader, mut writer) = P::open(initial.0, initial.1, directory).ok_or("start")?;
        let (tx, rx) = sync_channel::<WriteRequest>(64);
        let size = Arc::new(Mutex::new(initial));
        let replies = Replies {
            tx: tx.clone(),
            size: size.clone(),
        };
        let term = Term::new(
            Config {
                scrolling_history: HISTORY_LIMIT,
                kitty_keyboard: true,
                ..Config::default()
            },
            &initial,
            replies,
        );
        let engine = Arc::new(Mutex::new(Engine {
            term,
            parser: Processor::new(),
            scanner: Default::default(),
            shell: Default::default(),
            dirty: true,
            ended: false,
            output_at: Instant::now(),
            wake: None,
        }));
        let submitted = Arc::new(Mutex::new(WriteLog::default()));
        let written = submitted.clone();
        thread::spawn(move || {
            for (bytes, entry, report) in rx {
                if writer
                    .write_all(&bytes)
                    .and_then(|_| writer.flush())
                    .is_err()
                {
                    break;
                }
                if let Some(receipt) = report {
                    let _ = receipt.try_send(());
                }
                if let Some(entry) = entry {
                    let mut log = written.lock().unwrap();
                    if log.entries.len() == HISTORY_LIMIT {
                        log.entries.remove(0);
                    }
                    log.entries.push(entry);
                    log.changed = true;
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
                e.dirty = true;
                e.wake.take()
            };
            if let Some(wake) = wake {
                wake();
            }
        });
        let replaced = sessions.insert(tab.to_owned(), Arc::new(Mutex::new(Session {
            directory: Default::default(),
            cadence: Default::default(),
            view_changed: false,
            turns: 0,
            startup: Default::default(),
            menu_revision: 0,
            terminal_draft: TerminalDraft::Ready,
            hold: Hold::default(),
            reports: Default::default(),
            shell,
            engine,
            size,
            tx,
            previous: None,
            submitted,
            launched: None,
            applied: None,
            known: Default::default(),
            running: None,
            last_run: None,
            queue: Default::default(),
            archive: Default::default(),
            chat: Default::default(),
            detail: false,
            unsent: None,
        })));
        drop(sessions);
        drop(replaced);
        Ok(())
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
    pub fn open_link<T>(&self, tab: &str, target:&str, open:impl FnOnce(&str)->Result<T>)->Result<T>{
        let shown = self.session(tab).is_ok_and(|s| s.lock().unwrap().cadence.shows_link(target));
        if !shown {
            return Err("link");
        }
        open(target)
    }
    pub fn input(&self, tab: &str, input: Input) -> Result<()> {
        self.input_with_catalog(tab, &Writer::Desktop, input, || Err("choice"))
    }
    /// Other writers receive held while the session is active.
    pub fn input_with_catalog(&self, tab: &str, by: &Writer, input: Input, load: impl FnOnce() -> Result<CustomAgents>) -> Result<()> {
        // Only an effort outside the bundled list needs the saved catalog. Read before locking the PTY.
        let custom = match &input {
            Input::Launch(choice)
                if !choice.effort.is_empty() && choice.command().is_err() => Some(load()?),
            _ => None,
        };
        let session = self.session(tab)?;
        let mut guard = session.lock().unwrap();
        let s = &mut *guard;
        let mut e = s.engine.lock().unwrap();
        if e.ended {
            return Err("closed");
        }
        // A resize follows the size setting, not anyone's typing.
        if !matches!(input, Input::Resize { .. }) && !s.hold.take(by, Instant::now()) {
            return Err("held");
        }
        let input = match input {
            Input::StartupKey { revision, key } => {
                if !s.startup.asking() || e.dirty || e.shell.at_prompt || revision != s.menu_revision
                    || s.previous.as_ref().and_then(|f| f.startup_menu) != Some(revision)
                    || !matches!(key.as_str(), "Enter" | "ArrowUp" | "ArrowDown" | "Escape")
                        && !(s.startup.binary() && matches!(key.as_str(), "y" | "n"))
                {
                    return Err("stale_menu");
                }
                Input::Key { key, shift: false, ctrl: false, alt: false }
            }
            other => other,
        };
        match input {
            Input::QueueReport(text) => {
                s.reports.enqueue(text)?;
                e.dirty = true;
                return Ok(());
            }
            Input::DismissBackup => {
                s.reports.dismiss()?;
                e.dirty = true;
                return Ok(());
            }
            Input::SendReports => {
                if e.dirty {
                    return Err("editor");
                }
                s.reports
                    .begin(s.previous.as_ref().ok_or("editor")?, *e.term.mode(), &s.tx)?;
                e.dirty = true;
                return Ok(());
            }
            _ if s.reports.busy() => return Err("sending"),
            Input::Switch(choice) => {
                switch(&mut s.launched, s.applied.as_ref(), &mut s.queue, choice);
                e.dirty = true;
                return Ok(());
            }
            // A send typed after a model or effort switch waits behind it, except an answer to a
            // menu the agent shows before its conversation starts (trust, update).
            Input::Submit(prompt) if !s.queue.is_empty() && !s.startup.asking() => {
                s.queue.push(launch::Line::prompt(prompt), Instant::now());
                e.dirty = true;
                return Ok(());
            }
            _ => {}
        }
        // A new session: the agent's command typed at the shell's own prompt, as the user would.
        let mut launched = None;
        let input = match input {
            Input::Launch(choice) => {
                if !(e.shell.seen && e.shell.at_prompt) {
                    return Err("launch");
                }
                if e.shell.input.and_then(|at| display::shell_command(&e.term, at)).is_some_and(|s| !s.is_empty()) {
                    return Err("draft");
                }
                let command = choice.command_with(custom.as_ref())?;
                launched = Some(choice);
                Input::Submit(command)
            }
            other => other,
        };
        // The running agent: the one this window started, or the one the user typed.
        let provider = s.launched.as_ref().map(|c| c.provider.clone())
            .or_else(|| s.startup.agent.map(|a| a.key().to_owned()));
        let expand = provider.as_deref().and_then(launch::expand_key);
        let mut prefix = Vec::new();
        let input = match input {
            Input::Expand => {
                // At the shell's own prompt the key would reach the shell, not an agent.
                if e.shell.seen && e.shell.at_prompt {
                    return Err("expand");
                }
                let key = expand.ok_or("expand")?;
                s.detail = !s.detail;
                key
            }
            // The agent's own key typed in the terminal view toggles the same details.
            Input::Key { ref key, ctrl, shift: false, alt: false }
                if matches!(&expand, Some(Input::Key { key: k, ctrl: c, .. }) if k == key && *c == ctrl) =>
            {
                s.detail = !s.detail;
                input
            }
            // A prompt goes to the agent's editor, which its details view hides.
            Input::Submit(text) if s.detail => {
                if let Some(key) = expand {
                    prefix = key.encode(*e.term.mode())?;
                }
                s.detail = false;
                Input::Submit(text)
            }
            other => other,
        };
        let input = match input {
            Input::ChatClick { y, offset, text } => {
                let x = display::click_column(&e.term, y, offset, &text).ok_or("mouse")?;
                Input::Click { x, y }
            }
            other => other,
        };
        if let Input::Click { x, y } | Input::Wheel { x, y, .. } = input {
            let size = s.size.lock().unwrap();
            if x==0 || y==0 || x>size.0 || y>size.1 { return Err("mouse") }
        }
        if let Input::Resize { cols, rows } = input {
            let next = Size(cols.clamp(10, 320), rows.clamp(3, 120));
            if !s.shell.resize(next.0, next.1) {
                return Err("resize");
            }
            *s.size.lock().unwrap() = next;
            e.term.resize(next);
            s.previous = None;
            e.dirty = true;
            return Ok(());
        }
        // An agent may repaint the last keystrokes after Enter has reached its PTY.
        let typed = match &input {
            Input::Key { key, ctrl: false, alt: false, shift: false } if key == "Enter" && !s.startup.asking() => {
                match &s.terminal_draft {
                    TerminalDraft::Appending(text) if !e.shell.at_prompt => Some(text.clone()),
                    _ => Frame::capture_in(&e.term, e.ended, s.previous.as_deref(), &[], &mut Default::default()).typed(),
                }
            }
            _ => None,
        };
        let mut submitted = match &input {
            // A launch command the app wrote is the engine's, not the user's words.
            Input::Submit(text) if text.len() <= 65536 => {
                display::Submission::new(text, if launched.is_some() { ChatOrigin::Engine } else { ChatOrigin::Chat })
            }
            _ => typed.as_deref().and_then(|text| display::Submission::new(text, ChatOrigin::Terminal)),
        };
        if let Some(entry) = submitted.as_mut() {
            entry.turn = s.turns;
            entry.before = s.previous.as_deref().map(|f| Arc::new(f.before_send())).unwrap_or_default();
            s.turns += 1;
        }
        let turn = submitted.as_ref().map_or(s.turns, |entry| entry.turn);
        let entered = matches!(&input, Input::Submit(_))
            || matches!(&input, Input::Key { key, .. } if key == "Enter");
        let shell = e.shell.seen.then(|| display::startup::ShellView {
            at_prompt: e.shell.at_prompt,
            command: e.shell.input.and_then(|at| display::shell_command(&e.term, at)),
        });
        // A shell that marks only its prompt: the first keystroke shows where the command starts.
        if e.shell.at_prompt
            && e.shell.input.is_none()
            && !entered
            && matches!(&input, Input::Text(_) | Input::Paste(_) | Input::Key { .. })
        {
            e.shell.input = Some(display::input_position(&e.term));
        }
        let mut startup_input = (!s.startup.started || matches!(&input, Input::Submit(_) | Input::Key {key:_,..})).then(|| input.clone());
        // Enter in the terminal view while an agent runs sends the agent's draft, not a shell
        // command; the shell's marks still point at the command that started the agent.
        if let Some(text) = typed.filter(|_| !shell.as_ref().is_some_and(|v| v.at_prompt)) {
            startup_input = Some(Input::Submit(text));
        }
        let interactive = matches!(&input, Input::Key { .. } | Input::Submit(_) | Input::Click { .. } | Input::Resize { .. });
        // The command line entered at a prompt the shell marked, as the marks bound it.
        let started = match (&input, &shell) {
            (_, Some(view)) if !view.at_prompt => None,
            (Input::Submit(text), Some(_)) => Some(text.clone()),
            (Input::Key { .. }, Some(view)) if entered => view.command.clone(),
            _ => None,
        };
        let started = started.as_deref();
        let track = s.running.is_some() && !e.shell.at_prompt && !s.startup.asking();
        let draft_input = track.then(|| input.clone());
        let mut bytes = input.encode(*e.term.mode())?;
        if !prefix.is_empty() {
            prefix.append(&mut bytes);
            bytes = prefix;
        }
        s.tx.try_send((bytes, submitted, None)).map_err(|_| "busy")?;
        if s.startup.asking() {
            s.menu_revision = s.menu_revision.wrapping_add(1);
            s.view_changed = true;
        }
        if let Some(input) = draft_input {
            s.terminal_draft.sent(&input, s.previous.as_deref());
        } else {
            s.terminal_draft = TerminalDraft::Ready;
        }
        if let Some(choice) = launched {
            // Started from a new chat: model and effort are what its command line named.
            s.running = Agent::from_key(&choice.provider).map(|agent| Running::new(agent, e.shell.directory.clone(), s.turns));
            s.queue.clear();
            s.startup = Default::default();
            s.startup.agent = Agent::from_key(&choice.provider);
            startup_input = None;
            e.dirty = true;
            s.known = AgentKnown { model: !choice.model.is_empty(), effort: !choice.effort.is_empty() };
            s.launched = Some(choice.clone());
            s.applied = Some(choice);
        } else if let Some(agent) = started.and_then(Agent::from_command) {
            // Typed in the terminal: the provider is known, model and effort wait for its log.
            s.running = Some(Running::new(agent, e.shell.directory.clone(), s.turns));
            s.queue.clear();
            let choice = Choice { provider: agent.key().into(), ..Default::default() };
            s.launched = Some(choice.clone());
            s.applied = Some(choice);
            s.known = AgentKnown::default();
        }
        if entered {
            // The command now runs until the shell marks its next prompt.
            e.shell.at_prompt = false;
            e.shell.input = None;
        }
        let now = Instant::now();
        if interactive { s.cadence.interact(); }
        if matches!(startup_input, Some(Input::Submit(_))) && s.running.is_some()
            && !s.startup.started && !s.startup.asking() && started.is_none() {
            s.startup.start(s.previous.as_deref());
            s.view_changed = true;
        } else if let Some(action) = startup_input
            && s.startup.input(&action, s.previous.as_deref(), shell.as_ref(), now) {
            s.view_changed = true;
        }
        s.startup.begin_at(turn);
        Ok(())
    }
    /// For a hidden tab with nothing to show: when a read would find nothing (no new output,
    /// queued launch input, report batch, or chat frame held for pacing), keeps `wake` to run
    /// once at the shell's next output and returns true, so the tab can stop reading until then.
    pub fn rest(&self, tab: &str, wake: impl FnOnce() + Send + 'static) -> bool {
        let Ok(session) = self.session(tab) else {
            return false;
        };
        let s = session.lock().unwrap();
        let mut e = s.engine.lock().unwrap();
        let quiet = !e.dirty
            && !e.ended
            && e.parser.sync_timeout().sync_timeout().is_none()
            && !s.reports.busy()
            && s.queue.is_empty()
            && !s.view_changed
            && s.cadence.idle()
            && !s.submitted.lock().unwrap().changed;
        if quiet {
            e.wake = Some(Box::new(wake));
        }
        quiet
    }
    /// Reads the running agent's own log, at most every `FOLLOW`, and takes the model and
    /// effort it last recorded as what the agent runs. A switch still waiting, or a log line
    /// older than this window's last launch or switch, changes nothing.
    pub fn follow<L: AgentSessions<Directory = str>>(&self, tab: &str, logs: &L) {
        let Ok(session) = self.session(tab) else { return };
        let (agent, directory, since_ms) = {
            let mut s = session.lock().unwrap();
            let switching = s.queue.switching();
            let Some(running) = s.running.as_mut() else { return };
            let now = Instant::now();
            if switching || now < running.next_read {
                return;
            }
            running.next_read = now + FOLLOW;
            (running.agent, running.directory.clone(), running.since_ms)
        };
        // The log is read without holding the session.
        let Some(log) = logs.running(agent, directory.as_deref(), since_ms) else { return };
        let mut guard = session.lock().unwrap();
        let s = &mut *guard;
        let fresh = s.running.as_ref().is_some_and(|r| r.since_ms == since_ms && log.at_ms >= r.told_ms);
        if !fresh || s.queue.switching() {
            return;
        }
        let mut next = s.applied.clone().unwrap_or_else(|| Choice { provider: agent.key().into(), ..Default::default() });
        let mut known = s.known;
        if let Some(model) = log.model.as_ref().map(|m| m.as_ref()).filter(|m| launch::plain(m)) {
            next.model = model.into();
            known.model = true;
        }
        if let Some(effort) = log.effort.as_ref().map(|e| e.as_ref()).filter(|e| launch::plain(e)) {
            next.effort = effort.into();
            known.effort = true;
        }
        if s.applied.as_ref() != Some(&next) || s.known != known {
            s.launched = Some(next.clone());
            s.applied = Some(next);
            s.known = known;
            s.engine.lock().unwrap().dirty = true;
        }
    }
    /// Verify a pending custom choice against the current run's submitted prompt and reply.
    pub fn answered<L: AgentSessions<Directory = str>>(&self, tab: &str, choice: &Choice, prompt: &str, logs: &L) -> bool {
        let Ok(session) = self.session(tab) else { return false };
        let (agent, directory, since_ms, occurrence) = {
            let s = session.lock().unwrap();
            let Some(run) = &s.running else { return false };
            if run.agent.key() != choice.provider || s.queue.has_prompt() {
                return false;
            }
            let sent = s.submitted.lock().unwrap().entries.iter()
                .filter(|e| e.turn >= run.first_turn && e.origin == ChatOrigin::Chat && e.text.as_ref() == prompt).count();
            if sent == 0 { return false; }
            (run.agent, run.directory.clone(), run.since_ms, sent - 1)
        };
        let Some(turns) = logs.turns(agent, directory.as_deref(), since_ms) else { return false };
        let normalized = prompt.replace("\r\n", "\n");
        turns.into_iter().filter(|t| t.prompt.as_ref().trim() == normalized.trim()).nth(occurrence)
            .and_then(|t| t.response_model).is_some_and(|model| model.as_ref() == choice.model)
    }

    /// The tool calls the running agent made for submission `turn`, from its own log: what a
    /// fold or note of that turn stands for. Prompts in the log are matched to what was sent in
    /// order, by the same identity as echoes (non-blank characters); `None` when the agent keeps
    /// no log or the submission is not in it (a slash command, a menu answer).
    pub fn activity<L: AgentSessions<Directory = str>>(&self, tab: &str, turn: u64, logs: &L) -> Option<Vec<AgentCall<String>>> {
        let session = self.session(tab).ok()?;
        let (agent, directory, since_ms, sent) = {
            let s = session.lock().unwrap();
            let running = s.running.as_ref().or(s.last_run.as_ref())?;
            let sent: Vec<display::Submission> = s.submitted.lock().unwrap().entries.iter()
                .filter(|e| (running.first_turn..=turn).contains(&e.turn))
                .cloned()
                .collect();
            (running.agent, running.directory.clone(), running.since_ms, sent)
        };
        // The log is read without holding the session.
        let logged: Vec<_> = logs.turns(agent, directory.as_deref(), since_ms)?.into_iter().collect();
        let mut bound = 0;
        for entry in &sent {
            let found = logged[bound..].iter().position(|t| {
                display::Submission::new(t.prompt.as_ref(), ChatOrigin::Chat).is_some_and(|p| p == *entry)
            });
            let Some(at) = found.map(|i| bound + i) else { continue };
            if entry.turn == turn {
                let calls = logged.into_iter().nth(at)?.calls;
                return Some(calls.into_iter().map(|c| AgentCall {
                    name: c.name.as_ref().to_owned(),
                    detail: c.detail.as_ref().to_owned(),
                    output: c.output.map(|o| o.as_ref().to_owned()),
                }).collect());
            }
            bound = at + 1;
        }
        None
    }
    pub fn terminal_update(&self, tab: &str, revision: u64) -> Option<display::TerminalUpdate> {
        let session = self.session(tab).ok()?;
        let mut s = session.lock().unwrap();
        let base = (revision != 0 && revision == s.cadence.revision)
            .then(|| s.previous.clone()).flatten();
        let frame = Self::capture(&mut s, false).or_else(|| {
            if base.is_some() { return None; }
            // A fresh reader still needs the screen even if another reader consumed the update.
            let mut snapshot = s.previous.as_deref()?.clone();
            s.startup.present(&mut snapshot);
            Some(snapshot)
        })?;
        let revision = s.cadence.revision;
        drop(s);
        Some(frame.terminal_update(revision, base.as_deref()))
    }

    pub fn frame(&self, tab: &str, chat: bool) -> Option<Frame> {
        let session = self.session(tab).ok()?;
        Self::capture(&mut session.lock().unwrap(), chat)
    }

    // A terminal-only reader can see the last copy of a reply before a full repaint.
    // Record it under the same session lock as a chat read.
    fn capture(s: &mut Session<P>, chat: bool) -> Option<Frame> {
        let mut out = Self::capture_screen(s, chat)?;
        if !s.startup.started {
            s.archive.clear();
        }
        if (chat || s.startup.started) && !s.startup.awaiting_redraw() {
            if s.startup.asking() && s.archive.publish_control(&out, &s.chat) {
                return Some(out);
            }
            let cap = loom_policy::store().current().chat.history_lines as usize;
            let log = s.submitted.lock().unwrap().entries.clone();
            if let Some(first) = s.startup.from_turn {
                s.archive.place_inputs(&mut out, &log, first);
            }
            s.archive.publish(&out, &log, cap, &s.chat, s.detail);
        }
        Some(out)
    }
    /// The chat for a reader holding `cursor`: frozen turns it lacks and the live tail if it
    /// changed. Captures the screen first, as `frame` does.
    pub fn chat(&self, tab: &str, cursor: ChatCursor) -> Option<ChatView> {
        self.frame(tab, true);
        Some(self.chat_reader(tab)?.read(cursor))
    }
    /// The tab's chat history for readers on other threads (another client): reading it never
    /// waits on the shell or the session, and a capture never waits on a reader.
    pub fn chat_reader(&self, tab: &str) -> Option<Arc<ChatStore>> {
        Some(self.session(tab).ok()?.lock().unwrap().chat.clone())
    }
    fn capture_screen(s: &mut Session<P>, chat: bool) -> Option<Frame> {
        let mut e = s.engine.lock().unwrap();
        e.flush_sync();
        let mut log = s.submitted.lock().unwrap();
        if !e.dirty && !s.reports.busy() && s.queue.is_empty() && !log.changed && !s.view_changed && let Some(latest) = &s.previous {
            drop(log);
            drop(e);
            let mut out = s.cadence.take(latest, chat, Instant::now())?;
            s.startup.present(&mut out);
            return Some(out);
        }
        e.dirty = false;
        // The writer can commit a submission without the PTY ever echoing a byte.
        s.view_changed |= log.changed;
        log.changed = false;
        let entries = log.entries.clone();
        drop(log);
        if let Some(path) = &e.shell.directory {
            s.directory.path.clone_from(path);
            s.directory.from_shell = true;
        }
        let mut frame = Frame::capture_for(
            &e.term, e.ended, s.previous.as_deref(), &entries, &mut s.directory,
            s.running.as_ref().map(|run| run.agent).or(s.startup.agent),
        );
        s.reports.advance(&frame, *e.term.mode(), &s.tx);
        frame.reports = s.reports.status();
        frame.shell_prompt = e.shell.seen && e.shell.at_prompt;
        let control_changed = s.startup.observe(s.previous.as_deref(), &frame, Instant::now());
        s.view_changed |= control_changed;
        if e.ended || e.shell.seen && e.shell.at_prompt {
            s.terminal_draft = TerminalDraft::Ready;
            s.detail = false;
            s.launched = None;
            s.applied = None;
            if let Some(run) = s.running.take() {
                s.last_run = Some(run);
            }
            s.known = AgentKnown::default();
            s.queue.clear();
        } else if !s.reports.busy() {
            let now = Instant::now();
            let editor = frame.editor_draft();
            let empty = editor.as_deref() == Some("");
            let ready = launch::Ready {
                editor_empty: empty,
                quiet: now.saturating_duration_since(e.output_at) >= launch::QUIET,
                asking: s.startup.asking(),
            };
            if let Some(line) = s.queue.next(ready, now) {
                // A switch is the app's own command; a prompt waiting behind it is the user's.
                let origin = if line.then.is_some() { ChatOrigin::Engine } else { ChatOrigin::Chat };
                let mut entry = display::Submission::new(&line.text, origin);
                if let Some(entry) = entry.as_mut() {
                    entry.turn = s.turns;
                    entry.before = Arc::new(frame.before_send());
                    s.turns += 1;
                }
                let turn = entry.as_ref().map_or(s.turns, |entry| entry.turn);
                let sent = Input::Submit(line.text.clone())
                    .encode(*e.term.mode())
                    .ok()
                    .and_then(|bytes| s.tx.try_send((bytes, entry, None)).ok());
                if sent.is_some() {
                    s.terminal_draft = TerminalDraft::Ready;
                    if let Some(then) = line.then {
                        s.known.model |= !then.model.is_empty();
                        s.known.effort |= !then.effort.is_empty();
                        s.applied = Some(then);
                        if let Some(running) = s.running.as_mut() {
                            running.told_ms = now_ms();
                        }
                    }
                    s.cadence.interact();
                    let shell = display::startup::ShellView { at_prompt: false, command: None };
                    s.view_changed |= s.startup.input(&Input::Submit(line.text), s.previous.as_deref(), Some(&shell), now);
                    s.startup.begin_at(turn);
                } else {
                    s.queue.failed(line);
                }
            }
            if s.queue.switching() {
                frame.agent_wait = Some(match editor.as_deref() {
                    Some("") if ready.quiet => AgentWait::Applying,
                    Some("") | None => AgentWait::Busy,
                    Some(_) => AgentWait::Draft,
                });
            }
        }
        // A queue that gave up leaves the agent on what it runs now, and its prompts go back
        // to the user.
        if s.queue.is_empty() && s.launched != s.applied {
            s.launched.clone_from(&s.applied);
        }
        let lost = s.queue.take_lost();
        if !lost.is_empty() {
            s.unsent = Some(Unsent { seq: s.unsent.as_ref().map_or(1, |u| u.seq + 1), texts: lost });
        }
        frame.unsent = s.unsent.clone();
        frame.agent = s.launched.clone();
        frame.agent_known = s.known;
        if !frame.shell_prompt && s.startup.asking() {
            if control_changed || s.previous.as_ref().is_none_or(|p| p.startup_menu.is_none()) {
                s.menu_revision = s.menu_revision.wrapping_add(1);
            }
            frame.startup_menu = Some(s.menu_revision);
        }
        drop(e);
        let now = Instant::now();
        s.cadence.changed(
            s.previous.as_deref(),
            &frame,
            std::mem::take(&mut s.view_changed),
        );
        let latest = s.previous.insert(Arc::new(frame));
        let mut out = s.cadence.take(latest, chat, now)?;
        s.startup.present(&mut out);
        Some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use display::startup::{ShellView, Startup};

    fn engine(cols: u16) -> Engine {
        let (tx, _) = sync_channel(8);
        let size = Size(cols, 6);
        Engine {
            term: Term::new(
                Config::default(),
                &size,
                Replies {
                    tx,
                    size: Arc::new(Mutex::new(size)),
                },
            ),
            parser: Processor::new(),
            scanner: Default::default(),
            shell: Default::default(),
            dirty: false,
            ended: false,
            output_at: Instant::now(),
            wake: None,
        }
    }

    #[test]
    fn shell_marks_find_the_command_and_directory_without_reading_the_prompt() {
        let mut e = engine(16);
        e.feed(b"\x1b]133;A\x07\x1b]7;file://box/home/me/re");
        e.feed(b"po\x07me@box repo \xce\xbb\xce\xbb \x1b]133;B\x07claude --resume");
        assert!(e.shell.seen && e.shell.at_prompt);
        assert_eq!(e.shell.directory.as_deref(), Some("/home/me/repo"));
        // The prompt and command wrap onto a second row; the mark still points at the command.
        let at = e.shell.input.unwrap();
        assert_eq!(display::shell_command(&e.term, at).as_deref(), Some("claude --resume"));

        let mut gate = Startup::default();
        gate.started = true;
        let enter = Input::Key {
            key: "Enter".into(),
            shift: false,
            ctrl: false,
            alt: false,
        };
        let busy = ShellView {
            at_prompt: false,
            command: Some("claude".into()),
        };
        assert!(!gate.input(&enter, None, Some(&busy), Instant::now()));
        let idle = ShellView {
            at_prompt: true,
            command: display::shell_command(&e.term, at),
        };
        assert!(gate.input(&enter, None, Some(&idle), Instant::now()));
        assert!(!gate.started);

        e.feed(b"\r\n\x1b]133;C\x07");
        assert!(!e.shell.at_prompt && e.shell.input.is_none());
        e.feed(b"\x1b]133;D;0\x07\x1b]133;A\x07$ ");
        assert!(e.shell.at_prompt);
        assert_eq!(display::input_position(&e.term), (0, 2));
    }

    #[test]
    fn a_shell_directory_replaces_prompt_text_for_links() {
        let mut e = engine(40);
        e.feed(b"PS E:\\other> cat\r\nsrc/lib.rs:7");
        let mut directory = display::Directory {
            path: "/home/me/repo".into(),
            from_shell: true,
        };
        let frame = Frame::capture_in(&e.term, false, None, &[], &mut directory);
        assert!(frame.has_link("/home/me/repo/src/lib.rs:7"));
        assert_eq!(directory.path, "/home/me/repo");
    }

    // A shell the test drives: what it prints goes in through a pipe, what the app writes is kept.
    struct FakeShell;
    struct Written(Arc<Mutex<Vec<u8>>>);
    impl Write for Written {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.0.lock().unwrap().extend_from_slice(buf);
            Ok(buf.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    static FAKE: Mutex<Option<(std::io::PipeWriter, Arc<Mutex<Vec<u8>>>)>> = Mutex::new(None);
    impl Shell for FakeShell {
        type Reader = std::io::PipeReader;
        type Writer = Written;
        type Directory = str;
        fn open(_: u16, _: u16, _: Option<&str>) -> Option<(Self, Self::Reader, Self::Writer)> {
            let (reader, writer) = std::io::pipe().ok()?;
            let written = Arc::new(Mutex::new(Vec::new()));
            *FAKE.lock().unwrap() = Some((writer, written.clone()));
            Some((FakeShell, reader, Written(written)))
        }
        fn resize(&self, _: u16, _: u16) -> bool {
            true
        }
    }

    // A shell that prints nothing and keeps its pipe open, so sessions stay alive.
    struct QuietShell(#[allow(dead_code)] std::io::PipeWriter);
    impl Shell for QuietShell {
        type Reader = std::io::PipeReader;
        type Writer = std::io::Sink;
        type Directory = str;
        fn open(_: u16, _: u16, _: Option<&str>) -> Option<(Self, Self::Reader, Self::Writer)> {
            let (reader, writer) = std::io::pipe().ok()?;
            Some((QuietShell(writer), reader, std::io::sink()))
        }
        fn resize(&self, _: u16, _: u16) -> bool {
            true
        }
    }

    #[test]
    fn tabs_keep_separate_sessions_and_closing_one_leaves_the_rest() {
        let console = Console::<QuietShell>::default();
        console.start("a", 40, 6, None).unwrap();
        console.start("b", 40, 6, None).unwrap();
        console.input("a", Input::Resize { cols: 20, rows: 4 }).unwrap();
        assert_eq!(console.session("a").unwrap().lock().unwrap().size.lock().unwrap().0, 20);
        assert_eq!(console.session("b").unwrap().lock().unwrap().size.lock().unwrap().0, 40);
        console.close("a");
        assert_eq!(console.input("a", Input::Text("x".into())), Err("closed"));
        assert!(console.frame("a", false).is_none());
        assert!(console.input("b", Input::Text("x".into())).is_ok());
        for i in 1..MAX_SESSIONS {
            console.start(&format!("t{i}"), 40, 6, None).unwrap();
        }
        assert_eq!(console.start("one-more", 40, 6, None), Err("sessions"));
        // A tab already open is shown again, not counted twice.
        assert!(console.start("b", 40, 6, None).is_ok());
    }

    #[test]
    fn committed_chat_input_is_published_without_any_terminal_output() {
        let console = Console::<QuietShell>::default();
        console.start("quiet", 60, 8, None).unwrap();
        console.chat("quiet", ChatCursor::default());
        for message in ["첫 질문", "다음 질문"] {
            console.input("quiet", Input::Submit(message.into())).unwrap();
            let deadline = Instant::now() + std::time::Duration::from_secs(2);
            loop {
                let view = console.chat("quiet", ChatCursor::default()).unwrap();
                let blocks = &serde_json::to_value(view).unwrap()["tail"]["blocks"];
                if blocks.as_array().is_some_and(|items| items.iter().any(|b| b["submission"] == message)) {
                    break;
                }
                assert!(Instant::now() < deadline, "missing {message}: {blocks}");
                thread::sleep(std::time::Duration::from_millis(10));
            }
        }
    }

    #[test]
    fn full_screen_turns_survive_replacement_without_a_scrollback_or_chat_reader() {
        let console = Console::<QuietShell>::default();
        console.start("t", 60, 12, None).unwrap();
        let session = console.session("t").unwrap();
        let draw = |body: &str| {
            let screen = format!("\x1b[H\x1b[J{body}\x1b[11;1H❯ \x1b[11;3H");
            session.lock().unwrap().engine.lock().unwrap().feed(screen.as_bytes());
            console.terminal_update("t", 0).unwrap();
        };
        draw("\x1b[?1049hbanner");
        for (i, question) in ["first", "table", "third", "last"].iter().enumerate() {
            console.input("t", Input::Submit(question.to_string())).unwrap();
            let deadline = Instant::now() + std::time::Duration::from_secs(2);
            while session.lock().unwrap().submitted.lock().unwrap().entries.len() <= i {
                assert!(Instant::now() < deadline);
                thread::sleep(std::time::Duration::from_millis(1));
            }
            draw(&format!("❯ {question}\r\nreply {i}"));
        }
        // The current reply outgrows even its own echo.
        draw("reply 3 continued");
        let view = console.chat("t", ChatCursor::default()).unwrap();
        let json = serde_json::to_value(view).unwrap();
        let turns = json["history"]["turns"].as_array().unwrap();
        assert_eq!(turns.len(), 3);
        for (i, turn) in turns.iter().enumerate() {
            assert_eq!(turn["seq"], i);
            assert_eq!(turn["entries"][1]["rows"][0]["runs"][0]["text"], format!("reply {i}"));
        }
        let blocks = &json["tail"]["blocks"];
        assert_eq!(blocks[0]["submission"], "last");
        assert_eq!(blocks[1]["kind"], "flow");
        assert_eq!(blocks[1]["start"], 0);
        assert_eq!(blocks[1]["owner"], 3);
    }

    /// The chat tail as (kind, submission, text) per block, read from the wire form.
    fn tail_blocks(console: &Console<QuietShell>) -> Vec<(String, Option<String>, String)> {
        let view = serde_json::to_value(console.chat("t", ChatCursor::default()).unwrap()).unwrap();
        let tail = &view["tail"];
        let rows = tail["rows"].as_array().unwrap();
        tail["blocks"].as_array().unwrap().iter().map(|b| {
            let (start, end) = (b["start"].as_u64().unwrap() as usize, b["end"].as_u64().unwrap() as usize);
            let text = rows[start..end].iter()
                .flat_map(|r| r["runs"].as_array().unwrap())
                .map(|run| run["text"].as_str().unwrap())
                .collect::<String>();
            (b["kind"].as_str().unwrap().to_owned(), b["submission"].as_str().map(str::to_owned), text)
        }).collect()
    }

    #[test]
    fn split_repaints_keep_the_reply_and_exclude_the_header() {
        for screen in ["", "\x1b[?1049h"] {
            let console = Console::<QuietShell>::default();
            console.start("t", 90, 20, None).unwrap();
            let session = console.session("t").unwrap();
            let draw = |text: &str| {
                {
                    let mut s = session.lock().unwrap();
                    s.engine.lock().unwrap().feed(text.as_bytes());
                    s.cadence.interact();
                }
                tail_blocks(&console).into_iter()
                    .filter(|b| !matches!(b.0.as_str(), "input" | "prompt" | "status" | "gap"))
                    .map(|b| b.2).collect::<Vec<_>>()
            };
            let editor = "\x1b[16;1H› Ask something\x1b[17;1H  80% left\x1b[16;3H";
            draw(&format!("{screen}banner{editor}"));
            console.input("t", Input::Submit("hello".into())).unwrap();
            let deadline = Instant::now() + std::time::Duration::from_secs(2);
            while session.lock().unwrap().submitted.lock().unwrap().entries.is_empty() {
                assert!(Instant::now() < deadline);
                thread::sleep(std::time::Duration::from_millis(1));
            }
            let header = "\x1b[H\x1b[Jbanner\r\n\r\nquota warning";
            let full = format!("\x1b[?25h{header}\x1b[7;1H› hello\x1b[9;1H• reply\x1b[12;1H⠹ Working{editor}");
            for part in [
                "\x1b[H\x1b[J", header, "\x1b[7;1H\x1b[2K\x1b[?25l", "\x1b[?25l",
                "\x1b[9;1H\x1b[J", "\x1b[7;1H\x1b[2K\x1b[9;1H\x1b[L\x1b[17;3H",
                "\x1b[7;1H\x1b[2K\x1b[9;1H\x1b[2K\x1b[16;3H",
            ] {
                let expected = draw(&full);
                assert_eq!(expected, ["• reply", "⠹ Working"]);
                assert_eq!(draw(part), expected, "{screen:?} {part:?}");
            }
            assert_eq!(draw(&format!("{header}\x1b[5;1Hnew answer{editor}")), ["new answer"]);
        }
    }

    // An agent may render the echo of what was sent its own way (markdown taken as emphasis, a
    // cut, a placeholder) and repaint the screen after sending. Where the reply is, and that it
    // shows at all, follows from the write, not from finding the echo.
    #[test]
    fn a_reply_survives_an_echo_rendered_differently_wherever_the_composer_stood() {
        let question = "안녕, 5*5표, 7*7표 9*9표 하나씩 만들어서 출력해주라";
        let echoes = [
            question.to_owned(),
            "안녕, 5\x1b[3;35m5표, 7\x1b[0m7표 9*9표 하나씩 만들어서 출력해주라".to_owned(),
            "[Pasted text #1]".to_owned(),
        ];
        let banner = ">_ OpenAI Codex (v0.177.4)\r\n   E:\\Projects\\test_bin\r\n\r\n⚠ Heads up, you have less than 25% of your weekly limit left.\r\n";
        let mut reply = String::from("• 각 칸에 1부터 차례대로 넣었어요.\r\n");
        for n in [5, 7, 9] {
            reply += &format!("\r\n  {n}×{n} 표\r\n\r\n");
            for r in 0..n {
                reply += &(1..=n).map(|c| format!("{:>3}", r * n + c)).collect::<String>();
                reply += "\r\n";
            }
        }
        for composer in [9, 43, 44, 65] {
            for echo in &echoes {
                let console = Console::<QuietShell>::default();
                console.start("t", 90, 70, None).unwrap();
                let session = console.session("t").unwrap();
                let feed = |text: &str| session.lock().unwrap().engine.lock().unwrap().feed(text.as_bytes());
                session.lock().unwrap().running = Some(Running::new(Agent::Codex, None, 0));
                feed(&format!("\x1b[H\x1b[J{banner}\x1b[{composer};1H› \x1b[2mAsk Codex to do anything\x1b[0m\x1b[{composer};3H"));
                console.frame("t", true);
                console.input("t", Input::Submit(question.into())).unwrap();
                let deadline = Instant::now() + std::time::Duration::from_secs(2);
                while session.lock().unwrap().submitted.lock().unwrap().entries.is_empty() {
                    assert!(Instant::now() < deadline);
                    thread::sleep(std::time::Duration::from_millis(1));
                }
                feed(&format!("\x1b[H\x1b[J{banner}\r\n\x1b[48;5;238m› {echo}\x1b[0m\r\n\r\n{reply}\x1b[68;1H› \x1b[2mAsk Codex to do anything\x1b[0m\x1b[68;3H"));
                let blocks = tail_blocks(&console);
                let case = format!("composer at {composer}, echo {echo:?}: {blocks:#?}");
                let user = blocks.iter().position(|b| b.0 == "input").expect(&case);
                assert_eq!(blocks[user].1.as_deref(), Some(question), "{case}");
                let agent: String = blocks[user + 1..].iter().filter(|b| b.0 != "prompt").map(|b| b.2.as_str()).collect();
                assert!(agent.contains("각 칸에") && agent.trim_end().ends_with("81"), "{case}");
                // A rendered echo is still the user's, not part of the reply.
                if !echo.starts_with('[') {
                    assert!(!agent.contains("하나씩"), "{case}");
                }
                assert!(blocks.iter().all(|b| !b.2.contains("OpenAI Codex")), "{case}");
            }
        }
    }

    #[test]
    fn a_later_turn_without_its_echo_owns_the_reply_painted_after_it() {
        let console = Console::<QuietShell>::default();
        console.start("t", 60, 20, None).unwrap();
        let session = console.session("t").unwrap();
        let feed = |text: &str| session.lock().unwrap().engine.lock().unwrap().feed(text.as_bytes());
        let send = |text: &str, count: usize| {
            console.input("t", Input::Submit(text.into())).unwrap();
            let deadline = Instant::now() + std::time::Duration::from_secs(2);
            while session.lock().unwrap().submitted.lock().unwrap().entries.len() < count {
                assert!(Instant::now() < deadline);
                thread::sleep(std::time::Duration::from_millis(1));
            }
        };
        session.lock().unwrap().running = Some(Running::new(Agent::Codex, None, 0));
        feed("\x1b[H\x1b[Jbanner\x1b[18;1H› \x1b[18;3H");
        console.frame("t", true);
        send("first", 1);
        feed("\x1b[H\x1b[Jbanner\r\n\r\n› first\r\n\r\n• one\x1b[18;1H› \x1b[18;3H");
        console.frame("t", true);
        send("**second**", 2);
        // A repaint shows no echo of the second question, only its reply.
        feed("\x1b[H\x1b[Jbanner\r\n\r\n› first\r\n\r\n• one\r\n\r\n• two\x1b[18;1H› \x1b[18;3H");
        let view = serde_json::to_value(console.chat("t", ChatCursor::default()).unwrap()).unwrap();
        let blocks = tail_blocks(&console);
        let turns = view["history"]["turns"].as_array().unwrap();
        assert_eq!(turns.len(), 1, "{blocks:#?}");
        assert_eq!(turns[0]["entries"][1]["rows"][0]["runs"][0]["text"], "• one");
        let second = blocks.iter().position(|b| b.1.as_deref() == Some("**second**")).expect("second input");
        assert!(blocks[second + 1..].iter().any(|b| b.2 == "• two"), "{blocks:#?}");
    }

    #[test]
    fn terminal_enter_before_final_repaint_keeps_the_complete_second_message() {
        let console = Console::<QuietShell>::default();
        console.start("t", 60, 12, None).unwrap();
        let session = console.session("t").unwrap();
        let feed = |text: &str| session.lock().unwrap().engine.lock().unwrap().feed(text.as_bytes());
        let wait_for_write = |count| {
            let deadline = Instant::now() + std::time::Duration::from_secs(2);
            while session.lock().unwrap().submitted.lock().unwrap().entries.len() < count {
                assert!(Instant::now() < deadline);
                thread::sleep(std::time::Duration::from_millis(1));
            }
        };
        let rule = "─".repeat(60);
        let editor = format!("{rule}\r\n› \x1b[2mAsk Codex to do anything\x1b[0m\r\n{rule}");
        session.lock().unwrap().running = Some(Running::new(Agent::Codex, None, 0));
        feed(&format!("\x1b[?1049h{editor}\x1b[2;3H"));
        console.frame("t", true);
        console.input("t", Input::Submit("안녕".into())).unwrap();
        wait_for_write(1);
        feed(&format!("\x1b[H\x1b[2J› 안녕\r\n• 답변\r\n{editor}\x1b[4;3H"));
        console.terminal_update("t", 0).unwrap();
        let text = "안녕하이하이 과일 5개만";
        console.input("t", Input::Text(text.into())).unwrap();
        feed(&format!("\x1b[4;1H\x1b[2K› {text}"));
        console.input("t", Input::Text("!".into())).unwrap();
        console.input("t", Input::Key { key:"Enter".into(), ctrl:false, alt:false, shift:false }).unwrap();
        wait_for_write(2);
        feed(&format!("\x1b[H\x1b[2J› 안녕\r\n• 답변\r\n› {text}!\r\n• 사과\r\n{editor}\x1b[6;3H"));
        let view = console.chat("t", ChatCursor::default()).unwrap();
        let json = serde_json::to_value(view).unwrap();
        let blocks = json["tail"]["blocks"].as_array().unwrap();
        let inputs: Vec<_> = blocks.iter().filter_map(|b| b["submission"].as_str()).collect();
        assert_eq!(json["history"]["turns"][0]["entries"][0]["input"]["text"], "안녕");
        assert_eq!(inputs, ["안녕하이하이 과일 5개만!"]);
        assert!(blocks.iter().any(|b| b["kind"] == "input" && b["start"] == 2 && b["end"] == 3));

        // Pasting and appending before another repaint starts a fresh submission.
        console.input("t", Input::Paste("세 번째".into())).unwrap();
        console.input("t", Input::Text("?".into())).unwrap();
        let key = |name: &str| Input::Key { key:name.into(), ctrl:false, alt:false, shift:false };
        console.input("t", key("Enter")).unwrap();
        wait_for_write(3);
        assert_eq!(&*session.lock().unwrap().submitted.lock().unwrap().entries[2].text, "세 번째?");

        // Editing with cursor keys invalidates the append-only buffer.
        console.input("t", Input::Text("ac".into())).unwrap();
        console.input("t", key("ArrowLeft")).unwrap();
        console.input("t", Input::Text("b".into())).unwrap();
        feed("\x1b[6;1H\x1b[2K› abc");
        console.input("t", key("Enter")).unwrap();
        wait_for_write(4);
        assert_eq!(&*session.lock().unwrap().submitted.lock().unwrap().entries[3].text, "abc");
    }

    #[test]
    fn terminal_updates_reuse_only_a_readers_exact_screen() {
        let console = Console::<QuietShell>::default();
        console.start("t", 40, 6, None).unwrap();
        let session = console.session("t").unwrap();
        let feed = |bytes: &[u8]| session.lock().unwrap().engine.lock().unwrap().feed(bytes);
        feed(b"one\r\ntwo\r\n");
        let first = console.terminal_update("t", 0).unwrap();
        assert_eq!(first.prefix, 0);
        assert!(console.terminal_update("t", first.revision).is_none());
        feed("abc한글".as_bytes());
        let next = console.terminal_update("t", first.revision).unwrap();
        assert_eq!(next.prefix, 2);
        let stale = console.terminal_update("t", first.revision).unwrap();
        assert_eq!(stale.prefix, 0);
        assert_eq!(stale.revision, next.revision);
        let mut rows = serde_json::to_value(&first.frame).unwrap()["rows"].as_array().unwrap().clone();
        rows.truncate(next.prefix);
        rows.extend(serde_json::to_value(&next.frame).unwrap()["rows"].as_array().unwrap().iter().cloned());
        assert_eq!(serde_json::json!(rows), serde_json::to_value(&stale.frame).unwrap()["rows"]);
        feed(b"!");
        console.frame("t", true);
        assert_eq!(console.terminal_update("t", 0).unwrap().prefix, 0);
    }

    // Tests that drive FakeShell share its pipe slot, so they take turns.
    static FAKE_TURN: Mutex<()> = Mutex::new(());

    #[test]
    fn a_resting_tab_is_woken_by_its_next_output_only() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        assert!(!console.rest("none", || {}));
        console.start("t1", 60, 8, None).unwrap();
        let (mut out, _) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let (tx, rx) = std::sync::mpsc::channel();
        let wake = |tx: &std::sync::mpsc::Sender<&'static str>, name| {
            let tx = tx.clone();
            move || tx.send(name).unwrap()
        };

        // Fresh output waits to be read.
        out.write_all(b"$ ").unwrap();
        settle();
        assert!(!console.rest("t1", || {}));
        assert!(console.frame("t1", false).is_some());
        assert!(console.rest("t1", wake(&tx, "first")));
        assert!(rx.try_recv().is_err());

        // The next output runs the wake once; later output runs nothing until it rests again.
        out.write_all(b"ls\r\n").unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)), Ok("first"));
        out.write_all(b"a b c\r\n").unwrap();
        settle();
        assert!(rx.try_recv().is_err());
        assert!(!console.rest("t1", || {}));

        // Each delivered update lets the reader rest again.
        assert!(console.frame("t1", true).is_some());
        out.write_all(b"d\r\n").unwrap();
        settle();
        assert!(!console.rest("t1", || {}));
        assert!(console.frame("t1", true).is_some());
        assert!(console.frame("t1", true).is_none());
        assert!(console.rest("t1", wake(&tx, "second")));

        // The shell ending wakes it too.
        drop(out);
        assert_eq!(rx.recv_timeout(Duration::from_secs(2)), Ok("second"));
        assert!(console.frame("t1", false).is_some_and(|f| f.ended));
    }

    #[test]
    fn a_new_chat_types_its_agent_at_the_shell_prompt_only() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        console.start("t1", 60, 8, None).unwrap();
        let (mut out, written) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let typed = |written: &Arc<Mutex<Vec<u8>>>| String::from_utf8_lossy(&std::mem::take(&mut *written.lock().unwrap())).into_owned();
        let pick = Choice { provider: "claude".into(), model: "opus".into(), effort: "high".into() };

        // Before the shell marks a prompt there is nowhere to type the command.
        assert_eq!(console.input("t1", Input::Launch(pick.clone())).err(), Some("launch"));
        out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        assert!(console.frame("t1", true).unwrap().shell_prompt);
        // A choice the command line can't carry is refused, not typed.
        let bad = Choice { model: "two words".into(), ..pick.clone() };
        assert_eq!(console.input("t1", Input::Launch(bad)).err(), Some("choice"));
        console.input("t1", Input::Launch(pick.clone())).unwrap();
        settle();
        assert_eq!(typed(&written), format!("{}\r", pick.command().unwrap()));
        {
            let session = console.session("t1").unwrap();
            let s = session.lock().unwrap();
            assert_eq!((s.launched.clone(), s.applied.clone()), (Some(pick.clone()), Some(pick.clone())));
            assert_eq!(s.known, AgentKnown { model: true, effort: true });
            let sent = s.submitted.lock().unwrap();
            assert_eq!(sent.entries.last().map(|e| e.origin), Some(ChatOrigin::Engine));
        }
        // The agent now owns the prompt: a second launch is refused until the shell's next prompt.
        assert_eq!(console.input("t1", Input::Launch(pick)).err(), Some("launch"));
        out.write_all(b"\r\n\x1b]133;C\x07\x1b[2J\x1b[H Trust this folder?\r\n\xe2\x9d\xaf 1. Yes\r\n  2. No").unwrap();
        settle();
        let menu = console.frame("t1", true).unwrap();
        let revision = menu.startup_menu.unwrap();
        assert_eq!(serde_json::to_value(&menu).unwrap()["activity"]["state"], "choice");
        let answer = |revision| Input::StartupKey { revision, key: "Enter".into() };
        assert_eq!(console.input("t1", answer(revision + 1)), Err("stale_menu"));
        assert!(typed(&written).is_empty());
        console.input("t1", answer(revision)).unwrap();
        settle();
        assert_eq!(typed(&written), "\r");
        assert_eq!(console.input("t1", answer(revision)), Err("stale_menu"));
    }

    #[test]
    fn in_turn_menu_uses_the_visible_revision_and_never_commits_a_choice_as_a_reply() {
        let console = Console::<QuietShell>::default();
        console.start("test", 60, 10, None).unwrap();
        let session = console.session("test").unwrap();
        let draw = |body: &str| {
            session.lock().unwrap().engine.lock().unwrap().feed(format!("\x1b[H\x1b[J{body}").as_bytes());
            console.terminal_update("test", 0).unwrap().frame
        };
        draw("❯ ");
        console.input("test", Input::Submit("question".into())).unwrap();
        draw("❯ question\r\nPartial answer");
        let reader = console.chat_reader("test").unwrap();
        let initial = reader.read(ChatCursor::default());
        let first = draw("Choose\r\n→ 1. First\r\n  2. Second").startup_menu.unwrap();
        let update = reader.read(ChatCursor { tail: initial.seq, ..Default::default() });
        assert!(update.tail.is_none());
        assert_eq!(update.interaction.unwrap().startup_menu, Some(first));
        let late = reader.read(ChatCursor::default());
        assert!(Arc::ptr_eq(&initial.tail.unwrap(), &late.tail.unwrap()));
        let key = |revision, name:&str| Input::StartupKey { revision, key:name.into() };
        assert_eq!(console.input("test", key(first, "y")), Err("stale_menu"));
        console.input("test", key(first, "ArrowDown")).unwrap();
        assert_eq!(console.input("test", key(first, "Enter")), Err("stale_menu"));
        let second = draw("Choose\r\n  1. First\r\n→ 2. Second").startup_menu.unwrap();
        assert_ne!(first, second);
        console.input("test", key(second, "Enter")).unwrap();
        assert_eq!(console.input("test", key(second, "Enter")), Err("stale_menu"));
        console.frame("test", true);
        assert_eq!(reader.read(ChatCursor::default()).seq, late.seq + 1);
        assert!(draw("❯ question\r\nAnswer\r\n❯ ").startup_menu.is_none());
        let view = console.chat("test", ChatCursor::default()).unwrap();
        assert!(view.history.turns.is_empty());
        let json = serde_json::to_value(view).unwrap();
        assert!(!json["tail"]["blocks"].as_array().unwrap().iter().any(|b| b["kind"]=="choice"));
    }

    #[test]
    fn a_trust_menu_takes_its_answer_while_a_switch_and_a_send_wait() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        console.start("t1", 60, 8, None).unwrap();
        let (mut out, written) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let typed = |written: &Arc<Mutex<Vec<u8>>>| String::from_utf8_lossy(&std::mem::take(&mut *written.lock().unwrap())).into_owned();
        let pick = Choice { provider: "claude".into(), model: "opus".into(), effort: String::new() };
        let unsent = |console: &Console<FakeShell>| {
            let session = console.session("t1").unwrap();
            let s = session.lock().unwrap();
            s.previous.as_ref().and_then(|f| f.unsent.clone())
        };

        out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        console.frame("t1", true);
        console.input("t1", Input::Submit("claude".into())).unwrap();
        settle();
        typed(&written);

        // The agent asks whether to trust the folder before it draws its editor; a model picked
        // and a send typed meanwhile wait for the editor.
        out.write_all(b"\r\n\x1b]133;C\x07\x1b[2J\x1b[H Trust this folder?\r\n\xe2\x9d\xaf 1. Yes\r\n  2. No").unwrap();
        settle();
        console.frame("t1", true);
        console.frame("t1", true);
        assert!(console.session("t1").unwrap().lock().unwrap().startup.asking());
        console.input("t1", Input::Switch(pick.clone())).unwrap();
        // The answer from chat reaches the menu instead of waiting behind the switch.
        console.input("t1", Input::Submit("1".into())).unwrap();
        settle();
        assert_eq!(typed(&written), "1\r");

        // Then the editor shows and the switch goes in.
        out.write_all(b"\x1b[?2004h\x1b[2J\x1b[H\xe2\x80\xba ").unwrap();
        settle();
        console.input("t1", Input::Submit("hello".into())).unwrap();
        let mut sent = String::new();
        for _ in 0..12 {
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
            sent += &typed(&written);
        }
        assert_eq!(sent, "\x1b[200~/model opus\x1b[201~\r\x1b[200~hello\x1b[201~\r");
        assert_eq!(unsent(&console), None);

        // A send still waiting when the agent exits goes back to the user.
        out.write_all(b"draft").unwrap();
        settle();
        console.input("t1", Input::Switch(Choice { model: "sonnet".into(), ..pick.clone() })).unwrap();
        console.input("t1", Input::Submit("after the switch".into())).unwrap();
        out.write_all(b"\x1b]133;D;0\x07\r\n\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        console.frame("t1", true);
        let back = unsent(&console).unwrap();
        assert_eq!((back.seq, back.texts), (1, vec!["after the switch".to_owned()]));
    }

    #[test]
    fn a_model_picked_in_chat_switches_the_running_agent_and_sends_follow() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        console.start("t1", 60, 8, None).unwrap();
        let (mut out, written) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let typed = |written: &Arc<Mutex<Vec<u8>>>| String::from_utf8_lossy(&std::mem::take(&mut *written.lock().unwrap())).into_owned();
        let pick = |model: &str, effort: &str| Choice {
            provider: "claude".into(),
            model: model.into(),
            effort: effort.into(),
        };

        // The agent is started at the shell prompt: only its provider is known.
        out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        console.frame("t1", true);
        console.input("t1", Input::Submit("claude".into())).unwrap();
        settle();
        assert_eq!(typed(&written), "claude\r");
        out.write_all(b"\r\n\x1b]133;C\x07\x1b[?2004h\x1b[2J\x1b[H\xe2\x80\xba ").unwrap();
        settle();
        console.frame("t1", true);
        assert_eq!(console.session("t1").unwrap().lock().unwrap().launched, Some(pick("", "")));

        // A pick goes through the agent's own commands; a send typed right after it follows the
        // switch without waiting for the screen to stay still.
        console.input("t1", Input::Switch(pick("sonnet", "low"))).unwrap();
        console.input("t1", Input::Submit("again".into())).unwrap();
        let mut sent = String::new();
        for _ in 0..30 {
            // A spinner redrawn in the corner; the cursor stays in the editor.
            out.write_all(b"\x1b7\x1b[5;1H*\x1b8").unwrap();
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
            sent += &typed(&written);
        }
        assert_eq!(sent, "\x1b[200~/model sonnet\x1b[201~\r\x1b[200~/effort low\x1b[201~\r\x1b[200~again\x1b[201~\r");
        // A hidden tab has nothing left to read for.
        assert!(console.session("t1").unwrap().lock().unwrap().queue.is_empty());

        // A pick while the agent works waits for a still screen, then goes without a send.
        let wait = |console: &Console<FakeShell>| {
            let session = console.session("t1").unwrap();
            let s = session.lock().unwrap();
            s.previous.as_ref().and_then(|f| f.agent_wait)
        };
        let state = |console: &Console<FakeShell>| {
            let session = console.session("t1").unwrap();
            let s = session.lock().unwrap();
            (s.launched.clone(), s.applied.clone())
        };
        console.input("t1", Input::Switch(pick("haiku", "max"))).unwrap();
        assert_eq!(state(&console), (Some(pick("haiku", "max")), Some(pick("sonnet", "low"))));
        for _ in 0..25 {
            // A spinner redrawn in the corner; the cursor stays in the editor.
            out.write_all(b"\x1b7\x1b[5;1H*\x1b8").unwrap();
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
        }
        assert_eq!(typed(&written), "");
        assert_eq!(wait(&console), Some(AgentWait::Busy));
        let mut sent = String::new();
        for _ in 0..30 {
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
            sent += &typed(&written);
        }
        assert_eq!(sent, "\x1b[200~/model haiku\x1b[201~\r\x1b[200~/effort max\x1b[201~\r");
        assert_eq!(state(&console), (Some(pick("haiku", "max")), Some(pick("haiku", "max"))));

        // A draft in the agent's editor holds the switch until the editor is empty again; a send
        // typed meanwhile follows the switch.
        out.write_all(b"draft").unwrap();
        settle();
        console.input("t1", Input::Switch(pick("haiku", "low"))).unwrap();
        for _ in 0..20 {
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
        }
        assert_eq!(typed(&written), "");
        assert_eq!(wait(&console), Some(AgentWait::Draft));
        console.input("t1", Input::Submit("after".into())).unwrap();
        out.write_all(b"\x08\x08\x08\x08\x08\x1b[K").unwrap();
        let mut sent = String::new();
        for _ in 0..35 {
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
            sent += &typed(&written);
        }
        assert_eq!(sent, "\x1b[200~/effort low\x1b[201~\r\x1b[200~after\x1b[201~\r");
        // Picking what already runs drops a waiting switch.
        out.write_all(b"draft").unwrap();
        settle();
        console.input("t1", Input::Switch(pick("opus", "low"))).unwrap();
        console.input("t1", Input::Switch(pick("haiku", "low"))).unwrap();
        assert_eq!(state(&console), (Some(pick("haiku", "low")), Some(pick("haiku", "low"))));
        assert!(console.session("t1").unwrap().lock().unwrap().queue.is_empty());

        // Back at the shell prompt, the next send launches again.
        out.write_all(b"\x1b[?2004l\r\n\x1b]133;D;0\x07\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        console.frame("t1", true);
        assert!(console.session("t1").unwrap().lock().unwrap().launched.is_none());
        console.input("t1", Input::Submit("ls".into())).unwrap();
        settle();
        assert_eq!(typed(&written), "ls\r");
    }

    #[test]
    fn a_switch_reaches_an_agent_that_hides_its_cursor_in_an_empty_editor() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        console.start("t1", 60, 10, None).unwrap();
        let (mut out, written) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let typed = |written: &Arc<Mutex<Vec<u8>>>| String::from_utf8_lossy(&std::mem::take(&mut *written.lock().unwrap())).into_owned();
        let pick = |model: &str| Choice { provider: "claude".into(), model: model.into(), effort: String::new() };

        out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        console.frame("t1", true);
        console.input("t1", Input::Launch(pick("haiku"))).unwrap();
        settle();
        assert_eq!(typed(&written), "claude --model haiku\r");
        // Claude Code draws its own cursor: the terminal's is hidden over an empty composer
        // between two rules, with its status line under them.
        let rule = "─".repeat(60);
        out.write_all(format!("\r\n\x1b]133;C\x07\x1b[?2004h\x1b[?25l Claude Code\r\n\r\n{rule}\r\n❯ \r\n{rule}\r\n  ? for shortcuts").as_bytes()).unwrap();
        settle();
        console.frame("t1", true);

        // The switch goes once the screen is still, and a send behind it follows.
        console.input("t1", Input::Switch(pick("sonnet"))).unwrap();
        console.input("t1", Input::Submit("again".into())).unwrap();
        let mut sent = String::new();
        for _ in 0..40 {
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
            sent += &typed(&written);
        }
        assert_eq!(sent, "\x1b[200~/model sonnet\x1b[201~\r\x1b[200~again\x1b[201~\r");
        let session = console.session("t1").unwrap();
        let s = session.lock().unwrap();
        assert_eq!(s.applied, Some(pick("sonnet")));
        assert!(s.queue.is_empty());
    }

    struct FakeLogs(Mutex<Option<(Option<&'static str>, Option<&'static str>, i64)>>);
    impl AgentSessions for FakeLogs {
        type Text = &'static str;
        type Directory = str;
        type Calls = Vec<AgentCall<&'static str>>;
        type Turns = Vec<loom_contract::AgentTurn<&'static str, Self::Calls>>;
        fn turns(&self, _: Agent, _: Option<&str>, _: i64) -> Option<Self::Turns> {
            Some(vec![
                loom_contract::AgentTurn { response_model: None, prompt: "다른 질문", calls: vec![] },
                loom_contract::AgentTurn { response_model: Some("gpt-6.2-sol"), prompt: "파일 읽어줘", calls: vec![AgentCall { name: "Read", detail: "file_path: a.txt", output: Some("사과") }] },
            ])
        }
        fn running(&self, agent: Agent, _: Option<&str>, _: i64) -> Option<loom_contract::AgentRun<&'static str>> {
            assert_eq!(agent, Agent::Codex);
            let (model, effort, at_ms) = (*self.0.lock().unwrap())?;
            Some(loom_contract::AgentRun { model, effort, at_ms })
        }
    }

    #[test]
    fn an_agent_typed_in_the_terminal_is_followed_through_its_own_log() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        console.start("t1", 60, 8, None).unwrap();
        let (mut out, _written) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let enter = || Input::Key { key: "Enter".into(), ctrl: false, alt: false, shift: false };
        let state = |console: &Console<FakeShell>| {
            let session = console.session("t1").unwrap();
            let mut s = session.lock().unwrap();
            if let Some(r) = s.running.as_mut() {
                r.next_read = Instant::now();
            }
            (s.applied.clone(), s.known)
        };
        let codex = |model: &str, effort: &str| Some(Choice { provider: "codex".into(), model: model.into(), effort: effort.into() });
        let known = |model, effort| AgentKnown { model, effort };

        out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07codex").unwrap();
        settle();
        console.frame("t1", true);
        console.input("t1", enter()).unwrap();
        // The provider is known at once; model and effort wait for the agent's first turn.
        assert_eq!(state(&console), (codex("", ""), known(false, false)));
        let logs = FakeLogs(Mutex::new(None));
        console.follow("t1", &logs);
        assert_eq!(state(&console), (codex("", ""), known(false, false)));
        *logs.0.lock().unwrap() = Some((Some("gpt-6-luna"), Some("max"), now_ms()));
        console.follow("t1", &logs);
        assert_eq!(state(&console), (codex("gpt-6-luna", "max"), known(true, true)));
        let frame = console.frame("t1", true).unwrap();
        assert_eq!((frame.agent.clone(), frame.agent_known), (codex("gpt-6-luna", "max"), known(true, true)));

        // A pick in chat waits for the agent; its log does not undo it meanwhile.
        out.write_all("\r\n\x1b]133;C\x07\x1b[2J\x1b[H\u{203a} ".as_bytes()).unwrap();
        settle();
        console.frame("t1", true);
        console.input("t1", Input::Switch(codex("gpt-6-luna", "low").unwrap())).unwrap();
        console.follow("t1", &logs);
        assert_eq!(console.session("t1").unwrap().lock().unwrap().launched, codex("gpt-6-luna", "low"));
        for _ in 0..30 {
            thread::sleep(Duration::from_millis(100));
            console.frame("t1", true);
            if !console.session("t1").unwrap().lock().unwrap().queue.switching() {
                break;
            }
        }
        // Applied; the log's older turn does not take it back, a newer one (/model typed in the
        // terminal) does.
        assert_eq!(state(&console), (codex("gpt-6-luna", "low"), known(true, true)));
        console.follow("t1", &logs);
        assert_eq!(state(&console), (codex("gpt-6-luna", "low"), known(true, true)));
        *logs.0.lock().unwrap() = Some((Some("gpt-6.2-sol"), None, now_ms() + 1));
        console.follow("t1", &logs);
        assert_eq!(state(&console), (codex("gpt-6.2-sol", "low"), known(true, true)));
        // A value that would not be a plain word on a command line is not taken.
        *logs.0.lock().unwrap() = Some((Some("a b"), None, now_ms() + 2));
        console.follow("t1", &logs);
        assert_eq!(state(&console).0, codex("gpt-6.2-sol", "low"));

        // What a turn's folds stand for comes from the log's prompt with the same text, in order;
        // a submission the log has no prompt for (a slash command) has none.
        for text in ["다른 질문", "/status", "파일 읽어줘"] {
            console.input("t1", Input::Submit(text.into())).unwrap();
            settle();
        }
        let sent: Vec<(String, u64)> = console.session("t1").unwrap().lock().unwrap().submitted.lock().unwrap()
            .entries.iter().map(|e| (e.text.to_string(), e.turn)).collect();
        let turn = |text: &str| sent.iter().find(|(t, _)| t == text).unwrap().1;
        assert_eq!(console.activity("t1", turn("다른 질문"), &logs), Some(vec![]));
        let choice = codex("gpt-6.2-sol", "").unwrap();
        assert!(!console.answered("t1", &choice, "다른 질문", &logs));
        assert!(!console.answered("t1", &codex("invalid", "").unwrap(), "파일 읽어줘", &logs));
        assert!(console.answered("t1", &choice, "파일 읽어줘", &logs));
        assert_eq!(console.activity("t1", turn("/status"), &logs), None);
        let read = console.activity("t1", turn("파일 읽어줘"), &logs).unwrap();
        assert_eq!((read[0].name.as_str(), read[0].detail.as_str(), read[0].output.as_deref()), ("Read", "file_path: a.txt", Some("사과")));

        // Back at the prompt, nothing runs.
        out.write_all(b"\r\n\x1b]133;D;0\x07\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        console.frame("t1", true);
        assert_eq!(state(&console), (None, known(false, false)));
        // Its log still tells what its turns did.
        assert!(console.activity("t1", turn("파일 읽어줘"), &logs).is_some_and(|calls| calls.len() == 1));
    }

    #[test]
    fn enter_in_the_terminal_view_starts_the_chat_at_the_agents_draft() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        console.start("t1", 40, 8, None).unwrap();
        let (mut out, _written) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let enter = || Input::Key { key: "Enter".into(), ctrl: false, alt: false, shift: false };
        out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07codex").unwrap();
        settle();
        console.frame("t1", true);
        console.input("t1", enter()).unwrap();
        settle();
        let started = || {
            let session = console.session("t1").unwrap();
            let s = session.lock().unwrap();
            (s.startup.started, s.startup.from_turn)
        };
        assert_eq!(started(), (false, None));
        // The agent runs; the shell's marks still name "codex" as the running command.
        out.write_all("\r\n\x1b]133;C\x07› 안녕".as_bytes()).unwrap();
        settle();
        console.frame("t1", true);
        console.input("t1", enter()).unwrap();
        // "codex" was the first submission, the draft the second.
        assert_eq!(started(), (true, Some(1)));
    }

    #[test]
    fn the_agents_expand_key_shows_details_and_a_prompt_hides_them_first() {
        use std::time::Duration;
        let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
        let console = Console::<FakeShell>::default();
        console.start("x1", 40, 8, None).unwrap();
        let (mut out, written) = FAKE.lock().unwrap().take().unwrap();
        let settle = || thread::sleep(Duration::from_millis(150));
        let sent = || std::mem::take(&mut *written.lock().unwrap());
        out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
        settle();
        console.frame("x1", true);
        // At the shell's prompt the key would reach the shell.
        assert_eq!(console.input("x1", Input::Expand), Err("expand"));
        console.input("x1", Input::Submit("claude".into())).unwrap();
        out.write_all("\r\n\x1b]133;C\x07\u{276f}\u{a0}".as_bytes()).unwrap();
        settle();
        console.frame("x1", true);
        sent();
        console.input("x1", Input::Expand).unwrap();
        settle();
        assert_eq!(sent(), b"\x0f");
        console.input("x1", Input::Submit("next".into())).unwrap();
        settle();
        assert_eq!(sent(), b"\x0fnext\r");
        // Details are off again, so the next prompt goes as it is.
        console.input("x1", Input::Submit("more".into())).unwrap();
        settle();
        assert_eq!(sent(), b"more\r");
    }
}

#[cfg(test)]
mod hold_tests {
    use super::*;

    #[test]
    fn the_active_writer_keeps_the_session_until_idle() {
        let (mut hold, t) = (Hold::default(), Instant::now());
        let phone = Writer::Device("phone".into());
        let tablet = Writer::Device("tablet".into());
        assert!(hold.take(&phone, t));
        assert!(hold.take(&phone, t + HOLD / 2));
        // Other writers wait while the phone is typing.
        assert!(!hold.take(&tablet, t + HOLD / 2));
        assert!(!hold.take(&Writer::Desktop, t + HOLD / 2));
        assert!(hold.take(&Writer::Desktop, t + HOLD + HOLD / 2));
        assert!(!hold.take(&phone, t + HOLD * 2));
        // Once the desktop has been quiet for HOLD, a device may type again.
        assert!(hold.take(&phone, t + HOLD * 3));
        assert!(!hold.take(&tablet, t + HOLD * 3));
    }
}
