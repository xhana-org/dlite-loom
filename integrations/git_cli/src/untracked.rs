use super::{GitCli, Result, fields, git, reading, text};
use loom_contract::{Change, FileChange, GitError};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::PoisonError,
    time::{Duration, Instant, SystemTime},
};

/// An untracked folder holding more files than this is given as one, its files unread.
const FOLD: u32 = 200;
/// Time one listing may spend on line counts; the rest come with the next one.
const COUNTING: Duration = Duration::from_millis(200);
/// Cap on reading an untracked file to compute its line count for the Changes list.
const MAX_STATS_BYTES: u64 = 1024 * 1024;
const BINARY_PROBE_BYTES: usize = 8000;

/// Lines and whether it is binary, as of a size and time of change.
type Counted = ((u64, Option<SystemTime>), (Option<u32>, bool));
/// Per repository root, the untracked files of its last listing.
pub(super) type Counts = HashMap<PathBuf, HashMap<String, Counted>>;

impl GitCli {
    pub(super) fn untracked(&self, root: &Path) -> Result<Vec<FileChange<String>>> {
        let others = |directory: bool| -> Result<Vec<String>> {
            let mut cmd = git(root);
            cmd.args(["ls-files", "--others", "--exclude-standard", "-z"]);
            if directory { cmd.arg("--directory"); }
            Ok(fields(&reading(cmd)?).into_iter().map(text).collect())
        };
        let paths = others(false)?;
        let folders = if paths.len() > FOLD as usize { fold(&paths, &others(true)?) } else { Vec::new() };
        let mut old = self.counts.lock().unwrap_or_else(PoisonError::into_inner).remove(root).unwrap_or_default();
        let mut new = HashMap::new();
        let start = Instant::now();
        let mut files = Vec::new();
        for path in paths {
            if folders.iter().any(|(folder, _)| path.starts_with(folder.as_str())) { continue; }
            let full = root.join(&path);
            let mut counted = (None, false);
            if let Ok(meta) = fs::metadata(&full) && meta.is_file() && meta.len() <= MAX_STATS_BYTES {
                let stamp = (meta.len(), meta.modified().ok());
                let found = old.remove(&path).filter(|(at, _)| *at == stamp).map(|(_, counted)| counted)
                    .or_else(|| (start.elapsed() < COUNTING).then(|| count(&full)));
                if let Some(found) = found {
                    counted = found;
                    new.insert(path.clone(), (stamp, found));
                }
            }
            files.push(row(path, counted.0, counted.1, None));
        }
        self.counts.lock().unwrap_or_else(PoisonError::into_inner).insert(root.to_path_buf(), new);
        files.extend(folders.into_iter().map(|(folder, inside)| row(folder, None, false, Some(inside))));
        Ok(files)
    }
}

fn row(path: String, added: Option<u32>, binary: bool, inside: Option<u32>) -> FileChange<String> {
    FileChange { path, from: None, change: Change::Untracked, added, removed: added.map(|_| 0), binary, inside }
}

/// One level of an untracked folder, folders first.
pub(super) fn folder(root: &Path, folder: &str) -> Result<Vec<FileChange<String>>> {
    let mut cmd = git(root);
    cmd.args(["ls-files", "--others", "--exclude-standard", "-z", "--", folder]);
    let (mut folders, mut files) = (BTreeMap::new(), Vec::new());
    for path in fields(&reading(cmd)?).into_iter().map(text) {
        let Some(rest) = path.strip_prefix(folder) else { continue };
        match rest.find('/') {
            Some(i) => *folders.entry(path[..=folder.len() + i].to_owned()).or_insert(0) += 1,
            None => files.push(row(path, None, false, None)),
        }
    }
    Ok(folders.into_iter().map(|(path, inside)| row(path, None, false, Some(inside))).chain(files).collect())
}

/// The folders to give as one, each with its number of files. `whole` names the folders with nothing
/// tracked in them. Where nearly all is in one folder below, as in a new project with its installed
/// packages, that one is taken and the files beside it stay listed; a hidden folder is not looked into.
fn fold(paths: &[String], whole: &[String]) -> Vec<(String, u32)> {
    let mut sizes: HashMap<&str, u32> = HashMap::new();
    for path in paths {
        for (i, _) in path.match_indices('/') { *sizes.entry(&path[..=i]).or_default() += 1; }
    }
    let name_at = |folder: &str| folder[..folder.len() - 1].rfind('/').map_or(0, |i| i + 1);
    let mut below: HashMap<&str, Vec<&str>> = HashMap::new();
    for &folder in sizes.keys() { below.entry(&folder[..name_at(folder)]).or_default().push(folder); }
    let mut left: Vec<&str> = whole.iter().map(String::as_str).filter(|p| p.ends_with('/')).collect();
    let mut found = Vec::new();
    while let Some(folder) = left.pop() {
        let size = sizes.get(folder).copied().unwrap_or(0);
        if size <= FOLD { continue; }
        let inner = below.get(folder).map_or(&[][..], Vec::as_slice);
        let most = |f: &&&str| u64::from(sizes[**f]) * 10 >= u64::from(size) * 9 && !f[name_at(f)..].starts_with('.');
        if inner.iter().any(|f| most(&f)) { left.extend(inner); } else { found.push((folder.to_owned(), size)); }
    }
    found.sort();
    found
}

fn count(path: &Path) -> (Option<u32>, bool) {
    let Ok(bytes) = fs::read(path) else { return (None, false) };
    if bytes[..bytes.len().min(BINARY_PROBE_BYTES)].contains(&0) { return (None, true); }
    let lines = bytes.iter().filter(|&&b| b == b'\n').count()
        + usize::from(!bytes.is_empty() && !bytes.ends_with(b"\n"));
    (Some(lines.min(u32::MAX as usize) as u32), false)
}

/// Adds a rule for exactly `path` to the root's `.gitignore`.
pub(super) fn ignore(root: &Path, path: &str) -> Result<()> {
    if path.contains(['\n', '\r']) || !super::worktree::relative(Path::new(path)) { return Err(GitError::Failed); }
    let file = root.join(".gitignore");
    let old = match fs::read(&file) {
        Ok(old) => old,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(_) => return Err(GitError::Failed),
    };
    let end = if old.windows(2).any(|w| w == b"\r\n") { "\r\n" } else { "\n" };
    let mut rule = String::new();
    if !old.is_empty() && !old.ends_with(b"\n") { rule += end; }
    rule.push('/');
    for c in path.chars() {
        if matches!(c, '\\' | '*' | '?' | '[' | ' ') { rule.push('\\'); }
        rule.push(c);
    }
    rule += end;
    fs::OpenOptions::new().create(true).append(true).open(file)
        .and_then(|mut f| f.write_all(rule.as_bytes()))
        .map_err(|_| GitError::Failed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use loom_contract::{Layer, Repository};

    #[test]
    fn a_large_folder_is_folded_where_its_files_are() {
        let many = |folder: &str, n: u32| (0..n).map(|i| format!("{folder}{}/{i}.js", i % 7)).collect::<Vec<_>>();
        let mut paths = many("app/node_modules/p", 1000);
        paths.extend(many("app/src/s", 20));
        paths.extend(many("libs/.store/p", 1000));
        paths.push("libs/link".into());
        paths.extend(many("small/p", 200));
        let whole = ["app/", "libs/", "small/"].map(str::to_owned);
        assert_eq!(fold(&paths, &whole), [("app/node_modules/".to_owned(), 1000), ("libs/".to_owned(), 1001)]);
        // Something in it is tracked: its files stay listed.
        assert!(fold(&paths, &["small/".to_owned()]).is_empty());
    }

    #[test]
    fn untracked_files_are_counted_once_and_a_folder_can_be_ignored() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        assert!(super::super::git(dir).args(["init", "-q"]).status().unwrap().success());
        fs::write(dir.join(".gitignore"), "*.log").unwrap();
        fs::write(dir.join("a.txt"), "1\n2\n").unwrap();
        fs::create_dir(dir.join("lib [x]")).unwrap();
        for n in 0..=FOLD { fs::write(dir.join(format!("lib [x]/{n}")), "x").unwrap(); }
        let cli = GitCli::default();
        let read = || {
            let files = cli.files(dir, Layer::Unstaged).unwrap();
            files.into_iter().map(|f| (f.path, f.added, f.inside)).collect::<Vec<_>>()
        };
        let rule = (".gitignore".to_owned(), Some(1), None);
        assert_eq!(read(), [rule, ("a.txt".into(), Some(2), None), ("lib [x]/".into(), None, Some(FOLD + 1))]);
        assert_eq!(cli.counts.lock().unwrap()[dir].len(), 2);
        // An unchanged file keeps its count, a changed one is read again.
        cli.counts.lock().unwrap().get_mut(dir).unwrap().get_mut("a.txt").unwrap().1.0 = Some(7);
        assert_eq!(read()[1].1, Some(7));
        fs::write(dir.join("a.txt"), "1\n2\n3\n").unwrap();
        assert_eq!(read()[1].1, Some(3));

        fs::create_dir(dir.join("lib [x]/sub")).unwrap();
        for n in 0..3 { fs::write(dir.join(format!("lib [x]/sub/{n}")), "x").unwrap(); }
        let level = cli.folder(dir, "lib [x]/").unwrap();
        assert_eq!((level.len(), level[0].path.as_str(), level[0].inside), (FOLD as usize + 2, "lib [x]/sub/", Some(3)));
        assert_eq!((level[1].path.as_str(), level[1].inside), ("lib [x]/0", None));

        cli.ignore(dir, "lib [x]/").unwrap();
        assert_eq!(fs::read_to_string(dir.join(".gitignore")).unwrap(), "*.log\n/lib\\ \\[x]/\n");
        assert_eq!(read().len(), 2);
        assert!(cli.ignore(dir, "../out/").is_err());
    }
}
