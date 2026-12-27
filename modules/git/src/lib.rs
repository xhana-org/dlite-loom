//! The working folder's local git as a stack of diff layers, and the branch choices the user
//! makes: which folder, which base the stack starts from, and which branch to work on.
//!
//! The stack, top first: working tree (unstaged and untracked), index (staged), then each
//! commit on HEAD that the base does not have, newest to oldest, down to the base.

use loom_contract::{BranchWorktrees, Change, GitError, LineKind, Repository};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
mod timeline;
use timeline::Timelines;

/// Commits shown above the base; the stack says when there are more.
pub const COMMIT_LIMIT: usize = 50;
/// Diff lines read for one file before the rest is cut.
pub const HUNK_LINES: usize = 4000;

/// The user's git choices, saved as `git-view.json`: the folder last opened and, per
/// repository root, the base its stack starts from.
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct View {
    pub repo: Option<PathBuf>,
    #[serde(default)]
    pub bases: BTreeMap<String, String>,
}

impl View {
    fn key(root: &Path) -> String {
        root.to_string_lossy().into_owned()
    }
    pub fn base(&self, root: &Path) -> Option<&str> {
        self.bases.get(&Self::key(root)).map(String::as_str)
    }
    /// Sets or clears the base for one repository.
    pub fn set_base(&mut self, root: &Path, base: Option<String>) {
        match base.filter(|b| !b.is_empty()) {
            Some(base) => { self.bases.insert(Self::key(root), base); }
            None => { self.bases.remove(&Self::key(root)); }
        }
    }
}

/// A failure as a code plus git's own message, for the screen to word.
/// GIT_MISSING · GIT_REFUSED · GIT_FAILED · GIT_NAME · GIT_MESSAGE, or a storage code (READ, WRITE, …).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Problem {
    pub code: &'static str,
    pub detail: Option<String>,
}

impl From<&'static str> for Problem {
    fn from(code: &'static str) -> Self {
        Self { code, detail: None }
    }
}

impl<S: AsRef<str>> From<GitError<S>> for Problem {
    fn from(error: GitError<S>) -> Self {
        match error {
            GitError::Missing => "GIT_MISSING".into(),
            GitError::Failed => "GIT_FAILED".into(),
            GitError::Refused(text) => Self { code: "GIT_REFUSED", detail: Some(text.as_ref().to_owned()) },
        }
    }
}

type Result<T> = std::result::Result<T, Problem>;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LayerKey {
    Unstaged,
    Staged,
    Commit { oid: String },
}

impl LayerKey {
    fn layer(&self) -> loom_contract::Layer<&str> {
        match self {
            Self::Unstaged => loom_contract::Layer::Unstaged,
            Self::Staged => loom_contract::Layer::Staged,
            Self::Commit { oid } => loom_contract::Layer::Commit(oid),
        }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct HeadView {
    pub branch: Option<String>,
    pub oid: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct BranchView {
    pub name: String,
    pub remote: bool,
    pub upstream: Option<String>,
    pub current: bool,
}

/// A linked worktree: its folder and the branch checked out there (None: detached).
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct WorktreeView {
    pub folder: PathBuf,
    pub branch: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct CommitView {
    pub short: String,
    pub subject: String,
    pub author: String,
    pub time: i64,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct FileView {
    pub path: String,
    pub from: Option<String>,
    /// added · modified · deleted · renamed · copied · type · unmerged · untracked
    pub change: &'static str,
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub binary: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct LayerView {
    pub key: LayerKey,
    pub commit: Option<CommitView>,
    /// Present for the working tree and index; a commit's files are read when it is opened.
    pub files: Option<Vec<FileView>>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct CommitPage {
    pub layers: Vec<LayerView>,
    pub more: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Overview {
    pub root: PathBuf,
    pub head: HeadView,
    pub branches: Vec<BranchView>,
    /// The repository's linked worktrees (the main one and the one shown left out).
    pub worktrees: Vec<WorktreeView>,
    /// The base the stack starts from: the user's choice for this repository, else the
    /// current branch's upstream, else none (no commit layers).
    pub base: Option<String>,
    /// Whether `base` is the user's own choice.
    pub base_chosen: bool,
    /// Why the commit layers could not be read from `base`.
    pub base_problem: Option<Problem>,
    /// Top first.
    pub layers: Vec<LayerView>,
    pub more_commits: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct LineView {
    /// context · added · removed · no-newline
    pub kind: &'static str,
    pub text: String,
    pub old: Option<u32>,
    pub new: Option<u32>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct HunkView {
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub section: String,
    pub lines: Vec<LineView>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Patch {
    pub hunks: Vec<HunkView>,
    pub truncated: bool,
}

/// Which file of a layer to read hunks for.
#[derive(Deserialize, Clone, Debug)]
pub struct FileRef {
    pub path: String,
    pub from: Option<String>,
    #[serde(default)]
    pub untracked: bool,
}

fn change_name(change: Change) -> &'static str {
    match change {
        Change::Added => "added",
        Change::Modified => "modified",
        Change::Deleted => "deleted",
        Change::Renamed => "renamed",
        Change::Copied => "copied",
        Change::TypeChanged => "type",
        Change::Unmerged => "unmerged",
        Change::Untracked => "untracked",
    }
}

fn line_name(kind: LineKind) -> &'static str {
    match kind {
        LineKind::Context => "context",
        LineKind::Added => "added",
        LineKind::Removed => "removed",
        LineKind::NoNewline => "no-newline",
    }
}

fn owned<S: AsRef<str>>(s: &S) -> String {
    s.as_ref().to_owned()
}

/// A name the user types for a branch or base is never read as an option.
fn name(value: &str) -> Result<&str> {
    let value = value.trim();
    if value.is_empty() || value.starts_with('-') {
        Err(Problem { code: "GIT_NAME", detail: None })
    } else {
        Ok(value)
    }
}

pub struct Workbench<R> {
    repo: R,
    timelines: Timelines,
}

impl<R: Default> Default for Workbench<R> {
    fn default() -> Self {
        Self { repo: R::default(), timelines: Timelines::default() }
    }
}

impl<R: Repository<Path>> Workbench<R> {
    pub fn new(repo: R) -> Self {
        Self { repo, timelines: Timelines::default() }
    }

    /// The repository root that holds `folder`.
    pub fn root(&self, folder: &Path) -> Result<PathBuf> {
        Ok(self.repo.root(folder)?.as_ref().to_path_buf())
    }

    pub fn overview(&self, folder: &Path, view: &View) -> Result<Overview> {
        let root = self.root(folder)?;
        let head = self.repo.head(&root)?;
        let head = HeadView {
            branch: head.branch.as_ref().map(owned),
            oid: head.oid.as_ref().map(owned),
            upstream: head.upstream.as_ref().map(owned),
            ahead: head.ahead,
            behind: head.behind,
        };
        let branches: Vec<BranchView> = self.repo.branches(&root)?.into_iter().map(|b| BranchView {
            name: owned(&b.name),
            remote: b.remote,
            upstream: b.upstream.as_ref().map(owned),
            current: b.current,
        }).collect();
        let worktrees = self.trees(&root)?.into_iter().skip(1).collect();
        let chosen = view.base(&root).map(str::to_owned);
        let base_chosen = chosen.is_some();
        let base = chosen.or_else(|| head.upstream.clone());

        let mut layers = Vec::new();
        for key in [LayerKey::Unstaged, LayerKey::Staged] {
            let files = self.files(&root, &key)?;
            if !files.is_empty() {
                layers.push(LayerView { key, commit: None, files: Some(files) });
            }
        }
        let (mut base_problem, mut more_commits) = (None, false);
        if head.oid.is_some() {
            let mut commit_layers: Vec<LayerView> = Vec::new();
            if let Some(base) = &base {
                match name(base).and_then(|base| Ok(self.repo.commits(&root, base, COMMIT_LIMIT + 1)?)) {
                    Ok(commits) => {
                        let mut commits: Vec<_> = commits.into_iter().collect();
                        more_commits = commits.len() > COMMIT_LIMIT;
                        commits.truncate(COMMIT_LIMIT);
                        commit_layers.extend(commits.into_iter().map(|c| LayerView {
                            key: LayerKey::Commit { oid: owned(&c.oid) },
                            commit: Some(CommitView { short: owned(&c.short), subject: owned(&c.subject), author: owned(&c.author), time: c.time }),
                            files: None,
                        }));
                    }
                    Err(problem) => base_problem = Some(problem),
                }
            }
            // When no explicit base was chosen and the branch has no commits ahead (e.g. main even with upstream, or solo repo),
            // show recent history from HEAD so past commits remain inspectable.
            if !base_chosen && commit_layers.is_empty() && base_problem.is_none() {
                if let Ok(commits) = self.repo.history(&root, None, None, COMMIT_LIMIT + 1) {
                    let mut commits: Vec<_> = commits.into_iter().collect();
                    more_commits = commits.len() > COMMIT_LIMIT;
                    commits.truncate(COMMIT_LIMIT);
                    commit_layers.extend(commits.into_iter().map(|c| LayerView {
                        key: LayerKey::Commit { oid: owned(&c.oid) },
                        commit: Some(CommitView { short: owned(&c.short), subject: owned(&c.subject), author: owned(&c.author), time: c.time }),
                        files: None,
                    }));
                }
            }
            layers.extend(commit_layers);
        }
        Ok(Overview { root, head, branches, worktrees, base, base_chosen, base_problem, layers, more_commits })
    }

    /// Reads one page of older commits strictly before `before` (or from HEAD when None).
    pub fn history(&self, root: &Path, before: Option<&str>, base: Option<&str>, limit: usize) -> Result<CommitPage> {
        let limit = limit.clamp(1, COMMIT_LIMIT);
        let before = before.filter(|s| !s.trim().is_empty()).map(name).transpose()?;
        let base = base.filter(|s| !s.trim().is_empty()).map(name).transpose()?;
        let mut commits: Vec<_> = self.repo.history(root, before, base, limit + 1)?.into_iter().collect();
        let more = commits.len() > limit;
        commits.truncate(limit);
        let layers = commits.into_iter().map(|c| LayerView {
            key: LayerKey::Commit { oid: owned(&c.oid) },
            commit: Some(CommitView { short: owned(&c.short), subject: owned(&c.subject), author: owned(&c.author), time: c.time }),
            files: None,
        }).collect();
        Ok(CommitPage { layers, more })
    }

    pub fn files(&self, root: &Path, key: &LayerKey) -> Result<Vec<FileView>> {
        Ok(self.repo.files(root, key.layer())?.into_iter().map(|f| FileView {
            path: owned(&f.path),
            from: f.from.as_ref().map(owned),
            change: change_name(f.change),
            added: f.added,
            removed: f.removed,
            binary: f.binary,
        }).collect())
    }

    pub fn patch(&self, root: &Path, key: &LayerKey, file: &FileRef) -> Result<Patch> {
        let untracked = file.untracked && *key == LayerKey::Unstaged;
        let (hunks, truncated) = self.repo.hunks(root, key.layer(), &file.path, file.from.as_deref(), untracked, HUNK_LINES)?;
        Ok(Patch {
            hunks: hunks.into_iter().map(|h| HunkView {
                old_start: h.old_start,
                old_lines: h.old_lines,
                new_start: h.new_start,
                new_lines: h.new_lines,
                section: owned(&h.section),
                lines: h.lines.into_iter().map(|l| LineView { kind: line_name(l.kind), text: owned(&l.text), old: l.old, new: l.new }).collect(),
            }).collect(),
            truncated,
        })
    }

    /// Every worktree of the repository at `root`, the main one first.
    fn trees(&self, root: &Path) -> std::result::Result<Vec<WorktreeView>, GitError<R::Text>> {
        Ok(self.repo.worktrees(root)?.into_iter().map(|t| WorktreeView {
            folder: t.folder.as_ref().to_path_buf(),
            branch: t.branch.as_ref().map(owned),
        }).collect())
    }

    /// Removes one of the repository's linked worktrees (never the main one); git refuses one
    /// with changes.
    pub fn remove_worktree(&self, root: &Path, folder: &Path) -> Result<()> {
        if !self.trees(root)?.iter().skip(1).any(|t| t.folder == folder) {
            return Err(Problem { code: "GIT_WORKTREE", detail: None });
        }
        Ok(self.repo.remove_worktree(root, folder)?)
    }

    /// Switches the working tree to a local branch; git refuses when local changes would be lost.
    pub fn switch(&self, root: &Path, branch: &str) -> Result<()> {
        Ok(self.repo.switch(root, name(branch)?)?)
    }

    /// Detaches HEAD onto a specific commit; git refuses when local changes would be lost.
    pub fn checkout(&self, root: &Path, commit: &str) -> Result<()> {
        Ok(self.repo.checkout(root, name(commit)?)?)
    }

    /// Creates a branch at `start` (a branch or commit) and switches to it.
    pub fn create(&self, root: &Path, branch: &str, start: &str) -> Result<()> {
        Ok(self.repo.create(root, name(branch)?, name(start)?)?)
    }

    /// Stages the listed files' changes; an empty list stages every change.
    pub fn stage(&self, root: &Path, paths: &[String]) -> Result<()> {
        let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
        Ok(self.repo.stage(root, &paths)?)
    }

    /// Unstages the listed files; an empty list unstages everything.
    pub fn unstage(&self, root: &Path, paths: &[String]) -> Result<()> {
        let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
        Ok(self.repo.unstage(root, &paths)?)
    }

    /// Commits what is staged.
    pub fn commit(&self, root: &Path, message: &str) -> Result<()> {
        let message = message.trim();
        if message.is_empty() {
            return Err(Problem { code: "GIT_MESSAGE", detail: None });
        }
        Ok(self.repo.commit(root, message)?)
    }
}

/// A seat's branch gets its own worktree: `<main>.worktrees/<branch>` beside the main worktree
/// (`/` in the branch as `-`), on the branch as it is when a local or remote branch of that name
/// exists (git tracks a remote's), else a new branch from HEAD.
impl<R> BranchWorktrees for Workbench<R>
where
    R: Repository<Path> + Send + Sync,
{
    type Text = String;
    type Folder = PathBuf;

    fn branch_of(&self, folder: &PathBuf) -> Option<String> {
        let root = self.repo.root(folder).ok()?;
        self.repo.head(root.as_ref()).ok()?.branch.map(|b| owned(&b))
    }

    fn worktree_for(&self, folder: &PathBuf, branch: &str) -> std::result::Result<PathBuf, GitError<String>> {
        let text = |error: GitError<R::Text>| match error {
            GitError::Refused(text) => GitError::Refused(owned(&text)),
            GitError::Missing => GitError::Missing,
            GitError::Failed => GitError::Failed,
        };
        let branch = name(branch).map_err(|_| GitError::Refused(format!("'{branch}'")))?;
        let root = self.repo.root(folder).map_err(text)?.as_ref().to_path_buf();
        let trees = self.trees(&root).map_err(text)?;
        if let Some(tree) = trees.iter().find(|t| t.branch.as_deref() == Some(branch)) {
            return Ok(tree.folder.clone());
        }
        let main = trees.first().map_or(&root, |t| &t.folder);
        let folder_name = main.file_name().ok_or(GitError::Failed)?.to_string_lossy();
        let at = main.with_file_name(format!("{folder_name}.worktrees")).join(branch.replace('/', "-"));
        let named = |b: &str, remote: bool| if remote { b.split_once('/').is_some_and(|(_, b)| b == branch) } else { b == branch };
        let exists = self.repo.branches(&root).map_err(text)?.into_iter().any(|b| named(b.name.as_ref(), b.remote));
        self.repo.add_worktree(&root, &at, branch, !exists).map_err(text)?;
        Ok(at)
    }
}

#[cfg(test)]
mod tests;
