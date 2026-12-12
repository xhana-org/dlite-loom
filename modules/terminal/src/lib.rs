mod patterns;
pub use patterns::{load_patterns, DEFAULT_PATTERNS};
mod display;
mod input;
mod reports;
pub use display::Frame;
pub use input::Input;

use alacritty_terminal::{
    Term,
    event::{Event, EventListener, WindowSize},
    grid::Dimensions,
    term::Config,
    vte::ansi::Processor,
};
use loom_contract::Shell;
use std::{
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
    dirty: bool,
    ended: bool,
}
impl Engine {
    fn feed(&mut self, bytes: &[u8]) {
        self.parser.advance(&mut self.term, bytes);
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
#[derive(Default)]
struct WriteLog {
    entries: Vec<display::Submission>,
    changed: bool,
}
struct Session<P> {
    directory: String,
    cadence: display::ChatCadence,
    view_changed: bool,
    startup: display::startup::Startup,
    reports: reports::Reports,
    shell: P,
    engine: Arc<Mutex<Engine>>,
    size: Arc<Mutex<Size>>,
    tx: SyncSender<WriteRequest>,
    previous: Option<Frame>,
    submitted: Arc<Mutex<WriteLog>>,
}
pub struct Console<P>(Mutex<Option<Session<P>>>);
impl<P> Default for Console<P> {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}
impl<P: Shell> Console<P>
where
    P::Reader: Read + Send + 'static,
    P::Writer: Write + Send + 'static,
{
    pub fn start(&self, cols: u16, rows: u16) -> Result<()> {
        let mut slot = self.0.lock().unwrap();
        if let Some(s) = slot.as_mut() {
            if !s.engine.lock().unwrap().ended {
                s.previous = None;
                return Ok(());
            }
        }
        let initial = Size(cols.clamp(10, 320), rows.clamp(3, 120));
        let (shell, mut reader, mut writer) = P::open(initial.0, initial.1).ok_or("start")?;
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
            dirty: true,
            ended: false,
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
                    Ok(n) => output.lock().unwrap().feed(&buf[..n]),
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
            let mut e = output.lock().unwrap();
            e.ended = true;
            e.dirty = true;
        });
        *slot = Some(Session {
            directory: String::new(),
            cadence: Default::default(),
            view_changed: false,
            startup: Default::default(),
            reports: Default::default(),
            shell,
            engine,
            size,
            tx,
            previous: None,
            submitted,
        });
        Ok(())
    }
    /// How long chat holds back new output after a submit (default 500 ms, zero disables).
    pub fn set_submit_settle(&self, settle: std::time::Duration) {
        if let Some(s) = self.0.lock().unwrap().as_mut() {
            s.cadence.set_settle(settle);
        }
    }
    pub fn open_link<T>(&self, target:&str, open:impl FnOnce(&str)->Result<T>)->Result<T>{
        let slot=self.0.lock().unwrap();
        if !slot.as_ref().is_some_and(|s| s.cadence.shows_link(target)) {
            return Err("link");
        }
        drop(slot);
        open(target)
    }
    pub fn input(&self, input: Input) -> Result<()> {
        let mut slot = self.0.lock().unwrap();
        let s = slot.as_mut().ok_or("closed")?;
        let mut e = s.engine.lock().unwrap();
        if e.ended {
            return Err("closed");
        }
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
            _ => {}
        }
        let input = match input {
            Input::ChatClick { y, offset, text } => {
                let x = display::click_column(&e.term, y, offset, &text).ok_or("mouse")?;
                if let Some(frame) = s.previous.as_mut() {
                    frame.clicked(y);
                }
                Input::Click { x, y }
            }
            other => other,
        };
        if let Input::Click { x, y } = input {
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
        let submitted = match &input {
            Input::Submit(text) if text.len() <= 65536 => display::Submission::new(text),
            // Enter typed in the terminal view submits whatever the composer holds.
            // Read the live screen: the last polled frame may miss the final keystrokes.
            Input::Key { key, ctrl: false, alt: false, shift: false } if key == "Enter" => {
                Frame::capture_in(&e.term, e.ended, s.previous.as_ref(), &[], &mut String::new())
                    .typed()
                    .and_then(|text| display::Submission::new(&text))
            }
            _ => None,
        };
        let startup_input = (!s.startup.started || matches!(&input, Input::Submit(_) | Input::Key {key:_,..})).then(|| input.clone());
        let interactive = matches!(&input, Input::Key { .. } | Input::Submit(_) | Input::Click { .. } | Input::Resize { .. });
        let submit = matches!(&input, Input::Submit(_));
        let bytes = input.encode(*e.term.mode())?;
        s.tx.try_send((bytes, submitted, None)).map_err(|_| "busy")?;
        let now = Instant::now();
        if interactive { s.cadence.interact(now); }
        if submit { s.cadence.submitted(now); }
        if let Some(action) = startup_input
            && s.startup.input(&action, s.previous.as_ref(), now)
        {
            s.view_changed = true;
        }
        Ok(())
    }
    pub fn frame(&self, chat: bool) -> Option<Frame> {
        let mut slot = self.0.lock().unwrap();
        let s = slot.as_mut()?;
        let mut e = s.engine.lock().unwrap();
        e.flush_sync();
        let mut log = s.submitted.lock().unwrap();
        if !e.dirty && !s.reports.busy() && !log.changed && !s.view_changed && let Some(latest) = &s.previous {
            drop(log);
            drop(e);
            let mut out = s.cadence.take(latest, chat, Instant::now())?;
            s.startup.present(&mut out);
            return Some(out);
        }
        e.dirty = false;
        log.changed = false;
        let entries = log.entries.clone();
        drop(log);
        let touched = display::touched(&mut e.term);
        let mut frame = Frame::capture_in(
            &e.term, e.ended, s.previous.as_ref(), &entries, &mut s.directory,
        );
        s.reports.advance(&frame, *e.term.mode(), &s.tx);
        frame.reports = s.reports.status();
        drop(e);
        s.view_changed |= s.startup.observe(s.previous.as_ref(), &frame, Instant::now());
        let now = Instant::now();
        s.cadence.changed(
            s.previous.as_ref(),
            &frame,
            s.startup.output_start(),
            std::mem::take(&mut s.view_changed),
            touched.as_ref(),
            now,
        );
        let latest = s.previous.insert(frame);
        let mut out = s.cadence.take(latest, chat, now)?;
        s.startup.present(&mut out);
        Some(out)
    }
}
