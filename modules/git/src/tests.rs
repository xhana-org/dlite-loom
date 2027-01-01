use super::*;
use loom_contract::{Branch, Commit, DiffLine, FileChange, Head, Hunk, Layer, Worktree};
use std::sync::Mutex;

#[derive(Default)]
struct Fake {
    upstream: Option<&'static str>,
    behind: u32,
    commits: usize,
    staged: bool,
    unborn: bool,
    asked_base: Mutex<Option<String>>,
    removed: Mutex<Option<PathBuf>>,
    added: Mutex<Vec<(PathBuf, String, bool)>>,
    fetched: Mutex<u32>,
}

type E = GitError<String>;

impl Repository<Path> for Fake {
    type Text = String;
    type Root = PathBuf;
    type Branches = Vec<Branch<String>>;
    type Parents = Vec<String>;
    type Commits = Vec<Commit<String, Self::Parents>>;
    type Files = Vec<FileChange<String>>;
    type Lines = Vec<DiffLine<String>>;
    type Hunks = Vec<Hunk<String, Vec<DiffLine<String>>>>;
    type Worktrees = Vec<Worktree<String, PathBuf>>;
    fn root(&self, folder: &Path) -> std::result::Result<PathBuf, E> {
        Ok(folder.to_path_buf())
    }
    fn head(&self, _: &Path) -> std::result::Result<Head<String>, E> {
        Ok(Head { branch: Some("feat".into()), oid: (!self.unborn).then(|| "abc".into()), upstream: self.upstream.map(Into::into), ahead: 0, behind: self.behind })
    }
    fn branches(&self, _: &Path) -> std::result::Result<Self::Branches, E> {
        let branch = |name: &str, remote, current| Branch { oid: format!("tip-{name}"), name: name.into(), remote, upstream: None, current };
        Ok(vec![branch("feat", false, true), branch("old", false, false), branch("origin/far", true, false)])
    }
    fn resolve_commit(&self, _: &Path, revision: &str) -> std::result::Result<String, E> {
        if revision == "missing" { return Err(GitError::Refused("bad revision".into())); }
        Ok(revision.into())
    }
    fn history(&self, _: &Path, head: &str, base: Option<&str>, offset: usize, limit: usize) -> std::result::Result<Self::Commits, E> {
        if head == "tip-origin/far" {
            assert_eq!(base, Some("abc"));
            return Ok((offset..self.behind as usize).take(limit).map(|i| Commit {
                oid: format!("r{i}"), parents: vec![], short: format!("r{i}"), subject: "s".into(), author: "a".into(), time: 0,
            }).collect());
        }
        assert_eq!(head, "abc");
        *self.asked_base.lock().unwrap() = base.map(str::to_owned);
        if base == Some("tip-origin/far") { return Ok(Vec::new()); }
        Ok((offset..self.commits).take(limit).map(|i| Commit {
            oid: format!("c{i}"), parents: vec![], short: format!("c{i}"), subject: "s".into(), author: "a".into(), time: 0,
        }).collect())
    }
    fn files(&self, _: &Path, layer: Layer<&str>) -> std::result::Result<Self::Files, E> {
        let file = |change| FileChange { path: "f".into(), from: None, change, added: Some(1), removed: Some(0), binary: false, inside: None };
        Ok(match layer {
            Layer::Unstaged => vec![file(Change::Modified), file(Change::Untracked)],
            Layer::Staged if self.staged => vec![file(Change::Added)],
            _ => vec![],
        })
    }
    fn hunks(&self, _: &Path, _: Layer<&str>, _: &str, _: Option<&str>, untracked: bool, _: usize) -> std::result::Result<(Self::Hunks, bool), E> {
        let line = DiffLine { kind: if untracked { LineKind::Added } else { LineKind::Context }, text: "x".into(), old: None, new: Some(1) };
        Ok((vec![Hunk { old_start: 0, old_lines: 0, new_start: 1, new_lines: 1, section: String::new(), lines: vec![line] }], false))
    }
    fn switch(&self, _: &Path, _: &str) -> std::result::Result<(), E> { Ok(()) }
    fn checkout(&self, _: &Path, _: &str) -> std::result::Result<(), E> { Ok(()) }
    fn create(&self, _: &Path, _: &str, _: &str) -> std::result::Result<(), E> { Ok(()) }
    fn folder(&self, _: &Path, folder: &str) -> std::result::Result<Self::Files, E> {
        Ok((0..450).map(|i| FileChange {
            path: format!("{folder}{i}"), from: None, change: Change::Untracked, added: None, removed: None, binary: false, inside: None,
        }).collect())
    }
    fn stage(&self, _: &Path, _: &[&str]) -> std::result::Result<(), E> { Ok(()) }
    fn unstage(&self, _: &Path, _: &[&str]) -> std::result::Result<(), E> { Ok(()) }
    fn discard(&self, _: &Path, _: &[&str]) -> std::result::Result<(), E> { Ok(()) }
    fn ignore(&self, _: &Path, _: &str) -> std::result::Result<(), E> { Ok(()) }
    fn commit(&self, _: &Path, _: &str) -> std::result::Result<(), E> { Ok(()) }
    fn fetch(&self, root: &Path) -> std::result::Result<(), E> {
        *self.fetched.lock().unwrap() += 1;
        if root == Path::new("offline") { Err(GitError::TimedOut) } else { Ok(()) }
    }
    fn worktrees(&self, _: &Path) -> std::result::Result<Self::Worktrees, E> {
        let tree = |folder: &str, branch: Option<&str>| Worktree { folder: folder.into(), branch: branch.map(Into::into) };
        Ok(vec![tree("repo", Some("feat")), tree("repo.worktrees/x", Some("x")), tree("detached", None)])
    }
    fn add_worktree(&self, _: &Path, folder: &Path, branch: &str, create: bool) -> std::result::Result<(), E> {
        if branch == "taken" {
            return Err(GitError::Refused("'taken' is already used by worktree at 'w'".into()));
        }
        self.added.lock().unwrap().push((folder.to_path_buf(), branch.into(), create));
        Ok(())
    }
    fn remove_worktree(&self, _: &Path, folder: &Path) -> std::result::Result<(), E> {
        *self.removed.lock().unwrap() = Some(folder.to_path_buf());
        Ok(())
    }
}

fn root() -> PathBuf {
    PathBuf::from("repo")
}

#[test]
fn stack_is_worktree_index_then_commits_newest_first() {
    let bench = Workbench::new(Fake { upstream: Some("origin/feat"), commits: 2, staged: true, ..Fake::default() });
    let o = bench.overview(&root(), &View::default()).unwrap();
    let keys: Vec<_> = o.layers.iter().map(|l| l.key.clone()).collect();
    assert_eq!(keys, [LayerKey::Unstaged, LayerKey::Staged, LayerKey::Commit { oid: "c0".into() }, LayerKey::Commit { oid: "c1".into() }]);
    assert_eq!(o.base.as_deref(), Some("origin/feat"));
    assert!(!o.base_chosen);
    assert!(o.history_base.is_none());
    assert_eq!(o.layers[0].files.as_ref().unwrap()[1].change, "untracked");
    assert!(o.layers[2].files.is_none());
}

#[test]
fn chosen_base_wins_and_is_kept_per_repository() {
    let mut view = View::default();
    view.set_base(&root(), Some("main".into()));
    let fake = Fake { upstream: Some("origin/feat"), commits: 1, ..Fake::default() };
    let bench = Workbench::new(fake);
    let o = bench.overview(&root(), &view).unwrap();
    assert_eq!((o.base.as_deref(), o.base_chosen), (Some("main"), true));
    assert_eq!(bench.repo.asked_base.lock().unwrap().as_deref(), Some("main"));
    // Empty index: no staged layer.
    assert!(!o.layers.iter().any(|l| l.key == LayerKey::Staged));
    assert!(view.base(Path::new("other")).is_none());
    view.set_base(&root(), Some(String::new()));
    assert!(view.base(&root()).is_none());
}

#[test]
fn no_base_falls_back_to_history_and_unborn_head_has_no_commit_layers() {
    let o = Workbench::new(Fake { commits: 3, ..Fake::default() }).overview(&root(), &View::default()).unwrap();
    assert!(o.base.is_none() && o.layers.len() == 4);
    let o = Workbench::new(Fake { upstream: Some("origin/feat"), commits: 3, unborn: true, ..Fake::default() }).overview(&root(), &View::default()).unwrap();
    assert_eq!(o.layers.len(), 1);
}

#[test]
fn automatic_base_falls_back_to_full_history_only_when_caught_up() {
    let bench = Workbench::new(Fake { upstream: Some("origin/far"), commits: 65, ..Fake::default() });
    let o = bench.overview(&root(), &View::default()).unwrap();
    assert!(o.history_base.is_none() && o.more_commits);
    let mut view = View::default();
    view.set_base(&root(), Some("origin/far".into()));
    let o = bench.overview(&root(), &view).unwrap();
    assert_eq!(o.history_base.as_deref(), Some("tip-origin/far"));
    assert!(!o.more_commits && o.layers.iter().all(|l| l.commit.is_none()));
}

#[test]
fn commits_only_the_upstream_has_come_apart_from_heads_own() {
    let overview = |behind, upstream| Workbench::new(Fake { upstream: Some(upstream), behind, commits: 2, ..Fake::default() })
        .overview(&root(), &View::default()).unwrap();
    let o = overview(2, "origin/far");
    let oids: Vec<_> = o.incoming.iter().map(|l| l.key.clone()).collect();
    assert_eq!(oids, [LayerKey::Commit { oid: "r0".into() }, LayerKey::Commit { oid: "r1".into() }]);
    assert_eq!(o.layers.len(), 3);
    assert!(overview(0, "origin/far").incoming.is_empty());
    // The upstream's branch is gone.
    assert!(overview(2, "origin/gone").incoming.is_empty());
    assert_eq!(overview(400, "origin/far").incoming.len(), INCOMING_LIMIT);
}

#[test]
fn history_pages_by_offset_and_checkout_guards_name() {
    let bench = Workbench::new(Fake { commits: 5, ..Fake::default() });
    let page = bench.history(&root(), "abc", None, 2, 2).unwrap();
    let oids: Vec<_> = page.layers.iter().map(|l| match &l.key { LayerKey::Commit { oid } => oid.as_str(), _ => "" }).collect();
    assert_eq!(oids, ["c2", "c3"]);
    assert!(page.more);
    assert_eq!(bench.checkout(&root(), "-f").unwrap_err().code, "GIT_NAME");
    assert!(bench.checkout(&root(), "c2").is_ok());
}

#[test]
fn commit_limit_and_bad_base_are_reported() {
    let o = Workbench::new(Fake { upstream: Some("u"), commits: COMMIT_LIMIT + 5, ..Fake::default() }).overview(&root(), &View::default()).unwrap();
    assert!(o.more_commits);
    assert_eq!(o.layers.len(), 1 + COMMIT_LIMIT);
    let mut view = View::default();
    view.set_base(&root(), Some("missing".into()));
    let o = Workbench::new(Fake::default()).overview(&root(), &view).unwrap();
    assert_eq!(o.base_problem.unwrap().code, "GIT_REFUSED");
}

#[test]
fn names_are_never_options_and_untracked_only_applies_to_the_worktree() {
    let bench = Workbench::new(Fake::default());
    assert_eq!(bench.switch(&root(), "-f").unwrap_err().code, "GIT_NAME");
    assert_eq!(bench.create(&root(), "x", " ").unwrap_err().code, "GIT_NAME");
    let file = FileRef { path: "f".into(), from: None, untracked: true };
    assert_eq!(bench.patch(&root(), &LayerKey::Unstaged, &file).unwrap().hunks[0].lines[0].kind, "added");
    assert_eq!(bench.patch(&root(), &LayerKey::Staged, &file).unwrap().hunks[0].lines[0].kind, "context");
}

#[test]
fn blank_commit_message_is_refused_before_git() {
    let bench = Workbench::new(Fake::default());
    assert_eq!(bench.commit(&root(), "  \n ").unwrap_err().code, "GIT_MESSAGE");
    assert!(bench.commit(&root(), "fix").is_ok());
}

#[test]
fn linked_worktrees_are_listed_and_only_they_are_removed() {
    let bench = Workbench::new(Fake::default());
    let overview = bench.overview(&root(), &View::default()).unwrap();
    let folders: Vec<_> = overview.worktrees.iter().map(|t| (t.folder.clone(), t.branch.clone())).collect();
    assert_eq!(folders, [(PathBuf::from("repo.worktrees/x"), Some("x".into())), (PathBuf::from("detached"), None)]);
    let code = |r: Result<()>| r.err().map(|p| p.code);
    assert_eq!(code(bench.remove_worktree(&root(), Path::new("repo"))), Some("GIT_WORKTREE"));
    assert_eq!(code(bench.remove_worktree(&root(), Path::new("elsewhere"))), Some("GIT_WORKTREE"));
    assert!(bench.remove_worktree(&root(), Path::new("repo.worktrees/x")).is_ok());
    assert_eq!(*bench.repo.removed.lock().unwrap(), Some(PathBuf::from("repo.worktrees/x")));
}

#[test]
fn a_branch_is_worked_on_in_its_own_worktree_beside_the_repository() {
    let bench = Workbench::new(Fake::default());
    let for_branch = |branch| bench.worktree_for(&root(), branch);
    // Checked out already: that worktree, nothing added.
    assert_eq!(for_branch("x"), Ok("repo.worktrees/x".into()));
    // A local branch, one only a remote has, and a new one.
    assert_eq!(for_branch("old"), Ok("repo.worktrees/old".into()));
    assert_eq!(for_branch("far"), Ok("repo.worktrees/far".into()));
    assert_eq!(for_branch("feat/y"), Ok("repo.worktrees/feat-y".into()));
    assert_eq!(*bench.repo.added.lock().unwrap(), [
        ("repo.worktrees/old".into(), "old".into(), false),
        ("repo.worktrees/far".into(), "far".into(), false),
        ("repo.worktrees/feat-y".into(), "feat/y".into(), true),
    ]);
    // Git's refusal comes back in its own words; a name read as an option never reaches git.
    assert_eq!(for_branch("taken"), Err(GitError::Refused("'taken' is already used by worktree at 'w'".into())));
    assert!(matches!(for_branch("-x"), Err(GitError::Refused(_))));
    assert_eq!(bench.repo.added.lock().unwrap().len(), 3);
}

#[test]
fn an_unasked_fetch_waits_out_its_age_per_repository_and_a_failure_counts() {
    let bench = Workbench::new(Fake::default());
    let hour = Some(Duration::from_secs(3600));
    assert_eq!(bench.fetch_older(&root(), hour), Ok(true));
    assert_eq!(bench.fetch_older(&root(), hour), Ok(false));
    assert_eq!(bench.fetch_older(&root(), Some(Duration::ZERO)), Ok(true));
    assert_eq!(bench.fetch_older(&root(), None), Ok(true));
    let offline = Path::new("offline");
    assert_eq!(bench.fetch_older(offline, hour).unwrap_err().code, "GIT_TIMEOUT");
    assert_eq!(bench.fetch_older(offline, hour), Ok(false));
    assert_eq!(*bench.repo.fetched.lock().unwrap(), 4);
    // The default settings: on, minutes apart.
    assert_eq!((bench.fetch(&root(), true), bench.fetch(&root(), false)), (Ok(false), Ok(true)));
}

#[test]
fn an_opened_folder_comes_in_stretches() {
    let bench = Workbench::new(Fake::default());
    let page = |offset| {
        let page = bench.folder(Path::new("r"), "out/", offset).unwrap();
        (page.files.first().map(|f| f.path.clone()), page.files.len(), page.total)
    };
    assert_eq!(page(0), (Some("out/0".into()), 200, 450));
    assert_eq!(page(400), (Some("out/400".into()), 50, 450));
    assert_eq!(page(450), (None, 0, 450));
}
