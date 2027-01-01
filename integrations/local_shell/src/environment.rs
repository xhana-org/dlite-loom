//! The environment of the user's login shell. An app opened from the macOS Finder or a Linux desktop
//! starts without what the user's shell files set: folders on PATH, proxies, where a CLI keeps its
//! sign-in.
//!
//! The shell starts this same program with [`PRINT`], which writes the environment it was given. So
//! nothing depends on the shell's own way to print variables, and a value may hold line breaks.

#[cfg(unix)]
use std::{
    ffi::OsString,
    io::{Read, Write},
    os::unix::{ffi::{OsStrExt, OsStringExt}, process::CommandExt},
    path::Path,
    process::{Command, Stdio},
    sync::mpsc::sync_channel,
    thread,
    time::Duration,
};

/// The argument that makes the app print its environment and end.
#[cfg(unix)]
const PRINT: &str = "--print-environment";
/// Stands before and after the environment: startup files may print too.
const MARK: &[u8] = b"__LOOM_ENVIRONMENT__";
/// Each start of the shell: its files may load version managers from a cold disk.
#[cfg(unix)]
const WITHIN: Duration = Duration::from_secs(10);
/// What a shell keeps about itself, not what the user set.
const OWN: &[&[u8]] = &[b"_", b"PWD", b"OLDPWD", b"SHLVL", b"TERM"];

/// Prints the environment when the app was started for that; true: the app has nothing else to do.
#[cfg(unix)]
pub fn print_environment() -> bool {
    if std::env::args_os().nth(1).is_none_or(|arg| arg != PRINT) {
        return false;
    }
    let mut out = MARK.to_vec();
    for (name, value) in std::env::vars_os() {
        out.extend([name.as_bytes(), b"=", value.as_bytes(), b"\0"].concat());
    }
    out.extend(MARK);
    let mut stdout = std::io::stdout();
    let _ = stdout.write_all(&out).and_then(|()| stdout.flush());
    true
}

/// The variables the user's login shell ends up with. None: it did not give them.
#[cfg(unix)]
pub fn login_environment() -> Option<Vec<(OsString, OsString)>> {
    let shell = portable_pty::CommandBuilder::new_default_prog().get_shell();
    let app = std::env::current_exe().ok()?;
    let line = format!("{} {PRINT}", crate::shells::quote_posix(app.to_str()?));
    // Interactive first: `.zshrc` and `.bashrc` set variables too. Files that cannot run without a
    // terminal (one that starts tmux) still leave what the login files set.
    [&["-i", "-l"][..], &["-l"]].into_iter().find_map(|flags| ask(Path::new(&shell), flags, &line, WITHIN))
}

/// What `line`, run by the shell, prints between the marks. It is read up to the closing mark and not
/// to the end of the output, which a program the startup files left running can hold open.
#[cfg(unix)]
fn ask(shell: &Path, flags: &[&str], line: &str, within: Duration) -> Option<Vec<(OsString, OsString)>> {
    let mut command = Command::new(shell);
    command.args(flags).args(["-c", line]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    // SAFETY: setsid is async-signal-safe. In a session of its own, an interactive shell cannot take
    // the terminal the app was started from, and it can be ended with all it started.
    unsafe {
        command.pre_exec(|| {
            libc::setsid();
            Ok(())
        });
    }
    let mut child = command.spawn().ok()?;
    let group = child.id() as libc::pid_t;
    let mut stdout = child.stdout.take()?;
    let (tx, rx) = sync_channel(1);
    thread::spawn(move || {
        let (mut output, mut buf) = (Vec::new(), [0; 8192]);
        let found = loop {
            match stdout.read(&mut buf) {
                Ok(n) if n > 0 => output.extend_from_slice(&buf[..n]),
                _ => break None,
            }
            if let Some(found) = read(&output) {
                break Some(found.into_iter().map(|(name, value)| (OsString::from_vec(name), OsString::from_vec(value))).collect());
            }
        };
        let _ = tx.send(found);
        let _ = child.wait();
    });
    rx.recv_timeout(within).unwrap_or_else(|_| {
        // SAFETY: a plain call; the shell has not been waited for, so the id is still its own.
        unsafe { libc::kill(-group, libc::SIGKILL) };
        None
    })
}

/// The variables between the two marks; None until both are there.
#[cfg(any(unix, test))]
fn read(output: &[u8]) -> Option<Vec<(Vec<u8>, Vec<u8>)>> {
    let mark = |from: usize| output[from..].windows(MARK.len()).position(|w| w == MARK).map(|at| from + at);
    let start = mark(0)? + MARK.len();
    let end = mark(start)?;
    Some(output[start..end].split(|b| *b == 0).filter_map(|entry| {
        let at = entry.iter().position(|b| *b == b'=').filter(|at| *at > 0)?;
        let (name, value) = (&entry[..at], &entry[at + 1..]);
        (!OWN.contains(&name)).then(|| (name.to_vec(), value.to_vec()))
    }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn variables_are_read_between_the_marks_whatever_else_is_printed() {
        let mark = std::str::from_utf8(MARK).unwrap();
        let output = format!("Welcome\nA=no{mark}PATH=/a:/b\0TWO=1\n2=3\0EMPTY=\0SHLVL=2\0PWD=/\0{mark}bye");
        let pair = |name: &str, value: &str| (name.as_bytes().to_vec(), value.as_bytes().to_vec());
        assert_eq!(read(output.as_bytes()), Some(vec![pair("PATH", "/a:/b"), pair("TWO", "1\n2=3"), pair("EMPTY", "")]));
        assert_eq!(read(format!("{mark}PATH=/a\0").as_bytes()), None);
        assert_eq!(read(b""), None);
    }

    /// Stands in for the app, which a test run is not.
    #[cfg(unix)]
    fn printed() -> String {
        let mark = std::str::from_utf8(MARK).unwrap();
        format!("printf %s {mark}; env | tr '\\n' '\\0'; printf %s {mark}")
    }

    #[cfg(unix)]
    #[test]
    fn a_shell_gives_its_variables_even_when_something_keeps_its_output_open() {
        let start = std::time::Instant::now();
        let line = format!("echo hello; export LOOM_T='a b'; sleep 20 & {}", printed());
        let found = ask(Path::new("/bin/sh"), &["-l"], &line, WITHIN).unwrap();
        assert!(found.contains(&("LOOM_T".into(), "a b".into())));
        assert!(found.iter().any(|(name, _)| name == "PATH"));
        assert!(start.elapsed() < WITHIN);
    }

    #[cfg(unix)]
    #[test]
    fn a_shell_that_hangs_or_ends_early_gives_nothing() {
        let short = Duration::from_millis(300);
        assert_eq!(ask(Path::new("/bin/sh"), &[], "sleep 20", short), None);
        assert_eq!(ask(Path::new("/bin/sh"), &[], "exit 1", WITHIN), None);
        assert_eq!(ask(Path::new("/no/such/shell"), &[], "", short), None);
    }
}
