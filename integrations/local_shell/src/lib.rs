use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use std::io::{Read, Write};

mod integration;

pub struct LocalShell {
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn Child + Send + Sync>,
}

fn size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        cols,
        rows,
        pixel_width: cols * 8,
        pixel_height: rows * 22,
    }
}

impl loom_contract::Shell for LocalShell {
    type Reader = Box<dyn Read + Send>;
    type Writer = Box<dyn Write + Send>;
    type Directory = std::path::Path;

    fn open(cols: u16, rows: u16, directory: Option<&std::path::Path>, env: &[(&str, &str)]) -> Option<(Self, Self::Reader, Self::Writer)> {
        let pair = native_pty_system().openpty(size(cols, rows)).ok()?;
        #[cfg(windows)]
        let mut cmd = CommandBuilder::new("powershell.exe");
        #[cfg(windows)]
        cmd.arg("-NoLogo");
        #[cfg(all(not(test), windows))]
        cmd.args(["-NoExit", "-EncodedCommand", &integration::powershell()]);
        #[cfg(all(test, windows))]
        cmd.args([
            "-NoProfile",
            "-Command",
            "[Console]::WriteLine('READY'); $line = [Console]::ReadLine(); [Console]::WriteLine($line.ToUpperInvariant())",
        ]);
        #[cfg(not(windows))]
        let mut cmd = CommandBuilder::new_default_prog();
        #[cfg(not(windows))]
        integration::unix(&mut cmd);
        cmd.env("TERM", "xterm-256color");
        for (name, value) in env {
            cmd.env(name, value);
        }
        // A workspace folder that is gone (moved, unmounted) falls back to home.
        if let Some(folder) = directory.filter(|d| d.is_dir()).map(std::path::Path::to_path_buf).or_else(std::env::home_dir) {
            cmd.cwd(folder);
        }
        let reader = pair.master.try_clone_reader().ok()?;
        let writer = pair.master.take_writer().ok()?;
        let child = pair.slave.spawn_command(cmd).ok()?;
        Some((
            Self {
                master: pair.master,
                child,
            },
            reader,
            writer,
        ))
    }
    fn resize(&self, cols: u16, rows: u16) -> bool {
        self.master.resize(size(cols, rows)).is_ok()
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
    let (shell, mut reader, mut writer) = LocalShell::open(80, 24, None, &[]).unwrap();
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

/// The PATH of the login shell a terminal tab opens. An app opened from the macOS Finder or a
/// Linux desktop does not get what the user's shell files add to it. None when the shell does not
/// answer within a few seconds.
#[cfg(unix)]
pub fn login_path() -> Option<String> {
    let mut command = std::process::Command::new(CommandBuilder::new_default_prog().get_shell());
    // Interactive too: `.zshrc` and `.bashrc` add folders. The startup files may print, so the
    // PATH is on a last line of its own.
    command.args(["-i", "-l", "-c", r#"printf '\n%s' "$PATH""#]).stdin(std::process::Stdio::null());
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    std::thread::spawn(move || tx.send(command.output()));
    let output = rx.recv_timeout(std::time::Duration::from_secs(5)).ok()?.ok()?;
    let path = String::from_utf8(output.stdout).ok()?.lines().last()?.to_owned();
    path.starts_with('/').then_some(path)
}

#[cfg(all(test, unix))]
#[test]
fn login_path_has_the_system_folders() {
    let path = login_path().unwrap();
    assert!(std::env::split_paths(&path).any(|dir| dir == std::path::Path::new("/usr/bin")), "{path}");
}

/// Dropped files as one line for the shell `LocalShell::open` starts (PowerShell on Windows,
/// the user's login shell elsewhere), the way a terminal emulator types them: each path
/// quoted only when needed, separated by spaces, with a trailing space to keep typing.
/// Paths that are not UTF-8 or hold control characters cannot be typed safely and are
/// skipped; `Err("drop")` when none is left.
pub fn quote_paths(paths: &[std::path::PathBuf]) -> Result<String, &'static str> {
    let mut line = String::new();
    for path in paths {
        let Some(text) = path.to_str() else { continue };
        if text.is_empty() || text.chars().any(char::is_control) {
            continue;
        }
        line.push_str(&quote(text));
        line.push(' ');
    }
    if line.is_empty() {
        Err("drop")
    } else {
        Ok(line)
    }
}

fn plain(c: char) -> bool {
    c.is_alphanumeric()
        || matches!(c, '/' | '.' | '_' | '-' | '+' | ':' | '%' | '=')
        // PowerShell reads a bare `,` as an array and `@` as splatting.
        || if cfg!(windows) { c == '\\' } else { matches!(c, ',' | '@') }
}

fn quote(text: &str) -> String {
    if text.chars().all(plain) {
        return text.to_owned();
    }
    // PowerShell expands `$` and backticks inside double quotes; its single quotes are literal.
    #[cfg(windows)]
    {
        if text.contains(['$', '`']) {
            format!("'{}'", text.replace('\'', "''"))
        } else {
            format!("\"{text}\"")
        }
    }
    // POSIX shells and fish both read 'a'\''b' as a'b.
    #[cfg(not(windows))]
    {
        format!("'{}'", text.replace('\'', r"'\''"))
    }
}

#[cfg(test)]
mod quote_tests {
    use super::quote_paths;
    use std::path::PathBuf;

    fn line(paths: &[&str]) -> Result<String, &'static str> {
        quote_paths(&paths.iter().map(PathBuf::from).collect::<Vec<_>>())
    }

    #[test]
    fn plain_paths_stay_bare_and_end_with_a_space() {
        assert_eq!(
            line(&["/tmp/a.rs", "/home/me/문서/보고서.md"]).unwrap(),
            "/tmp/a.rs /home/me/문서/보고서.md "
        );
    }

    #[test]
    fn control_characters_and_empty_input_are_refused() {
        assert_eq!(line(&["/tmp/bad\nname"]), Err("drop"));
        assert_eq!(line(&[]), Err("drop"));
        assert_eq!(line(&["/tmp/bad\nname", "/tmp/ok"]).unwrap(), "/tmp/ok ");
    }

    #[cfg(not(windows))]
    #[test]
    fn posix_paths_with_spaces_or_quotes_are_single_quoted() {
        assert_eq!(line(&["/tmp/my file.png"]).unwrap(), "'/tmp/my file.png' ");
        assert_eq!(
            line(&["/tmp/it's $HOME"]).unwrap(),
            r"'/tmp/it'\''s $HOME' "
        );
    }

    #[cfg(windows)]
    #[test]
    fn windows_paths_use_double_quotes_unless_powershell_would_expand() {
        assert_eq!(line(&[r"C:\Users\me\a.rs"]).unwrap(), r"C:\Users\me\a.rs ");
        assert_eq!(
            line(&[r"C:\My Files\a.png"]).unwrap(),
            "\"C:\\My Files\\a.png\" "
        );
        assert_eq!(
            line(&[r"C:\cost $5\it's.txt"]).unwrap(),
            r"'C:\cost $5\it''s.txt' "
        );
        assert_eq!(line(&[r"C:\a,b@c.txt"]).unwrap(), "\"C:\\a,b@c.txt\" ");
    }
}
