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

    fn open(cols: u16, rows: u16) -> Option<(Self, Self::Reader, Self::Writer)> {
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
        if let Some(home) = std::env::home_dir() {
            cmd.cwd(home);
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
    let (shell, mut reader, mut writer) = LocalShell::open(80, 24).unwrap();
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
