use super::*;
use std::time::Duration;

pub(crate) fn engine(cols: u16) -> Engine {
    let (tx, _) = sync_channel(8);
    let size = Size(cols, 6);
    Engine {
        term: Term::new(Config::default(), &size, Replies { tx, size: Arc::new(Mutex::new(size)) }),
        parser: Processor::new(),
        scanner: Default::default(),
        shell: Default::default(),
        dirty: false,
        ended: false,
        wake: None,
        changed: Default::default(),
    }
}

#[test]
fn shell_marks_track_the_prompt_and_directory_without_reading_the_prompt() {
    let mut e = engine(16);
    e.feed(b"\x1b]133;A\x07\x1b]7;file://box/home/me/re");
    e.feed(b"po\x07me@box repo \xce\xbb\xce\xbb \x1b]133;B\x07ls -la");
    assert!(e.shell.seen && e.shell.at_prompt);
    assert_eq!(e.shell.directory.as_deref(), Some("/home/me/repo"));
    e.feed(b"\r\n\x1b]133;C\x07");
    assert!(!e.shell.at_prompt);
    e.feed(b"\x1b]133;D;1\x07\x1b]133;A\x07$ ");
    assert!(e.shell.at_prompt && e.shell.failed);
    e.feed(b"\x1b]133;D;0\x07\x1b]133;A\x07$ ");
    assert!(e.shell.at_prompt && !e.shell.failed);
}

#[test]
fn a_shell_directory_replaces_prompt_text_for_links() {
    let mut e = engine(40);
    e.feed(b"PS E:\\other> cat\r\nsrc/lib.rs:7");
    let mut directory = display::Directory { path: "/home/me/repo".into(), from_shell: true };
    let frame = Frame::capture(&e.term, false, None, &mut directory);
    assert!(frame.has_link("/home/me/repo/src/lib.rs:7"));
    assert_eq!(frame.directory, directory.path);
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
type FakeEnds = (std::io::PipeWriter, Arc<Mutex<Vec<u8>>>);
static FAKE: Mutex<Option<FakeEnds>> = Mutex::new(None);
/// What `FakeShell::hides_input` answers.
static FAKE_HIDES: Mutex<Option<bool>> = Mutex::new(None);
impl Shell for FakeShell {
    type Reader = std::io::PipeReader;
    type Writer = Written;
    type Directory = str;
    fn open(_: &str, _: u16, _: u16, _: Option<&str>, _: &[(&str, &str)]) -> Result<(Self, Self::Reader, Self::Writer)> {
        let (reader, writer) = std::io::pipe().unwrap();
        let written = Arc::new(Mutex::new(Vec::new()));
        *FAKE.lock().unwrap() = Some((writer, written.clone()));
        Ok((FakeShell, reader, Written(written)))
    }
    fn resize(&self, _: u16, _: u16) -> bool {
        true
    }
    fn name(&self) -> &str {
        "bash"
    }
    fn hides_input(&self) -> Option<bool> {
        *FAKE_HIDES.lock().unwrap()
    }
}
static FAKE_TURN: Mutex<()> = Mutex::new(());

// A shell that prints nothing and keeps its pipe open, so sessions stay alive.
struct QuietShell(#[allow(dead_code)] std::io::PipeWriter);
impl Shell for QuietShell {
    type Reader = std::io::PipeReader;
    type Writer = std::io::Sink;
    type Directory = str;
    fn open(_: &str, _: u16, _: u16, _: Option<&str>, _: &[(&str, &str)]) -> Result<(Self, Self::Reader, Self::Writer)> {
        let (reader, writer) = std::io::pipe().unwrap();
        Ok((QuietShell(writer), reader, std::io::sink()))
    }
    fn resize(&self, _: u16, _: u16) -> bool {
        true
    }
}

const DESK: &Writer = &Writer::Desktop;

#[test]
fn tabs_keep_separate_sessions_and_closing_one_leaves_the_rest() {
    let console = Console::<QuietShell>::default();
    console.start("a", None, 40, 6, None, &[]).unwrap();
    console.start("b", None, 40, 6, None, &[]).unwrap();
    console.input("a", DESK, Input::Resize { cols: 20, rows: 4 }).unwrap();
    assert_eq!(console.session("a").unwrap().lock().unwrap().size.lock().unwrap().0, 20);
    assert_eq!(console.session("b").unwrap().lock().unwrap().size.lock().unwrap().0, 40);
    console.close("a");
    assert_eq!(console.input("a", DESK, Input::Text("x".into())), Err("closed"));
    assert!(console.terminal_update("a", 0).is_none());
    assert!(console.input("b", DESK, Input::Text("x".into())).is_ok());
    for i in 1..MAX_SESSIONS {
        console.start(&format!("t{i}"), None, 40, 6, None, &[]).unwrap();
    }
    assert_eq!(console.start("one-more", None, 40, 6, None, &[]), Err("sessions"));
    // A tab already open is shown again, not counted twice.
    assert!(console.start("b", None, 40, 6, None, &[]).is_ok());
}

#[test]
fn terminal_updates_reuse_only_a_readers_exact_screen() {
    let console = Console::<QuietShell>::default();
    console.start("t", None, 40, 6, None, &[]).unwrap();
    let session = console.session("t").unwrap();
    let feed = |bytes: &[u8]| session.lock().unwrap().engine.lock().unwrap().feed(bytes);
    feed(b"one\r\ntwo\r\n");
    let first = console.terminal_update("t", 0).unwrap();
    assert_eq!(first.prefix, 0);
    assert!(console.terminal_update("t", first.revision).is_none());
    feed("abc한글".as_bytes());
    let next = console.terminal_update("t", first.revision).unwrap();
    assert_eq!(next.prefix, 2);
    // A reader with an older screen gets it whole.
    let stale = console.terminal_update("t", first.revision).unwrap();
    assert_eq!((stale.prefix, stale.revision), (0, next.revision));
    let mut rows = serde_json::to_value(&first.frame).unwrap()["rows"].as_array().unwrap().clone();
    rows.truncate(next.prefix);
    rows.extend(serde_json::to_value(&next.frame).unwrap()["rows"].as_array().unwrap().iter().cloned());
    assert_eq!(serde_json::json!(rows), serde_json::to_value(&stale.frame).unwrap()["rows"]);
    // A new reader always gets the screen, even when nothing changed.
    assert!(console.terminal_update("t", 0).is_some());
}

#[test]
fn a_full_scrollback_sends_only_the_lines_a_scroll_changed() {
    let console = Console::<QuietShell>::default();
    console.start("t", None, 40, 6, None, &[]).unwrap();
    let session = console.session("t").unwrap();
    let feed = |bytes: &[u8]| session.lock().unwrap().engine.lock().unwrap().feed(bytes);
    let rows = |update: &TerminalUpdate| serde_json::to_value(&update.frame).unwrap()["rows"].as_array().unwrap().clone();
    let first = |update: &TerminalUpdate| serde_json::to_value(&update.frame).unwrap()["first"].as_u64().unwrap() as usize;
    for i in 0..HISTORY_LIMIT + 50 {
        feed(format!("line {i}\r\n").as_bytes());
    }
    let held = console.terminal_update("t", 0).unwrap();
    feed(b"one more\r\n");
    let next = console.terminal_update("t", held.revision).unwrap();
    let shift = first(&next) - first(&held);
    assert_eq!(shift, 1);
    // Every line the reader holds is left out but the few the new output changed.
    assert!(next.prefix + 3 >= rows(&held).len() - shift, "prefix {}", next.prefix);
    let mut kept = rows(&held)[shift..shift + next.prefix].to_vec();
    kept.extend(rows(&next));
    assert_eq!(serde_json::json!(kept), serde_json::json!(rows(&console.terminal_update("t", 0).unwrap())));
}

#[test]
fn the_prompt_shows_until_a_command_is_entered_and_links_open_only_when_shown() {
    let console = Console::<QuietShell>::default();
    console.start("t", None, 60, 6, None, &[]).unwrap();
    let session = console.session("t").unwrap();
    let feed = |bytes: &[u8]| session.lock().unwrap().engine.lock().unwrap().feed(bytes);
    feed(b"\x1b]133;A\x07$ \x1b]133;B\x07");
    assert!(serde_json::to_value(console.terminal_update("t", 0).unwrap().frame).unwrap()["shell_prompt"].as_bool().unwrap());
    console.input("t", DESK, Input::Submit("npm install -g x".into())).unwrap();
    feed(b"npm install -g x\r\n");
    assert!(!serde_json::to_value(console.terminal_update("t", 0).unwrap().frame).unwrap()["shell_prompt"].as_bool().unwrap());
    feed(b"see https://example.com/docs\r\n");
    console.terminal_update("t", 0);
    assert_eq!(console.open_link("t", "https://example.com/docs", |t| Ok(t.len())), Ok(24));
    assert_eq!(console.open_link("t", "https://elsewhere.example", |_| Ok(0)), Err("link"));
}

#[test]
fn another_writer_waits_while_one_types_and_clicks_stay_on_the_screen() {
    let console = Console::<QuietShell>::default();
    console.start("t", None, 20, 4, None, &[]).unwrap();
    let phone = Writer::Device("phone".into());
    console.input("t", &phone, Input::Text("ls".into())).unwrap();
    assert_eq!(console.input("t", DESK, Input::Text("x".into())), Err("held"));
    // A resize is nobody's typing.
    assert!(console.input("t", DESK, Input::Resize { cols: 30, rows: 5 }).is_ok());
    assert_eq!(console.input("t", &phone, Input::Click { x: 31, y: 1 }), Err("mouse"));
}

#[test]
fn a_waiting_read_answers_at_the_next_output_or_when_its_wait_ends() {
    let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
    let console = Console::<FakeShell>::default();
    assert_eq!(console.next_update("none", 0, Duration::ZERO).err(), Some("closed"));
    console.start("t1", None, 60, 8, None, &[]).unwrap();
    let (mut out, _written) = FAKE.lock().unwrap().take().unwrap();
    out.write_all(b"$ ").unwrap();
    thread::sleep(Duration::from_millis(150));
    // A screen the reader lacks comes at once.
    let held = console.next_update("t1", 0, Duration::from_secs(5)).unwrap().unwrap().revision;
    // Nothing printed: the wait ends empty.
    let started = Instant::now();
    assert!(console.next_update("t1", held, Duration::from_millis(100)).unwrap().is_none());
    assert!(started.elapsed() >= Duration::from_millis(100));
    // Output during the wait answers it, with only what changed.
    let printer = thread::spawn(move || {
        thread::sleep(Duration::from_millis(100));
        out.write_all(b"ls\r\n").unwrap();
        out
    });
    let started = Instant::now();
    let update = console.next_update("t1", held, Duration::from_secs(5)).unwrap().unwrap();
    assert!(started.elapsed() < Duration::from_secs(2));
    assert!(update.revision != held);
    drop(printer.join().unwrap());
}

#[test]
fn a_resting_tab_is_woken_by_its_next_output_only() {
    let _turn = FAKE_TURN.lock().unwrap_or_else(|e| e.into_inner());
    let console = Console::<FakeShell>::default();
    assert!(!console.rest("none", 0, || {}));
    console.start("t1", None, 60, 8, None, &[]).unwrap();
    let (mut out, written) = FAKE.lock().unwrap().take().unwrap();
    let settle = || thread::sleep(Duration::from_millis(150));
    let (tx, rx) = std::sync::mpsc::channel();
    let wake = |tx: &std::sync::mpsc::Sender<&'static str>, name| {
        let tx = tx.clone();
        move || tx.send(name).unwrap()
    };

    // Fresh output waits to be read.
    out.write_all(b"$ ").unwrap();
    settle();
    assert!(!console.rest("t1", 0, || {}));
    let held = console.terminal_update("t1", 0).unwrap().revision;
    assert!(console.rest("t1", held, wake(&tx, "first")));
    assert!(rx.try_recv().is_err());

    // The next output runs the wake once; later output runs nothing until it rests again.
    out.write_all(b"ls\r\n").unwrap();
    assert_eq!(rx.recv_timeout(Duration::from_secs(2)), Ok("first"));
    out.write_all(b"a b c\r\n").unwrap();
    settle();
    assert!(rx.try_recv().is_err());
    assert!(!console.rest("t1", held, || {}));

    // A reader behind another reader's capture does not rest on an old screen.
    let newer = console.terminal_update("t1", 0).unwrap().revision;
    assert!(!console.rest("t1", held, || {}));
    assert!(console.rest("t1", newer, wake(&tx, "second")));

    // What is typed reaches the shell.
    console.input("t1", DESK, Input::Text("pwd".into())).unwrap();
    settle();
    assert_eq!(written.lock().unwrap().as_slice(), b"pwd");

    // The shell ending wakes it too.
    drop(out);
    assert_eq!(rx.recv_timeout(Duration::from_secs(2)), Ok("second"));
    let ended = console.terminal_update("t1", newer).unwrap();
    assert!(serde_json::to_value(ended.frame).unwrap()["ended"].as_bool().unwrap());
}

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

#[test]
fn identities_report_shell_name_and_last_entered_command() {
    let _turn = FAKE_TURN.lock().unwrap();
    let console = Console::<FakeShell>::default();
    assert!(console.start("t1", None, 60, 8, None, &[]).unwrap());
    assert!(!console.start("t1", None, 60, 8, None, &[]).unwrap());
    let (mut out, _) = FAKE.lock().unwrap().take().unwrap();
    let settle = || thread::sleep(Duration::from_millis(80));

    let id = |c: &Console<FakeShell>| c.identities(&["t1".into()]).remove("t1").unwrap();
    assert_eq!(id(&console), TerminalIdentity { shell: "bash".into(), last_command: None });

    // Before a prompt mark, typing and Enter are not recorded (e.g. password prompt).
    assert!(!console.input("t1", DESK, Input::Text("secret".into())).unwrap());
    assert!(!console.input("t1", DESK, Input::Key { key: "Enter".into(), shift: false, ctrl: false, alt: false }).unwrap());
    assert_eq!(id(&console).last_command, None);

    // At a prompt, fast typing + Enter updates last_command immediately even before PTY echo.
    out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
    settle();
    assert!(!console.input("t1", DESK, Input::Text("cargo test".into())).unwrap());
    assert!(console.input("t1", DESK, Input::Key { key: "Enter".into(), shift: false, ctrl: false, alt: false }).unwrap());
    assert_eq!(id(&console).last_command.as_deref(), Some("cargo test"));

    // Leading space is ignored (shell history privacy convention), keeping the previous title.
    out.write_all(b"\x1b]133;D;0\x07\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
    settle();
    assert!(!console.input("t1", DESK, Input::Text(" secret-cmd".into())).unwrap());
    assert!(!console.input("t1", DESK, Input::Key { key: "Enter".into(), shift: false, ctrl: false, alt: false }).unwrap());
    assert_eq!(id(&console).last_command.as_deref(), Some("cargo test"));

    // Shell history (ArrowUp -> screen fallback) is read from the screen on Enter.
    out.write_all(b"\x1b]133;D;0\x07\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
    settle();
    assert!(!console.input("t1", DESK, Input::Key { key: "ArrowUp".into(), shift: false, ctrl: false, alt: false }).unwrap());
    out.write_all(b"git status").unwrap();
    settle();
    assert!(console.input("t1", DESK, Input::Key { key: "Enter".into(), shift: false, ctrl: false, alt: false }).unwrap());
    assert_eq!(id(&console).last_command.as_deref(), Some("git status"));

    // App-submitted command updates last_command too.
    out.write_all(b"\x1b]133;D;0\x07\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
    settle();
    assert!(console.input("t1", DESK, Input::Submit("npm test".into())).unwrap());
    assert_eq!(id(&console).last_command.as_deref(), Some("npm test"));
}

#[test]
fn a_prompt_for_a_secret_is_read_left_of_the_cursor() {
    let asks = |cols: u16, bytes: &[u8]| {
        let mut e = engine(cols);
        e.feed(bytes);
        secret_input(None, &e)
    };
    assert!(asks(40, b"$ sudo ls\r\n[sudo] password for me: "));
    assert!(asks(40, b"Enter Passphrase for key: "));
    assert!(asks(40, "\u{c554}\u{d638}: ".as_bytes()));
    // A long prompt wraps onto the cursor's row.
    assert!(asks(20, b"Enter passphrase for key '/home/me/.ssh/id_ed25519': "));
    // The word without a colon at the cursor, or output after it, is not a prompt.
    assert!(!asks(40, b"password changed\r\n$ "));
    assert!(!asks(40, b"password: hunter2\r\n"));
    assert!(!asks(40, b"Username: "));
    // At the shell's own prompt the line is the shell's.
    assert!(!asks(40, b"\x1b]133;A\x07password: \x1b]133;B\x07"));
    // The terminal saying so is enough; a shell that ended takes nothing.
    let mut e = engine(40);
    assert!(secret_input(Some(true), &e) && !secret_input(Some(false), &e));
    e.ended = true;
    assert!(!secret_input(Some(true), &e));
}

#[test]
fn hidden_input_is_shown_as_secret_and_never_names_the_tab() {
    let _turn = FAKE_TURN.lock().unwrap();
    *FAKE_HIDES.lock().unwrap() = Some(false);
    let console = Console::<FakeShell>::default();
    assert!(console.start("t", None, 60, 8, None, &[]).unwrap());
    let (mut out, _) = FAKE.lock().unwrap().take().unwrap();
    let settle = || thread::sleep(Duration::from_millis(80));
    let secret = |c: &Console<FakeShell>| serde_json::to_value(c.terminal_update("t", 0).unwrap().frame).unwrap()["secret_input"].as_bool().unwrap();
    out.write_all(b"\x1b]133;A\x07$ \x1b]133;B\x07").unwrap();
    settle();
    assert!(!secret(&console));
    let revision = console.terminal_update("t", 0).unwrap().revision;
    assert!(console.rest("t", revision, || {}));

    // A program run from the prompt without Enter (a key binding) turns echo off: no output tells of
    // it, yet the reader does not rest on the old frame, and what is entered names nothing.
    *FAKE_HIDES.lock().unwrap() = Some(true);
    assert!(!console.rest("t", revision, || {}));
    assert!(secret(&console));
    assert!(!console.input("t", DESK, Input::Text("hunter2".into())).unwrap());
    assert!(!console.input("t", DESK, Input::Key { key: "Enter".into(), shift: false, ctrl: false, alt: false }).unwrap());
    assert_eq!(console.identities(&["t".into()])["t"].last_command, None);

    *FAKE_HIDES.lock().unwrap() = Some(false);
    assert!(!secret(&console));
    *FAKE_HIDES.lock().unwrap() = None;
}
