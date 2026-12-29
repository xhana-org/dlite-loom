use loom_git::Workbench;
use std::{
    fs,
    process::Command,
    time::{Duration, Instant},
};

#[test]
fn observes_external_writes_against_the_last_saved_contents() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let git = |args: &[&str]| {
        assert!(
            Command::new("git")
                .current_dir(dir)
                .args(args)
                .status()
                .unwrap()
                .success()
        )
    };
    git(&["init", "-q"]);
    fs::write(dir.join(".gitignore"), "*.tmp\n").unwrap();
    let file = dir.join("tracked.txt");
    fs::write(&file, "base\n").unwrap();
    fs::write(dir.join("clean.txt"), "old\n").unwrap();
    git(&["add", "."]);
    fs::write(&file, "dirty\n").unwrap();
    let bench = Workbench::new(git_cli::GitCli::default());
    let mut cursor = 0;
    let mut wait = |ready: bool| {
        let until = Instant::now() + Duration::from_secs(8);
        loop {
            let page =
                serde_json::to_value(bench.timeline(file_watch::NativeWatch, dir, "test", cursor, false).unwrap()).unwrap();
            assert!(!page["gap"].as_bool().unwrap(), "{page}");
            cursor = page["after"].as_u64().unwrap();
            if ready && page["ready"] == true {
                return page;
            }
            if !ready && !page["entries"].as_array().unwrap().is_empty() {
                assert_eq!(page["entries"].as_array().unwrap().len(), 1, "{page}");
                return page["entries"][0].clone();
            }
            assert!(Instant::now() < until, "{page}");
            std::thread::sleep(Duration::from_millis(40));
        }
    };
    assert_eq!(wait(true)["initial"], 1);
    fs::write(dir.join("ignored.tmp"), "skip").unwrap();
    fs::write(&file, "first\n").unwrap();
    let first = wait(false);
    assert_eq!(first["patch"]["hunks"][0]["lines"][0]["text"], "dirty");
    fs::write(&file, "second\n").unwrap();
    let second = wait(false);
    assert_eq!(second["patch"]["hunks"][0]["lines"][0]["text"], "first");
    git(&["add", "tracked.txt"]);
    fs::write(dir.join("clean.txt"), "new\n").unwrap();
    assert_eq!(wait(false)["patch"]["hunks"][0]["lines"][0]["text"], "old");
    let other = dir.join("new file.txt");
    fs::write(&other, "new\n").unwrap();
    assert_eq!(wait(false)["change"], "added");
    fs::remove_file(other).unwrap();
    assert_eq!(wait(false)["change"], "deleted");
    bench.timeline(file_watch::NativeWatch, dir, "test", 0, true).unwrap();
}

/// Ignored folders stay out of the queue, also when their rule comes or goes while watching.
#[test]
fn follows_the_ignore_rules_as_they_change() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let git = |args: &[&str]| assert!(Command::new("git").current_dir(dir).args(args).status().unwrap().success());
    git(&["init", "-q"]);
    fs::write(dir.join(".gitignore"), "target/\n*.tmp\n").unwrap();
    fs::write(dir.join("mark.txt"), "0").unwrap();
    for folder in ["target", "out", "scratch"] { fs::create_dir(dir.join(folder)).unwrap(); }
    fs::write(dir.join("target/seed"), "x").unwrap();
    // Holds only an ignored file, but is not ignored itself.
    fs::write(dir.join("scratch/a.tmp"), "x").unwrap();
    git(&["add", ".gitignore", "mark.txt"]);
    let bench = Workbench::new(git_cli::GitCli::default());
    let mut cursor = 0;
    let mut poll = || {
        let page = serde_json::to_value(bench.timeline(file_watch::NativeWatch, dir, "test", cursor, false).unwrap()).unwrap();
        cursor = page["after"].as_u64().unwrap();
        assert_eq!((page["gap"].as_bool(), page["lost"].as_u64()), (Some(false), Some(0)), "{page}");
        std::thread::sleep(Duration::from_millis(40));
        page
    };
    let until = Instant::now() + Duration::from_secs(8);
    while poll()["ready"] != true { assert!(Instant::now() < until); }
    // Everything seen up to and including a change of `last`.
    let mut seen = |last: &str| {
        let until = Instant::now() + Duration::from_secs(20);
        let mut paths = std::collections::BTreeSet::new();
        while !paths.contains(last) {
            assert!(Instant::now() < until, "{last}: {paths:?}");
            paths.extend(poll()["entries"].as_array().unwrap().iter().map(|e| e["path"].as_str().unwrap().to_owned()));
        }
        paths.into_iter().collect::<Vec<_>>()
    };

    for n in 0..3000 { fs::write(dir.join(format!("target/{n}")), "x").unwrap(); }
    fs::write(dir.join("scratch/new.txt"), "x").unwrap();
    assert_eq!(seen("scratch/new.txt"), ["scratch/new.txt"]);

    fs::write(dir.join("out/a"), "1").unwrap();
    assert_eq!(seen("out/a"), ["out/a"]);
    fs::write(dir.join(".gitignore"), "target/\n*.tmp\nout/\n").unwrap();
    assert_eq!(seen(".gitignore"), [".gitignore"]);
    fs::write(dir.join("out/a"), "2").unwrap();
    fs::remove_file(dir.join("out/a")).unwrap();
    fs::write(dir.join("out/b"), "1").unwrap();
    std::thread::sleep(Duration::from_millis(300));
    fs::write(dir.join("mark.txt"), "1").unwrap();
    assert_eq!(seen("mark.txt"), ["mark.txt"]);

    fs::write(dir.join(".gitignore"), "target/\n*.tmp\n").unwrap();
    assert_eq!(seen(".gitignore"), [".gitignore"]);
    fs::write(dir.join("out/c"), "1").unwrap();
    assert_eq!(seen("out/c"), ["out/c"]);
}

/// A flood nobody ignored is skipped, and the next change is compared with what the flood left.
#[test]
fn skips_a_flood_and_goes_on_from_what_it_left() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    let git = |args: &[&str]| assert!(Command::new("git").current_dir(dir).args(args).status().unwrap().success());
    git(&["init", "-q"]);
    fs::write(dir.join("mark.txt"), "base\n").unwrap();
    git(&["add", "mark.txt"]);
    fs::create_dir(dir.join("node_modules")).unwrap();
    let bench = Workbench::new(git_cli::GitCli::default());
    let mut cursor = 0;
    let mut poll = || {
        let page = serde_json::to_value(bench.timeline(file_watch::NativeWatch, dir, "test", cursor, false).unwrap()).unwrap();
        cursor = page["after"].as_u64().unwrap();
        std::thread::sleep(Duration::from_millis(40));
        page
    };
    let until = Instant::now() + Duration::from_secs(8);
    while poll()["ready"] != true { assert!(Instant::now() < until); }

    for n in 0..3000 { fs::write(dir.join(format!("node_modules/{n}")), "x").unwrap(); }
    fs::write(dir.join("mark.txt"), "during\n").unwrap();
    let until = Instant::now() + Duration::from_secs(20);
    let (mut flood, mut n) = (0, 0);
    let mark = loop {
        assert!(Instant::now() < until);
        n += 1;
        if n % 10 == 0 { fs::write(dir.join("mark.txt"), format!("after {n}\n")).unwrap(); }
        let page = poll();
        let entries = page["entries"].as_array().unwrap();
        flood += entries.iter().filter(|e| e["path"] != "mark.txt").count();
        if let Some(mark) = entries.iter().find(|e| e["path"] == "mark.txt") {
            assert!(page["lost"].as_u64().unwrap() > 0, "{page}");
            break mark.clone();
        }
    };
    assert_ne!(mark["patch"]["hunks"][0]["lines"][0]["text"], "base");
    assert!(flood <= 120, "{flood}");
}
