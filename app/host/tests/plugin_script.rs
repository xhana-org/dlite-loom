use loom_contract::ScriptLaunch;
use script_process::ScriptProcess;
use std::{fs, path::Path, sync::mpsc, time::{Duration, Instant}};

fn until(what: &str, done: impl Fn() -> bool) {
    let start = Instant::now();
    while !done() {
        assert!(start.elapsed() < Duration::from_secs(30), "{what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// A script that starts another process, each writing its own file over and over.
fn write_scripts(dir: &Path) -> String {
    let (name, main, child) = if cfg!(windows) {
        ("script.ps1",
            "Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','child.ps1'\nwhile ($true) { [IO.File]::WriteAllText(\"$PSScriptRoot\\main.txt\", [DateTime]::Now.Ticks); Start-Sleep -Milliseconds 50 }",
            "while ($true) { [IO.File]::WriteAllText(\"$PSScriptRoot\\child.txt\", [DateTime]::Now.Ticks); Start-Sleep -Milliseconds 50 }")
    } else {
        ("script.sh", "sh child.ps1 &\nwhile :; do date +%N > main.txt; sleep 0.05; done", "while :; do date +%N > child.txt; sleep 0.05; done")
    };
    fs::write(dir.join(name), main).unwrap();
    fs::write(dir.join("child.ps1"), child).unwrap();
    format!("{} {name}", if cfg!(windows) { "powershell -ExecutionPolicy Bypass -File" } else { "sh" })
}

#[test]
fn dropping_the_guard_ends_the_script_and_what_it_started() {
    let tmp = tempfile::tempdir().unwrap();
    let run = write_scripts(tmp.path());
    let (tx, rx) = mpsc::channel();
    let guard = ScriptProcess.launch(tmp.path(), &run, &[], None, move |end| tx.send(end.code).unwrap()).unwrap();
    until("both run", || tmp.path().join("main.txt").exists() && tmp.path().join("child.txt").exists());
    assert!(rx.try_recv().is_err());
    drop(guard);
    rx.recv_timeout(Duration::from_secs(10)).unwrap();
    std::thread::sleep(Duration::from_millis(500));
    let read = || ["main.txt", "child.txt"].map(|f| fs::read(tmp.path().join(f)).unwrap());
    let before = read();
    std::thread::sleep(Duration::from_millis(700));
    assert_eq!(before, read());
}

#[test]
fn a_command_line_runs_as_the_shell_reads_it_and_says_how_it_ended() {
    let tmp = tempfile::tempdir().unwrap();
    // A program of the folder's own, in a path with a space, beside one found on the PATH.
    let own = if cfg!(windows) {
        fs::create_dir(tmp.path().join("my env")).unwrap();
        fs::write(tmp.path().join("my env/hi.cmd"), "@echo %~1 %WHO%\r\n@exit /b 3\r\n").unwrap();
        r#""my env\hi.cmd" "two words""#
    } else {
        fs::create_dir(tmp.path().join("my env")).unwrap();
        fs::write(tmp.path().join("my env/hi"), "echo \"$1 $WHO\"; exit 3").unwrap();
        r#"sh 'my env/hi' 'two words'"#
    };
    let run = |line: &str, input: Option<&str>| {
        let (tx, rx) = mpsc::channel();
        let _guard = ScriptProcess.launch(tmp.path(), line, &[("WHO".to_owned(), "cpu".to_owned())], input, move |end| tx.send((end.code, end.out, end.err)).unwrap()).unwrap();
        rx.recv_timeout(Duration::from_secs(30)).unwrap()
    };
    let (code, out, _) = run(own, Some(""));
    assert_eq!((code, out.trim()), (Some(3), "two words cpu"));
    assert_eq!(run("exit 5", None).0, Some(5), "with nothing given, only how it ended is told");
    let echo = if cfg!(windows) { "python -c \"import sys; print(sys.stdin.read()); print('경고', file=sys.stderr)\"" } else { "cat; echo 경고 >&2" };
    let (code, out, err) = run(echo, Some("안녕"));
    assert_eq!((code, out.trim(), err.trim()), (Some(0), "안녕", "경고"));
    assert_ne!(run("no-such-program-here", Some("")).0, Some(0));
}
