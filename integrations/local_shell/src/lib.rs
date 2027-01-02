use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::io::{Read, Write};

#[cfg(any(unix, test))]
mod environment;
mod integration;
mod program_path;
mod shells;

#[cfg(unix)]
pub use environment::{login_environment, print_environment};
pub use program_path::{path_at_start, path_now};

pub struct LocalShell {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
    name: String,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols,
        rows,
        pixel_width: cols * 8,
        pixel_height: rows * 22,
    }
}

impl LocalShell {
    fn spawn(cmd: CommandBuilder, name: String, cols: u16, rows: u16) -> Option<(Self, Box<dyn Read + Send>, Box<dyn Write + Send>)> {
        let pair = native_pty_system().openpty(size(cols, rows)).ok()?;
        let reader = pair.master.try_clone_reader().ok()?;
        let writer = pair.master.take_writer().ok()?;
        let child = pair.slave.spawn_command(cmd).ok()?;
        Some((Self { master: pair.master, child, name }, reader, writer))
    }
}

impl loom_contract::Shell for LocalShell {
    type Reader = Box<dyn Read + Send>;
    type Writer = Box<dyn Write + Send>;
    type Directory = std::path::Path;

    fn open(shell: &str, cols: u16, rows: u16, directory: Option<&std::path::Path>, env: &[(&str, &str)]) -> Result<(Self, Self::Reader, Self::Writer), &'static str> {
        let program = shells::find(shell).ok_or("shell")?;
        let name = shells::display_name(&program);
        let mut cmd = shells::command(&program);
        cmd.env("TERM", "xterm-256color");
        for (name, value) in env {
            cmd.env(name, value);
        }
        // A workspace folder that is gone (moved, unmounted) falls back to home.
        if let Some(folder) = directory.filter(|d| d.is_dir()).map(std::path::Path::to_path_buf).or_else(std::env::home_dir) {
            cmd.cwd(folder);
        }
        Self::spawn(cmd, name, cols, rows).ok_or("start")
    }
    fn resize(&self, cols: u16, rows: u16) -> bool {
        self.master.resize(size(cols, rows)).is_ok()
    }
    fn name(&self) -> &str {
        &self.name
    }
    #[cfg(unix)]
    fn hides_input(&self) -> Option<bool> {
        let fd = self.master.as_raw_fd()?;
        // SAFETY: termios is plain data, filled in by tcgetattr on a descriptor the master keeps open.
        let mut t: libc::termios = unsafe { std::mem::zeroed() };
        (unsafe { libc::tcgetattr(fd, &mut t) } == 0).then_some(t.c_lflag & libc::ECHO == 0 && t.c_lflag & libc::ICANON != 0)
    }
}
impl Drop for LocalShell {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(all(test, windows))]
#[test]
fn conpty_roundtrip() {
    use loom_contract::Shell;
    use std::{sync::mpsc::sync_channel, thread, time::Duration};
    let mut cmd = CommandBuilder::new("powershell.exe");
    cmd.args([
        "-NoLogo",
        "-NoProfile",
        "-Command",
        "[Console]::WriteLine('READY'); $line = [Console]::ReadLine(); [Console]::WriteLine($line.ToUpperInvariant())",
    ]);
    let (shell, mut reader, mut writer) = LocalShell::spawn(cmd, "powershell".into(), 80, 24).unwrap();
    let (tx, rx) = sync_channel(1);
    thread::spawn(move || {
        let mut ready = false;
        let mut answered = false;
        let mut output = Vec::new();
        let mut buf = [0; 4096];
        while let Ok(n) = reader.read(&mut buf) {
            if n == 0 || output.len() > 65536 {
                break;
            }
            output.extend_from_slice(&buf[..n]);
            if !answered && output.windows(4).any(|s| s == b"\x1b[6n") {
                answered = true;
                tx.send(false).unwrap();
            }
            if !ready && output.windows(5).any(|s| s == b"READY") {
                ready = true;
                tx.send(true).unwrap();
            }
            if output.windows(8).any(|s| s == b"LOOMTEST") {
                let _ = tx.send(true);
                break;
            }
        }
    });
    assert!(shell.resize(90, 25));
    while !rx.recv_timeout(Duration::from_secs(10)).unwrap() {
        writer.write_all(b"\x1b[1;1R").unwrap();
    }
    writer.write_all(b"loomtest\r").unwrap();
    writer.flush().unwrap();
    rx.recv_timeout(Duration::from_secs(10)).unwrap();
}

/// Dropped files as one line for the shell that `shell` names as `LocalShell::open` takes it, the
/// way a terminal emulator types them: each path quoted only when needed, separated by spaces, with
/// a trailing space to keep typing. Paths that are not UTF-8 or hold control characters cannot be
/// typed safely and are skipped; `Err("drop")` when none is left.
pub fn quote_paths(shell: &str, paths: &[std::path::PathBuf]) -> Result<String, &'static str> {
    let quote = shells::quoting(shell);
    let line: String = paths
        .iter()
        .filter_map(|path| path.to_str())
        .filter(|text| !text.is_empty() && !text.chars().any(char::is_control))
        .map(|text| quote(text) + " ")
        .collect();
    if line.is_empty() { Err("drop") } else { Ok(line) }
}

/// Opens a local document in a desktop editor without shell parsing.
pub fn edit_document(path: &std::path::Path) -> Result<(), &'static str> {
    #[cfg(windows)]
    let mut editor = std::process::Command::new("notepad.exe");
    #[cfg(target_os = "macos")]
    let mut editor = std::process::Command::new("open");
    #[cfg(target_os = "macos")]
    editor.arg("-t");
    #[cfg(not(any(windows, target_os = "macos")))]
    let mut editor = std::process::Command::new("xdg-open");
    let mut child = editor.arg(path).spawn().map_err(|_| "EDITOR")?;
    std::thread::spawn(move || { let _ = child.wait(); });
    Ok(())
}

/// A command line as the shell an app's own terminal tab opens reads it.
pub fn command_line(words: &[String]) -> String {
    shells::command_line("", words)
}

#[test]
fn dropped_paths_are_one_line_and_control_characters_are_refused() {
    let line = |paths: &[&str]| quote_paths("", &paths.iter().map(std::path::PathBuf::from).collect::<Vec<_>>());
    assert_eq!(line(&["/tmp/a.rs", "/home/me/문서/보고서.md"]).unwrap(), "/tmp/a.rs /home/me/문서/보고서.md ");
    assert_eq!(line(&["/tmp/bad\nname"]), Err("drop"));
    assert_eq!(line(&[]), Err("drop"));
    assert_eq!(line(&["/tmp/bad\nname", "/tmp/ok"]).unwrap(), "/tmp/ok ");
}
