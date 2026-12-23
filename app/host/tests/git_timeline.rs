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
    let bench = Workbench::new(git_cli::GitCli);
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
