use loom_contract::CollectorLaunch;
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
fn write_scripts(dir: &Path) -> &'static str {
    let (name, main, child) = if cfg!(windows) {
        ("collect.ps1",
            "Start-Process powershell.exe -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','child.ps1'\nwhile ($true) { [IO.File]::WriteAllText(\"$PSScriptRoot\\main.txt\", [DateTime]::Now.Ticks); Start-Sleep -Milliseconds 50 }",
            "while ($true) { [IO.File]::WriteAllText(\"$PSScriptRoot\\child.txt\", [DateTime]::Now.Ticks); Start-Sleep -Milliseconds 50 }")
    } else {
        ("collect.sh", "sh child.ps1 &\nwhile :; do date +%N > main.txt; sleep 0.05; done", "while :; do date +%N > child.txt; sleep 0.05; done")
    };
    fs::write(dir.join(name), main).unwrap();
    fs::write(dir.join("child.ps1"), child).unwrap();
    name
}

#[test]
fn dropping_the_guard_ends_the_script_and_what_it_started() {
    let tmp = tempfile::tempdir().unwrap();
    let script = write_scripts(tmp.path());
    let (tx, rx) = mpsc::channel();
    let guard = ScriptProcess.launch(&tmp.path().join(script), move |code| tx.send(code).unwrap()).unwrap();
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
fn hears_the_exit_code() {
    let tmp = tempfile::tempdir().unwrap();
    let script = tmp.path().join(if cfg!(windows) { "collect.ps1" } else { "collect.sh" });
    fs::write(&script, "exit 3").unwrap();
    let (tx, rx) = mpsc::channel();
    let _guard = ScriptProcess.launch(&script, move |code| tx.send(code).unwrap()).unwrap();
    assert_eq!(rx.recv_timeout(Duration::from_secs(30)).unwrap(), Some(3));
}
