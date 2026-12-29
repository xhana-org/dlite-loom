use super::*;
use std::fs;

#[test]
fn head_headers() {
    let head = parse_head(b"# branch.oid abc\0# branch.head feat/x\0# branch.upstream origin/feat/x\0# branch.ab +2 -1\01 .M N... 100644 100644 100644 a b f.txt\0");
    assert_eq!(head.branch.as_deref(), Some("feat/x"));
    assert_eq!(head.oid.as_deref(), Some("abc"));
    assert_eq!(head.upstream.as_deref(), Some("origin/feat/x"));
    assert_eq!((head.ahead, head.behind), (2, 1));
    let fresh = parse_head(b"# branch.oid (initial)\0# branch.head (detached)\0");
    assert!(fresh.oid.is_none() && fresh.branch.is_none());
}

#[test]
fn raw_then_numstat_with_rename_binary_and_colon_path() {
    let out = b":100644 100644 a b R087\0old name.txt\0new name.txt\0:000000 100644 0 c A\0:odd\0:100644 100644 d e M\0img.png\0\
3\t1\t\0old name.txt\0new name.txt\05\t0\t:odd\0-\t-\timg.png\0";
    let files = parse_changes(out);
    assert_eq!(files.len(), 3);
    assert_eq!(files[0].change, Change::Renamed);
    assert_eq!(files[0].from.as_deref(), Some("old name.txt"));
    assert_eq!((files[0].added, files[0].removed), (Some(3), Some(1)));
    assert_eq!(files[1].path, ":odd");
    assert_eq!(files[1].added, Some(5));
    assert!(files[2].binary && files[2].added.is_none());
}

#[test]
fn conflicted_path_listed_once() {
    let out = b":000000 100644 0 0 U\0f\0:100644 100644 a 0 M\0f\0:100644 100644 b 0 M\0g\00\t0\tf\04\t0\tf\01\t0\tg\0";
    let files = parse_changes(out);
    assert_eq!(files.len(), 2);
    assert_eq!((files[0].change, files[0].added), (Change::Unmerged, None));
    assert_eq!((files[1].path.as_str(), files[1].added), ("g", Some(1)));
}

#[test]
fn hunks_follow_range_counts() {
    let patch = b"diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1,2 +1,3 @@ fn main\n a\n-b\n+B\n+c\n\\ No newline at end of file\ndiff --git a/g b/g\n--- a/g\n+++ b/g\n@@ -3 +3 @@\n-x\n+y\n";
    let (hunks, cut) = parse_hunks(patch, 100);
    assert!(!cut);
    assert_eq!(hunks.len(), 2);
    assert_eq!(hunks[0].section, "fn main");
    let kinds: Vec<_> = hunks[0].lines.iter().map(|l| l.kind).collect();
    assert_eq!(kinds, [LineKind::Context, LineKind::Removed, LineKind::Added, LineKind::Added, LineKind::NoNewline]);
    assert_eq!(hunks[0].lines[3].new, Some(3));
    assert_eq!(hunks[0].lines[1].old, Some(2));
    // `--- a/g` after the first hunk is a header, not a removed line.
    assert_eq!(hunks[1].lines.len(), 2);
    assert_eq!((hunks[1].old_start, hunks[1].old_lines), (3, 1));
    let (short, cut) = parse_hunks(patch, 2);
    assert!(cut);
    assert_eq!(short[0].lines.len(), 2);
}

#[test]
fn branch_lines_skip_symbolic_refs() {
    let out = b"refs/heads/main\0main\0origin/main\0*\0\0abc\nrefs/remotes/origin/HEAD\0origin\0\0 \0refs/remotes/origin/main\0def\nrefs/remotes/origin/main\0origin/main\0\0 \0\0def\n";
    let branches = parse_branches(out);
    assert_eq!(branches.len(), 2);
    assert!(branches[0].current && !branches[0].remote);
    assert!(branches[1].remote);
}

fn sh(dir: &Path, args: &[&str]) {
    let status = git(dir).args(args).stdout(Stdio::null()).stderr(Stdio::null()).status().unwrap();
    assert!(status.success(), "git {args:?}");
}

/// A real repository through the installed git; skipped where git is missing.
#[test]
fn real_repository_layers_and_branches() {
    if Command::new("git").arg("--version").output().is_err() {
        return;
    }
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    sh(dir, &["init", "-q", "-b", "main"]);
    sh(dir, &["config", "user.email", "t@example.com"]);
    sh(dir, &["config", "user.name", "t"]);
    fs::write(dir.join("a.txt"), "one\ntwo\n").unwrap();
    sh(dir, &["add", "."]);
    sh(dir, &["commit", "-qm", "init"]);
    let cli = GitCli::default();
    let root = cli.root(&dir.join(".")).unwrap();
    cli.create(&root, "feat", "main").unwrap();
    assert!(cli.create(&root, "bad..name", "main").is_err());
    fs::write(dir.join("a.txt"), "one\nTWO\n").unwrap();
    sh(dir, &["commit", "-qam", "edit a"]);
    fs::write(dir.join("b.txt"), "staged\n").unwrap();
    sh(dir, &["add", "b.txt"]);
    fs::write(dir.join("a.txt"), "one\nTWO\nthree").unwrap();
    fs::write(dir.join("new file.txt"), "fresh\n").unwrap();

    let head = cli.head(&root).unwrap();
    assert_eq!(head.branch.as_deref(), Some("feat"));
    let names: Vec<_> = cli.branches(&root).unwrap().into_iter().map(|b| (b.name, b.current)).collect();
    assert!(names.contains(&("feat".into(), true)) && names.contains(&("main".into(), false)));

    let commits = cli.history(&root, head.oid.as_deref().unwrap(), Some("main"), 0, 50).unwrap();
    assert_eq!(commits.len(), 1);
    assert_eq!(commits[0].subject, "edit a");
    let in_commit = cli.files(&root, Layer::Commit(&commits[0].oid)).unwrap();
    assert_eq!((in_commit[0].path.as_str(), in_commit[0].added, in_commit[0].removed), ("a.txt", Some(1), Some(1)));

    let staged = cli.files(&root, Layer::Staged).unwrap();
    assert_eq!((staged[0].path.as_str(), staged[0].change), ("b.txt", Change::Added));
    let unstaged = cli.files(&root, Layer::Unstaged).unwrap();
    assert_eq!(unstaged.len(), 2);
    assert_eq!(unstaged[1].change, Change::Untracked);
    assert_eq!((unstaged[1].added, unstaged[1].removed, unstaged[1].binary), (Some(1), Some(0), false));

    let (hunks, cut) = cli.hunks(&root, Layer::Unstaged, "a.txt", None, false, 100).unwrap();
    assert!(!cut);
    assert!(hunks[0].lines.iter().any(|l| l.kind == LineKind::NoNewline));
    let (fresh, _) = cli.hunks(&root, Layer::Unstaged, "new file.txt", None, true, 100).unwrap();
    assert_eq!(fresh[0].lines[0].text, "fresh");
    let (root_hunks, _) = cli.hunks(&root, Layer::Commit(&commits[0].oid), "a.txt", None, false, 100).unwrap();
    assert_eq!(root_hunks[0].lines.len(), 3);

    // The worktree change to a.txt blocks nothing here, so switching back keeps it.
    sh(dir, &["stash", "-q"]);
    cli.switch(&root, "main").unwrap();
    assert_eq!(cli.head(&root).unwrap().branch.as_deref(), Some("main"));
    assert!(cli.switch(&root, "-x").is_err());
    assert!(matches!(cli.switch(&root, "nope"), Err(GitError::Refused(_))));
}

#[test]
fn worktree_records_name_their_branch() {
    let out = b"worktree /r\0HEAD a\0branch refs/heads/main\0\0worktree /r.worktrees/feat-x\0HEAD b\0branch refs/heads/feat/x\0locked\0\0worktree /d\0HEAD c\0detached\0\0";
    let trees = parse_worktrees(out);
    let got: Vec<_> = trees.iter().map(|t| (t.folder.to_str().unwrap(), t.branch.as_deref())).collect();
    assert_eq!(got, [("/r", Some("main")), ("/r.worktrees/feat-x", Some("feat/x")), ("/d", None)]);
}

/// Adding, listing and removing worktrees through the installed git; skipped where git is missing.
#[test]
fn real_worktrees_are_added_listed_and_removed() {
    if Command::new("git").arg("--version").output().is_err() {
        return;
    }
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("repo");
    fs::create_dir(&dir).unwrap();
    sh(&dir, &["init", "-q", "-b", "main"]);
    sh(&dir, &["config", "user.email", "t@example.com"]);
    sh(&dir, &["config", "user.name", "t"]);
    fs::write(dir.join("a.txt"), "one\n").unwrap();
    sh(&dir, &["add", "."]);
    sh(&dir, &["commit", "-qm", "init"]);
    sh(&dir, &["branch", "old"]);
    let cli = GitCli::default();
    let root = cli.root(&dir).unwrap();
    let fresh = tmp.path().join("repo.worktrees").join("feat-x");
    cli.add_worktree(&root, &fresh, "feat/x", true).unwrap();
    let existing = tmp.path().join("repo.worktrees").join("old");
    cli.add_worktree(&root, &existing, "old", false).unwrap();
    assert!(matches!(cli.add_worktree(&root, &tmp.path().join("again"), "old", false), Err(GitError::Refused(_))));
    assert!(cli.add_worktree(&root, &tmp.path().join("bad"), "bad..name", true).is_err());
    // A branch only a remote has: git makes the local one, tracking it.
    sh(&dir, &["remote", "add", "origin", "https://example.invalid/r.git"]);
    sh(&dir, &["update-ref", "refs/remotes/origin/far", "HEAD"]);
    let far = tmp.path().join("repo.worktrees").join("far");
    cli.add_worktree(&root, &far, "far", false).unwrap();
    cli.remove_worktree(&root, &far).unwrap();
    let branches: Vec<_> = cli.worktrees(&root).unwrap().into_iter().map(|t| t.branch).collect();
    assert_eq!(branches, [Some("main".into()), Some("feat/x".into()), Some("old".into())]);
    fs::write(existing.join("dirty.txt"), "x").unwrap();
    assert!(matches!(cli.remove_worktree(&root, &existing), Err(GitError::Refused(_))));
    cli.remove_worktree(&root, &fresh).unwrap();
    assert!(!fresh.exists());
    assert_eq!(cli.worktrees(&root).unwrap().len(), 2);
}

#[test]
fn merge_pages_keep_both_parents_even_after_head_moves() {
    if Command::new("git").arg("--version").output().is_err() { return; }
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path();
    sh(dir, &["init", "-q", "-b", "main"]);
    sh(dir, &["config", "user.email", "t@example.com"]);
    sh(dir, &["config", "user.name", "t"]);
    sh(dir, &["commit", "--allow-empty", "-qm", "root"]);
    sh(dir, &["checkout", "-qb", "side"]);
    sh(dir, &["commit", "--allow-empty", "-qm", "right"]);
    sh(dir, &["checkout", "-q", "main"]);
    sh(dir, &["commit", "--allow-empty", "-qm", "left"]);
    sh(dir, &["merge", "--no-ff", "-qm", "join", "side"]);
    let head = GitCli::default().resolve_commit(dir, "HEAD").unwrap();
    let first = GitCli::default().history(dir, &head, None, 0, 2).unwrap();
    let side = GitCli::default().branches(dir).unwrap().into_iter().find(|b| b.name == "side").unwrap();
    assert_eq!(first[0].parents.len(), 2);
    assert_eq!(first[0].parents[1], side.oid);
    sh(dir, &["commit", "--allow-empty", "-qm", "new"]);
    let next = GitCli::default().history(dir, &head, None, 2, 2).unwrap();
    assert_eq!(next.len(), 2);
    assert_ne!(first[1].oid, next[0].oid);
    assert!(first[0].parents.contains(&first[1].oid) && first[0].parents.contains(&next[0].oid));
    assert!(next[1].parents.is_empty());
}

#[test]
fn fetch_moves_only_the_remote_branches_and_a_stuck_git_is_ended() {
    if Command::new("git").arg("--version").output().is_err() {
        return;
    }
    let tmp = tempfile::tempdir().unwrap();
    let (there, here) = (tmp.path().join("there"), tmp.path().join("here"));
    fs::create_dir(&there).unwrap();
    sh(&there, &["init", "-q", "-b", "main"]);
    sh(&there, &["config", "user.name", "t"]);
    sh(&there, &["config", "user.email", "t@example.com"]);
    sh(&there, &["commit", "-qm", "one", "--allow-empty"]);
    // No remote: nothing to do.
    GitCli::default().fetch(&there).unwrap();
    sh(tmp.path(), &["clone", "-q", there.to_str().unwrap(), here.to_str().unwrap()]);
    sh(&there, &["commit", "-qm", "two", "--allow-empty"]);
    let before = GitCli::default().head(&here).unwrap();
    assert_eq!(before.behind, 0);
    GitCli::default().fetch(&here).unwrap();
    let after = GitCli::default().head(&here).unwrap();
    assert_eq!((after.oid, after.behind), (before.oid, 1));
    assert!(!here.join(".git/FETCH_HEAD").exists());
    sh(&here, &["remote", "set-url", "origin", tmp.path().join("gone").to_str().unwrap()]);
    assert!(matches!(GitCli::default().fetch(&here), Err(GitError::Refused(_))));

    let mut stuck = git(&here);
    stuck.args(["-c", "alias.stuck=!sleep 5", "stuck"]);
    let started = Instant::now();
    assert!(matches!(bounded(stuck, Duration::from_millis(200)), Err(GitError::TimedOut)));
    let mut stuck = git(&here);
    stuck.args(["cat-file", "--batch"]).stdin(Stdio::piped());
    assert!(matches!(listing_for(stuck, Duration::from_millis(200)), Err(GitError::TimedOut)));
    assert!(started.elapsed() < Duration::from_secs(4));
}
