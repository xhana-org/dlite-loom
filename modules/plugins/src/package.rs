//! What a package holds: its collector script, and what of it the user approves.
use super::{Query, Result, metadata, package};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// The collector's file names, the first one there wins.
const SCRIPTS: [&str; 4] = [if cfg!(windows) { "collect.ps1" } else { "collect.sh" }, "collect.py", "collect.mjs", "collect.js"];
const MAX_FILES: usize = 512;
const MAX_BYTES: u64 = 32 * 1024 * 1024;

/// What the user approved of a package.
#[derive(Clone, Default, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Approval {
    /// The digest of its code.
    code: String,
    /// The digest of each comment in its data files. Agents that write the data take these as instructions.
    comments: BTreeSet<String>,
}

pub(crate) struct Package {
    pub script: Option<PathBuf>,
    /// Names the code and comments together, as the user is asked about them.
    pub digest: String,
    pub approval: Approval,
    dir: PathBuf,
    files: Vec<File>,
}

struct File {
    /// Within the package, joined by `/`.
    name: String,
    bytes: u64,
    approved: bool,
}

impl Package {
    /// Whether there is code to run or a comment to follow that `approved` does not cover. A
    /// comment that is gone, moved or repeated asks nothing: writers of the data do that.
    pub fn unapproved(&self, approved: Option<&Approval>) -> bool {
        let none = Approval::default();
        let approved = approved.unwrap_or(&none);
        self.script.is_some() && approved.code != self.approval.code || !self.approval.comments.is_subset(&approved.comments)
    }
}

fn hex(hash: Sha256) -> String {
    hash.finalize().iter().fold(String::new(), |mut hex, b| { let _ = write!(hex, "{b:02x}"); hex })
}

/// The text of every comment in a JSONC file. A string ends with its line at the latest, so a stray
/// quote hides no comment after it.
fn comments(text: &str) -> Vec<&str> {
    let (mut found, mut rest) = (Vec::new(), text);
    while let Some(at) = rest.find(['"', '/']) {
        rest = &rest[at..];
        if let Some(line) = rest.strip_prefix("//") {
            let end = line.find(['\n', '\r']).unwrap_or(line.len());
            found.push(line[..end].trim());
            rest = &line[end..];
        } else if let Some(block) = rest.strip_prefix("/*") {
            let (body, after) = block.split_once("*/").unwrap_or((block, ""));
            found.push(body.trim());
            rest = after;
        } else if let Some(string) = rest.strip_prefix('"') {
            let mut escaped = false;
            let end = string.find(|c| {
                let ends = matches!(c, '\n' | '\r') || c == '"' && !escaped;
                escaped = c == '\\' && !escaped;
                ends
            });
            rest = end.map_or("", |end| &string[end + 1..]);
        } else {
            rest = &rest[1..];
        }
    }
    found.retain(|comment| !comment.is_empty());
    found
}

fn is_data(name: &str) -> bool {
    !name.contains('/') && name.to_ascii_lowercase().ends_with(".jsonc")
}

/// The view runs isolated and the data changes with every sample, so the code's digest leaves them
/// out. Comments in the data are approved on their own.
fn is_output(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    is_data(&name) || !name.contains('/') && (name == "index.html" || name.ends_with(".tmp"))
}

fn walk(dir: &Path, prefix: &str, files: &mut Vec<File>, seen: &mut usize) -> Result<()> {
    for entry in fs::read_dir(dir).map_err(|_| "PLUGIN_READ")? {
        let entry = entry.map_err(|_| "PLUGIN_READ")?;
        *seen += 1;
        if *seen > MAX_FILES { return Err("PLUGIN_CODE_LARGE"); }
        let name = entry.file_name().into_string().map_err(|_| "PLUGIN_READ")?;
        if name.chars().any(char::is_control) { return Err("PLUGIN_READ"); }
        let name = format!("{prefix}{name}");
        let meta = match metadata(&entry.path()) {
            // A collector swaps its temporary file away at any time.
            Err("PLUGIN_MISSING") if is_output(&name) => continue,
            meta => meta?,
        };
        if meta.is_dir() {
            walk(&entry.path(), &format!("{name}/"), files, seen)?;
        } else {
            files.push(File { bytes: meta.len(), approved: !is_output(&name), name });
        }
    }
    Ok(())
}

pub(crate) fn inspect(root: &Path, name: &str) -> Result<Package> {
    let dir = package(root, name)?;
    let mut files = Vec::new();
    walk(&dir, "", &mut files, &mut 0)?;
    files.sort_by(|a, b| a.name.cmp(&b.name));
    if files.iter().filter(|f| f.approved).map(|f| f.bytes).sum::<u64>() > MAX_BYTES { return Err("PLUGIN_CODE_LARGE"); }
    let mut hash = Sha256::new();
    for file in files.iter().filter(|f| f.approved) {
        let mut content = Sha256::new();
        fs::File::open(dir.join(&file.name)).and_then(|mut f| io::copy(&mut f, &mut content)).map_err(|_| "PLUGIN_READ")?;
        hash.update((file.name.len() as u64).to_le_bytes());
        hash.update(&file.name);
        hash.update(content.finalize());
    }
    let mut approval = Approval { code: hex(hash), comments: BTreeSet::new() };
    for file in files.iter().filter(|f| is_data(&f.name)) {
        if file.bytes > MAX_BYTES { return Err("PLUGIN_CODE_LARGE"); }
        let bytes = match fs::read(dir.join(&file.name)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            read => read.map_err(|_| "PLUGIN_READ")?,
        };
        approval.comments.extend(comments(&String::from_utf8_lossy(&bytes)).into_iter().map(|c| hex(Sha256::new_with_prefix(c))));
    }
    let mut whole = Sha256::new_with_prefix(&approval.code);
    for comment in &approval.comments { whole.update(comment); }
    let digest = hex(whole);
    let script = SCRIPTS.iter().find(|s| files.iter().any(|f| f.name == **s)).map(|s| dir.join(s));
    Ok(Package { script, digest, approval, dir, files })
}

/// What the reviewer is asked: which package, every file in it, and the language to answer in.
pub fn review(root: &Path, query: Query) -> Result<String> {
    let package = inspect(root, &query.name)?;
    let script = package.script.as_ref().and_then(|s| s.file_name()?.to_str()).map_or("none".to_owned(), |s| format!("`{s}`"));
    let mut text = format!("Review the security of the plugin \"{}\".\n\n- Folder: `{}`\n- Collector it will run: {script}\n\nFiles:\n",
        query.name, package.dir.display());
    for file in &package.files {
        let _ = writeln!(text, "- `{}` ({} bytes)", file.name.replace('`', "'"), file.bytes);
    }
    let _ = write!(text, "\nRespond in the user's language. User language: {}", loom_policy::store().current().language);
    Ok(text)
}

#[cfg(test)]
#[test]
fn finds_every_comment_outside_strings() {
    let text = "// head\r\n{ \"url\": \"https://a.b/*no*/\", /* two\nlines */ \"q\": \"\\\" // no\", // tail\n \"open: 1, \n// after a stray quote\n } /* never closed";
    assert_eq!(comments(text), ["head", "two\nlines", "tail", "after a stray quote", "never closed"]);
    assert!(comments("{ \"a\": 1 } // \n /**/ /").is_empty());
}

#[cfg(test)]
#[test]
fn a_review_names_every_file_and_ends_with_the_users_language() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("cpu");
    fs::create_dir_all(dir.join("lib")).unwrap();
    for (file, text) in [("index.html", "<p>"), ("data.jsonc", "{}"), ("collect.py", ""), ("lib/a.py", "")] { fs::write(dir.join(file), text).unwrap(); }
    let text = review(tmp.path(), Query { name: "cpu".into() }).unwrap();
    assert!(text.contains("- Collector it will run: `collect.py`\n"), "{text}");
    for file in ["`collect.py` (0 bytes)", "`data.jsonc` (2 bytes)", "`index.html` (3 bytes)", "`lib/a.py` (0 bytes)"] { assert!(text.contains(file), "{text}"); }
    assert_eq!(text.lines().last(), Some("Respond in the user's language. User language: ko"));
}
