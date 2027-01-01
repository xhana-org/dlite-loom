//! Local repositories through the git executable, read only from its machine formats:
//! `status --porcelain=v2 -z`, `--raw --numstat -z`, NUL-separated `--format` fields and the
//! unified diff grammar. The same git and config the user and the agents run, so hooks,
//! worktrees, filters and `safe.directory` behave as they do in the terminal.

use loom_contract::{Branch, Change, Commit, DiffLine, FileChange, GitError, Head, Hunk, Layer, LineKind, Repository, Worktree};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex, mpsc};
use std::time::{Duration, Instant};
mod untracked;
mod worktree;

/// Listing output larger than this is refused rather than read.
const MAX_LISTING: u64 = 32 * 1024 * 1024;
/// A file's diff is read up to this many bytes and marked truncated past it.
const MAX_PATCH: u64 = 8 * 1024 * 1024;

/// A fetch still going after this is ended.
const FETCH_LIMIT: Duration = Duration::from_secs(60);
/// So is a look at the working tree or index: it is taken again and again.
const READ_LIMIT: Duration = Duration::from_secs(10);

type Error = GitError<String>;
type Result<T> = std::result::Result<T, Error>;

#[derive(Default, Clone)]
pub struct GitCli {
    counts: Arc<Mutex<untracked::Counts>>,
}

fn git(root: &Path) -> Command {
    let mut cmd = plain(root);
    cmd.arg("--literal-pathspecs");
    cmd
}

/// Git without `--literal-pathspecs`, for a command that refuses it.
fn plain(root: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(root)
        .args(["--no-pager", "-c", "color.ui=never", "-c", "core.quotepath=off"])
        // Reads never take the index lock, so an agent's git in the terminal is not blocked.
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Runs git and returns its stdout, up to `cap` bytes; the flag says whether it was cut.
/// Exit codes outside `ok` are refusals carrying git's own message.
fn run(cmd: Command, ok: &[i32], cap: u64) -> Result<(Vec<u8>, bool)> {
    run_for(cmd, ok, cap, Duration::MAX)
}

/// As [`run`], ending git when its output is not complete by `limit`.
fn run_for(mut cmd: Command, ok: &[i32], cap: u64, limit: Duration) -> Result<(Vec<u8>, bool)> {
    let mut child = cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| {
        if e.kind() == ErrorKind::NotFound { GitError::Missing } else { GitError::Failed }
    })?;
    let stdout = child.stdout.take().ok_or(GitError::Failed)?;
    let (done, read) = mpsc::channel();
    std::thread::spawn(move || {
        let mut out = Vec::new();
        let _ = done.send(stdout.take(cap + 1).read_to_end(&mut out).map(|_| out));
    });
    let Ok(out) = read.recv_timeout(limit) else {
        let _ = child.kill();
        let _ = child.wait();
        return Err(GitError::TimedOut);
    };
    let mut out = out.map_err(|_| GitError::Failed)?;
    if out.len() as u64 > cap {
        out.truncate(cap as usize);
        let _ = child.kill();
        let _ = child.wait();
        return Ok((out, true));
    }
    let mut err = Vec::new();
    if let Some(stderr) = child.stderr.take() {
        let _ = stderr.take(64 * 1024).read_to_end(&mut err);
    }
    let status = child.wait().map_err(|_| GitError::Failed)?;
    match status.code() {
        Some(code) if ok.contains(&code) => Ok((out, false)),
        _ => {
            let text = String::from_utf8_lossy(&err).trim().to_owned();
            Err(if text.is_empty() { GitError::Failed } else { GitError::Refused(text) })
        }
    }
}

fn listing(cmd: Command) -> Result<Vec<u8>> {
    listing_for(cmd, Duration::MAX)
}

fn reading(cmd: Command) -> Result<Vec<u8>> {
    listing_for(cmd, READ_LIMIT)
}

fn listing_for(cmd: Command, limit: Duration) -> Result<Vec<u8>> {
    match run_for(cmd, &[0], MAX_LISTING, limit)? {
        (_, true) => Err(GitError::Failed),
        (out, false) => Ok(out),
    }
}

/// Runs git for its effect and ends it at `limit`. A process git started may outlive it and keep
/// stderr open, so the message is read aside and never waited on for long.
fn bounded(mut cmd: Command, limit: Duration) -> Result<()> {
    let mut child = cmd.stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| {
        if e.kind() == ErrorKind::NotFound { GitError::Missing } else { GitError::Failed }
    })?;
    let (said, message) = mpsc::channel();
    if let Some(stderr) = child.stderr.take() {
        std::thread::spawn(move || {
            let mut err = Vec::new();
            let _ = stderr.take(64 * 1024).read_to_end(&mut err);
            let _ = said.send(err);
        });
    }
    let end = Instant::now() + limit;
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|_| GitError::Failed)? { break status; }
        if Instant::now() >= end {
            let _ = child.kill();
            let _ = child.wait();
            return Err(GitError::TimedOut);
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    if status.success() { return Ok(()); }
    let err = message.recv_timeout(Duration::from_secs(1)).unwrap_or_default();
    let text = text(&err).trim().to_owned();
    Err(if text.is_empty() { GitError::Failed } else { GitError::Refused(text) })
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

/// NUL-separated fields, without the empty field after a final NUL.
fn fields(bytes: &[u8]) -> Vec<&[u8]> {
    let bytes = bytes.strip_suffix(b"\0").unwrap_or(bytes);
    if bytes.is_empty() { Vec::new() } else { bytes.split(|&b| b == 0).collect() }
}

/// A name the user gave must not read as an option to git.
fn guard(name: &str) -> Result<&str> {
    if name.is_empty() || name.starts_with('-') {
        Err(GitError::Refused(format!("'{name}'")))
    } else {
        Ok(name)
    }
}

impl GitCli {
    /// The diff command for a layer with `options`, the commit (if any) last.
    fn layer_args(cmd: &mut Command, layer: Layer<&str>, options: &[&str]) -> Result<()> {
        match layer {
            Layer::Commit(oid) => {
                cmd.args(["diff-tree", "-r", "--root", "--no-commit-id", "--diff-merges=first-parent", "-M"]);
                cmd.args(options).args(["--end-of-options", guard(oid)?]);
            }
            Layer::Staged => { cmd.args(["diff", "--cached", "-M"]).args(options); }
            Layer::Unstaged => { cmd.arg("diff").args(options); }
        }
        Ok(())
    }
}

impl Repository<Path> for GitCli {
    type Text = String;
    type Root = PathBuf;
    type Branches = Vec<Branch<String>>;
    type Parents = Vec<String>;
    type Commits = Vec<Commit<String, Self::Parents>>;
    type Files = Vec<FileChange<String>>;
    type Lines = Vec<DiffLine<String>>;
    type Hunks = Vec<Hunk<String, Vec<DiffLine<String>>>>;
    type Worktrees = Vec<Worktree<String, PathBuf>>;

    fn root(&self, folder: &Path) -> Result<PathBuf> {
        if !folder.is_dir() {
            return Err(GitError::Failed);
        }
        let mut cmd = git(folder);
        cmd.args(["rev-parse", "--show-toplevel"]);
        let out = listing(cmd)?;
        let line = out.strip_suffix(b"\n").unwrap_or(&out);
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if line.is_empty() {
            return Err(GitError::Failed);
        }
        Ok(PathBuf::from(text(line)))
    }

    fn head(&self, root: &Path) -> Result<Head<String>> {
        let mut cmd = git(root);
        cmd.args(["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=no", "--ignore-submodules=all"]);
        Ok(parse_head(&reading(cmd)?))
    }

    fn branches(&self, root: &Path) -> Result<Vec<Branch<String>>> {
        let mut cmd = git(root);
        cmd.args([
            "for-each-ref",
            "--format=%(refname)%00%(refname:short)%00%(upstream:short)%00%(HEAD)%00%(symref)%00%(objectname)",
            "refs/heads", "refs/remotes",
        ]);
        Ok(parse_branches(&listing(cmd)?))
    }

    fn resolve_commit(&self, root: &Path, revision: &str) -> Result<String> {
        let mut cmd = git(root);
        cmd.args(["rev-parse", "--verify", "--end-of-options"]).arg(format!("{}^{{commit}}", guard(revision)?));
        Ok(text(&listing(cmd)?).trim().to_owned())
    }

    fn history(&self, root: &Path, head: &str, base: Option<&str>, offset: usize, limit: usize) -> Result<Self::Commits> {
        let mut cmd = git(root);
        cmd.args(["log", "--topo-order", "-z", "--format=%H%x00%h%x00%at%x00%an%x00%s%x00%P"])
            .arg(format!("--skip={offset}"))
            .arg(format!("--max-count={limit}"))
            .args(["--end-of-options", guard(head)?]);
        if let Some(base) = base {
            cmd.arg(format!("^{}", guard(base)?));
        }
        cmd.arg("--");
        Ok(parse_commits(&listing(cmd)?))
    }

    fn files(&self, root: &Path, layer: Layer<&str>) -> Result<Vec<FileChange<String>>> {
        let mut cmd = git(root);
        Self::layer_args(&mut cmd, layer, &["--no-ext-diff", "-z", "--raw", "--numstat"])?;
        let mut files = parse_changes(&reading(cmd)?);
        if layer == Layer::Unstaged {
            files.extend(self.untracked(root)?);
        }
        Ok(files)
    }

    fn folder(&self, root: &Path, folder: &str) -> Result<Self::Files> {
        untracked::folder(root, folder)
    }

    fn hunks(&self, root: &Path, layer: Layer<&str>, path: &str, from: Option<&str>, untracked: bool, max_lines: usize)
        -> Result<(Self::Hunks, bool)> {
        let mut cmd = git(root);
        let ok: &[i32] = if untracked {
            // `/dev/null` is read by git itself as the empty side, on every platform.
            cmd.args(["diff", "--no-index", "--no-ext-diff", "-U3", "--", "/dev/null", path]);
            &[0, 1]
        } else {
            Self::layer_args(&mut cmd, layer, &["--no-ext-diff", "-p", "-U3"])?;
            cmd.args(["--", path]);
            if let Some(from) = from { cmd.arg(from); }
            &[0]
        };
        let (out, cut) = run(cmd, ok, MAX_PATCH)?;
        let (hunks, more) = parse_hunks(&out, max_lines);
        Ok((hunks, cut || more))
    }

    fn switch(&self, root: &Path, branch: &str) -> Result<()> {
        let mut cmd = git(root);
        cmd.args(["switch", guard(branch)?]);
        listing(cmd).map(drop)
    }

    fn checkout(&self, root: &Path, commit: &str) -> Result<()> {
        let mut cmd = git(root);
        cmd.args(["switch", "--detach", guard(commit)?]);
        listing(cmd).map(drop)
    }

    fn create(&self, root: &Path, name: &str, start: &str) -> Result<()> {
        let mut check = git(root);
        check.args(["check-ref-format", "--branch", guard(name)?]);
        listing(check)?;
        let mut cmd = git(root);
        cmd.args(["switch", "-c", name, guard(start)?]);
        listing(cmd).map(drop)
    }

    fn stage(&self, root: &Path, paths: &[&str]) -> Result<()> {
        let mut cmd = git(root);
        cmd.args(["add", "-A", "--"]).args(paths);
        listing(cmd).map(drop)
    }

    fn unstage(&self, root: &Path, paths: &[&str]) -> Result<()> {
        // `reset` also empties the index on a branch with no commit yet, where `restore --staged` fails.
        let mut cmd = git(root);
        cmd.args(["reset", "-q", "--"]).args(paths);
        listing(cmd).map(drop)
    }

    fn discard(&self, root: &Path, paths: &[&str]) -> Result<()> {
        if paths.is_empty() {
            // Only restore tracked files if the index is non-empty; otherwise `checkout -- .` refuses.
            let mut ls = git(root);
            ls.args(["ls-files", "-z"]);
            if !listing(ls)?.is_empty() {
                let mut cmd = git(root);
                cmd.args(["checkout", "--", "."]);
                listing(cmd)?;
            }
            let mut clean = git(root);
            clean.args(["clean", "-fd"]);
            listing(clean).map(drop)
        } else {
            // Restore tracked files from the index and remove untracked files/directories.
            let mut ls = git(root);
            ls.args(["ls-files", "-z", "--"]).args(paths);
            let out = listing(ls)?;
            let tracked: Vec<&str> = out
                .split(|&b| b == 0)
                .filter(|s| !s.is_empty())
                .filter_map(|s| std::str::from_utf8(s).ok())
                .collect();
            if !tracked.is_empty() {
                let mut cmd = git(root);
                cmd.args(["checkout", "--"]).args(&tracked);
                listing(cmd)?;
            }
            let mut clean = git(root);
            clean.args(["clean", "-fd", "--"]).args(paths);
            listing(clean).map(drop)
        }
    }

    fn ignore(&self, root: &Path, path: &str) -> Result<()> {
        untracked::ignore(root, path)
    }

    fn commit(&self, root: &Path, message: &str) -> Result<()> {
        // The message goes in as the value of -m, so it is never read as an option.
        let mut cmd = git(root);
        cmd.args(["commit", "-q", "-m", message]);
        listing(cmd).map(drop)
    }

    fn fetch(&self, root: &Path) -> Result<()> {
        let mut remotes = git(root);
        remotes.arg("remote");
        if listing(remotes)?.is_empty() { return Ok(()); }
        let mut cmd = git(root);
        // No sign-in window: a fetch also runs unasked. A stalled transfer ends by itself.
        cmd.env("GCM_INTERACTIVE", "never").env("SSH_ASKPASS_REQUIRE", "never")
            .args(["-c", "http.lowSpeedLimit=1", "-c", "http.lowSpeedTime=30"])
            // FETCH_HEAD stays what the user's or an agent's own fetch wrote.
            .args(["fetch", "--quiet", "--no-write-fetch-head", "--no-auto-gc", "--no-recurse-submodules"]);
        bounded(cmd, FETCH_LIMIT)
    }

    fn worktrees(&self, root: &Path) -> Result<Vec<Worktree<String, PathBuf>>> {
        let mut cmd = git(root);
        cmd.args(["worktree", "list", "--porcelain", "-z"]);
        Ok(parse_worktrees(&listing(cmd)?))
    }

    fn add_worktree(&self, root: &Path, folder: &Path, branch: &str, create: bool) -> Result<()> {
        let mut check = git(root);
        check.args(["check-ref-format", "--branch", guard(branch)?]);
        listing(check)?;
        // The folder goes in after `--`, so it is never read as an option.
        let mut cmd = git(root);
        cmd.args(["worktree", "add", "-q"]);
        if create {
            cmd.args(["-b", branch, "--"]).arg(folder);
        } else {
            cmd.arg("--").arg(folder).arg(branch);
        }
        listing(cmd).map(drop)
    }

    fn remove_worktree(&self, root: &Path, folder: &Path) -> Result<()> {
        let mut cmd = git(root);
        cmd.args(["worktree", "remove", "--"]).arg(folder);
        listing(cmd).map(drop)
    }
}

/// Records of `worktree list --porcelain -z`: a `worktree <path>` field opens each one, and
/// `branch refs/heads/<name>` names its branch (absent when detached or bare).
fn parse_worktrees(bytes: &[u8]) -> Vec<Worktree<String, PathBuf>> {
    let mut trees: Vec<Worktree<String, PathBuf>> = Vec::new();
    for field in fields(bytes) {
        let field = text(field);
        if let Some(path) = field.strip_prefix("worktree ") {
            trees.push(Worktree { folder: PathBuf::from(path), branch: None });
        } else if let (Some(tree), Some(branch)) = (trees.last_mut(), field.strip_prefix("branch refs/heads/")) {
            tree.branch = Some(branch.to_owned());
        }
    }
    trees
}

/// `# branch.*` headers of `status --porcelain=v2 --branch -z`.
fn parse_head(bytes: &[u8]) -> Head<String> {
    let mut head = Head { branch: None, oid: None, upstream: None, ahead: 0, behind: 0 };
    for field in fields(bytes) {
        let Some(header) = field.strip_prefix(b"# ") else { continue };
        let line = text(header);
        let (key, value) = line.split_once(' ').unwrap_or((&line, ""));
        match key {
            "branch.oid" if value != "(initial)" => head.oid = Some(value.to_owned()),
            "branch.head" if value != "(detached)" => head.branch = Some(value.to_owned()),
            "branch.upstream" => head.upstream = Some(value.to_owned()),
            "branch.ab" => {
                for count in value.split(' ') {
                    if let Some(n) = count.strip_prefix('+') { head.ahead = n.parse().unwrap_or(0) }
                    if let Some(n) = count.strip_prefix('-') { head.behind = n.parse().unwrap_or(0) }
                }
            }
            _ => {}
        }
    }
    head
}

/// One ref per line (ref names cannot hold a newline), six NUL-separated fields each.
fn parse_branches(bytes: &[u8]) -> Vec<Branch<String>> {
    bytes.split(|&b| b == b'\n').filter_map(|line| {
        let f: Vec<&[u8]> = line.split(|&b| b == 0).collect();
        let [full, short, upstream, head, symref, oid] = f.as_slice() else { return None };
        if !symref.is_empty() {
            return None;
        }
        Some(Branch {
            name: text(short),
            oid: text(oid),
            remote: full.starts_with(b"refs/remotes/"),
            upstream: (!upstream.is_empty()).then(|| text(upstream)),
            current: *head == b"*",
        })
    }).collect()
}

fn parse_commits(bytes: &[u8]) -> Vec<Commit<String, Vec<String>>> {
    fields(bytes).chunks_exact(6).map(|c| Commit {
        parents: text(c[5]).split_ascii_whitespace().map(str::to_owned).collect(),
        oid: text(c[0]),
        short: text(c[1]),
        time: text(c[2]).parse().unwrap_or(0),
        author: text(c[3]),
        subject: text(c[4]),
    }).collect()
}

fn change(letter: u8) -> Change {
    match letter {
        b'A' => Change::Added,
        b'D' => Change::Deleted,
        b'R' => Change::Renamed,
        b'C' => Change::Copied,
        b'T' => Change::TypeChanged,
        b'U' => Change::Unmerged,
        _ => Change::Modified,
    }
}

/// `--raw --numstat -z`: every raw record (`:modes oids STATUS`, then one path, or two for a
/// rename or copy), then every numstat record in the same order (`added\tremoved\tpath`, or
/// `added\tremoved\t` and the two paths). Binary files count as `-`.
fn parse_changes(bytes: &[u8]) -> Vec<FileChange<String>> {
    let f = fields(bytes);
    let mut files = Vec::new();
    let mut i = 0;
    while i < f.len() && f[i].first() == Some(&b':') {
        let status = f[i].rsplit(|&b| b == b' ').next().unwrap_or_default();
        let letter = status.first().copied().unwrap_or(b'M');
        let pair = matches!(letter, b'R' | b'C');
        let (from, path) = if pair {
            (f.get(i + 1).map(|p| text(p)), f.get(i + 2))
        } else {
            (None, f.get(i + 1))
        };
        let Some(path) = path else { break };
        files.push(FileChange { path: text(path), from, change: change(letter), added: None, removed: None, binary: false, inside: None });
        i += if pair { 3 } else { 2 };
    }
    for file in &mut files {
        let Some(record) = f.get(i) else { break };
        let mut parts = record.splitn(3, |&b| b == b'\t');
        let (added, removed, rest) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
        i += if rest.is_empty() { 3 } else { 1 };
        if added == b"-" {
            file.binary = true;
        } else if file.change != Change::Unmerged {
            file.added = text(added).parse().ok();
            file.removed = text(removed).parse().ok();
        }
    }
    // A conflicted path comes twice, `U` then its worktree record; keep one, marked unmerged.
    files.dedup_by(|next, prev| {
        let same = prev.change == Change::Unmerged && next.path == prev.path;
        if same { prev.binary = next.binary; }
        same
    });
    files
}

/// `@@ -a[,b] +c[,d] @@ section`; a missing count is 1.
fn parse_range(header: &str) -> Option<(u32, u32, u32, u32, String)> {
    let rest = header.strip_prefix("@@ ")?;
    let (ranges, section) = rest.split_once(" @@")?;
    let mut parts = ranges.split(' ');
    let span = |part: &str| -> Option<(u32, u32)> {
        let (start, count) = part.split_once(',').unwrap_or((part, "1"));
        Some((start.parse().ok()?, count.parse().ok()?))
    };
    let (old_start, old_lines) = span(parts.next()?.strip_prefix('-')?)?;
    let (new_start, new_lines) = span(parts.next()?.strip_prefix('+')?)?;
    Some((old_start, old_lines, new_start, new_lines, section.trim_start().to_owned()))
}

/// Unified diff hunks: header lines up to each `@@`, then exactly the lines its range
/// counts, each marked by its first byte (space, `+`, `-`), and `\` after a line without a
/// newline. Lines past a hunk's counts are the next file's headers. Stops after `max_lines`
/// lines; the flag says it stopped.
fn parse_hunks(bytes: &[u8], max_lines: usize) -> (Vec<Hunk<String, Vec<DiffLine<String>>>>, bool) {
    let mut hunks: Vec<Hunk<String, Vec<DiffLine<String>>>> = Vec::new();
    let (mut old, mut new, mut left_old, mut left_new, mut count) = (0, 0, 0, 0, 0);
    for raw in bytes.split(|&b| b == b'\n') {
        let raw = raw.strip_suffix(b"\r").unwrap_or(raw);
        let Some(hunk) = hunks.last_mut().filter(|_| left_old + left_new > 0 || raw.first() == Some(&b'\\')) else {
            if raw.starts_with(b"@@ ") {
                if let Some((old_start, old_lines, new_start, new_lines, section)) = parse_range(&text(raw)) {
                    (old, new, left_old, left_new) = (old_start, new_start, old_lines, new_lines);
                    hunks.push(Hunk { old_start, old_lines, new_start, new_lines, section, lines: Vec::new() });
                }
            }
            continue;
        };
        let Some((&mark, body)) = raw.split_first() else { continue };
        let (kind, old_no, new_no) = match mark {
            b' ' if left_old > 0 && left_new > 0 => {
                (left_old, left_new) = (left_old - 1, left_new - 1);
                (old, new) = (old + 1, new + 1);
                (LineKind::Context, Some(old - 1), Some(new - 1))
            }
            b'+' if left_new > 0 => { left_new -= 1; new += 1; (LineKind::Added, None, Some(new - 1)) }
            b'-' if left_old > 0 => { left_old -= 1; old += 1; (LineKind::Removed, Some(old - 1), None) }
            b'\\' => (LineKind::NoNewline, None, None),
            _ => { (left_old, left_new) = (0, 0); continue }
        };
        if count == max_lines {
            return (hunks, true);
        }
        count += 1;
        let text = if kind == LineKind::NoNewline { String::new() } else { text(body) };
        hunk.lines.push(DiffLine { kind, text, old: old_no, new: new_no });
    }
    (hunks, false)
}

#[cfg(test)]
mod tests;
