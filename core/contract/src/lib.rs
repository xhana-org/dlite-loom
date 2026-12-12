#![no_std]

pub trait FileProbe<P: ?Sized> {
    fn is_file(&self, path: &P) -> bool;
}

pub struct BundleFile<P, B> {
    pub relative: P,
    pub bytes: B,
}

pub trait Shell: Sized {
    type Reader;
    type Writer;
    fn open(cols: u16, rows: u16) -> Option<(Self, Self::Reader, Self::Writer)>;
    fn resize(&self, cols: u16, rows: u16) -> bool;
}

/// A coding agent whose subscription quota can be read.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Agent {
    Claude,
    Codex,
    Antigravity,
}

/// One quota window: how much of it is used and when it resets (Unix seconds).
/// `label` names the window's span (`five_hour`, `seven_day`, or the agent's own word) and
/// `scope` the models it covers, when it covers only some.
pub struct QuotaWindow<L> {
    pub label: L,
    pub scope: Option<L>,
    pub used_pct: f32,
    pub resets_at: Option<i64>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum QuotaError {
    /// No local sign-in for the agent.
    SignedOut,
    /// The local token is past its expiry; the agent itself refreshes it.
    Expired,
    /// The service refused the token or the request.
    Rejected,
    /// The call failed or the answer had no quota.
    Failed,
}

pub trait QuotaSource {
    type Label: AsRef<str>;
    type Windows: IntoIterator<Item = QuotaWindow<Self::Label>>;
    fn fetch(&self, agent: Agent) -> Result<Self::Windows, QuotaError>;
}

/// One diff layer of a repository: a commit against its first parent, the index against
/// HEAD, or the working tree (tracked changes and untracked files) against the index.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Layer<S> {
    Commit(S),
    Staged,
    Unstaged,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Change {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
    Unmerged,
    Untracked,
}

/// A changed file in a layer. `from` is the old path of a rename or copy. Line counts are
/// absent for binary files and for untracked files, whose content is read only on request.
pub struct FileChange<S> {
    pub path: S,
    pub from: Option<S>,
    pub change: Change,
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub binary: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum LineKind {
    Context,
    Added,
    Removed,
    /// The line above has no trailing newline.
    NoNewline,
}

pub struct DiffLine<S> {
    pub kind: LineKind,
    pub text: S,
    pub old: Option<u32>,
    pub new: Option<u32>,
}

pub struct Hunk<S, L> {
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    /// The function or section name the diff tool shows after the range, if any.
    pub section: S,
    pub lines: L,
}

/// Where HEAD points. `branch` is None when detached, `oid` None before the first commit.
pub struct Head<S> {
    pub branch: Option<S>,
    pub oid: Option<S>,
    pub upstream: Option<S>,
    pub ahead: u32,
    pub behind: u32,
}

pub struct Branch<S> {
    /// Short name: `main`, or `origin/main` for a remote-tracking branch.
    pub name: S,
    pub remote: bool,
    pub upstream: Option<S>,
    pub current: bool,
}

pub struct Commit<S> {
    pub oid: S,
    pub short: S,
    pub subject: S,
    pub author: S,
    /// Author time, Unix seconds.
    pub time: i64,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum GitError<S> {
    /// No git executable to run.
    Missing,
    /// Git refused the request; the text is git's own message.
    Refused(S),
    /// Git could not be run or its answer could not be read.
    Failed,
}

/// A local repository that can be read and whose branches can be switched or created.
/// `P` is the folder type; every call after `root` takes the root it returned.
pub trait Repository<P: ?Sized> {
    type Text: AsRef<str>;
    type Root: AsRef<P>;
    type Branches: IntoIterator<Item = Branch<Self::Text>>;
    type Commits: IntoIterator<Item = Commit<Self::Text>>;
    type Files: IntoIterator<Item = FileChange<Self::Text>>;
    type Lines: IntoIterator<Item = DiffLine<Self::Text>>;
    type Hunks: IntoIterator<Item = Hunk<Self::Text, Self::Lines>>;
    fn root(&self, folder: &P) -> Result<Self::Root, GitError<Self::Text>>;
    fn head(&self, root: &P) -> Result<Head<Self::Text>, GitError<Self::Text>>;
    fn branches(&self, root: &P) -> Result<Self::Branches, GitError<Self::Text>>;
    /// Commits reachable from HEAD and not from `base`, newest first, at most `limit`.
    fn commits(&self, root: &P, base: &str, limit: usize) -> Result<Self::Commits, GitError<Self::Text>>;
    fn files(&self, root: &P, layer: Layer<&str>) -> Result<Self::Files, GitError<Self::Text>>;
    /// Hunks of one file in a layer, at most `max_lines` diff lines; `untracked` reads a file
    /// git does not track as all added.
    fn hunks(&self, root: &P, layer: Layer<&str>, path: &str, from: Option<&str>, untracked: bool, max_lines: usize)
        -> Result<(Self::Hunks, bool), GitError<Self::Text>>;
    fn switch(&self, root: &P, branch: &str) -> Result<(), GitError<Self::Text>>;
    /// Creates `name` at `start` and switches to it.
    fn create(&self, root: &P, name: &str, start: &str) -> Result<(), GitError<Self::Text>>;
}
