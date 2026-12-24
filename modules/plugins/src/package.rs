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
/// How agents use the plugin: one document, its words given to them.
pub(crate) const GUIDE: &str = "plugin.toml";
/// The values of a plugin agents use. With no collector it is the form each session writes its own in.
pub(crate) const DATA: &str = "data.jsonc";
/// What a package may hold besides what `is_output` names: scripts, as text a reviewer can read.
const CODE: [&str; 5] = ["ps1", "sh", "py", "mjs", "js"];
/// Few and small enough for one agent to go through.
const MAX_FILES: usize = 32;
const MAX_CODE_FILE: u64 = 1024 * 1024;
const MAX_CODE: u64 = 4 * 1024 * 1024;
/// The data a collector left, read only for its comments.
const MAX_DATA: u64 = 32 * 1024 * 1024;

/// The collector of the package in `dir`, when it has one.
pub(crate) fn collector(dir: &Path) -> Option<PathBuf> {
    SCRIPTS.iter().map(|s| dir.join(s)).find(|path| metadata(path).is_ok_and(|m| m.is_file()))
}

/// Whether each session writes its own values: agents use the package, and no collector writes them.
pub(crate) fn seated(dir: &Path) -> bool {
    collector(dir).is_none() && metadata(&dir.join(GUIDE)).is_ok_and(|m| m.is_file())
}

/// What the user approved of a package. A part its record does not have was not approved.
#[derive(Clone, Default, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Approval {
    /// The digest of its code.
    code: String,
    /// The digest of each text agents take as instructions: its guide, the form sessions write their
    /// values in, and every comment in its other data files.
    words: BTreeSet<String>,
}

pub(crate) struct Package {
    pub script: Option<PathBuf>,
    /// Names the code and words together, as the user is asked about them.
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

impl Approval {
    /// Whether the user approved `words`, a text agents take as instructions.
    pub(crate) fn covers(&self, words: &str) -> bool {
        self.words.contains(&digest(words))
    }

    /// Whether the user approved every comment in `data`.
    pub(crate) fn covers_comments(&self, data: &str) -> bool {
        comments(data).into_iter().all(|comment| self.covers(comment))
    }
}

fn digest(words: &str) -> String {
    hex(Sha256::new_with_prefix(words))
}

impl Package {
    /// Whether there is code to run or words to follow that `approved` does not cover. A
    /// comment that is gone, moved or repeated asks nothing: writers of the data do that.
    pub fn unapproved(&self, approved: Option<&Approval>) -> bool {
        let none = Approval::default();
        let approved = approved.unwrap_or(&none);
        self.script.is_some() && approved.code != self.approval.code || !self.approval.words.is_subset(&approved.words)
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
/// out. The guide and the comments in the data are approved on their own.
fn is_output(name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    is_data(&name) || !name.contains('/') && (name == "index.html" || name == GUIDE || name.ends_with(".tmp"))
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
            let approved = !is_output(&name);
            if approved {
                if !name.rsplit_once('.').is_some_and(|(_, ext)| CODE.contains(&ext)) { return Err("PLUGIN_FILE"); }
                if meta.len() > MAX_CODE_FILE { return Err("PLUGIN_CODE_LARGE"); }
            }
            files.push(File { bytes: meta.len(), approved, name });
        }
    }
    Ok(())
}

pub(crate) fn inspect(root: &Path, name: &str) -> Result<Package> {
    inspect_dir(package(root, name)?)
}

pub(crate) fn inspect_dir(dir: PathBuf) -> Result<Package> {
    let mut files = Vec::new();
    walk(&dir, "", &mut files, &mut 0)?;
    files.sort_by(|a, b| a.name.cmp(&b.name));
    if files.iter().filter(|f| f.approved).map(|f| f.bytes).sum::<u64>() > MAX_CODE { return Err("PLUGIN_CODE_LARGE"); }
    let mut hash = Sha256::new();
    for file in files.iter().filter(|f| f.approved) {
        let content = fs::read(dir.join(&file.name)).map_err(|_| "PLUGIN_READ")?;
        // A program under a script's name.
        if content.contains(&0) { return Err("PLUGIN_FILE"); }
        hash.update((file.name.len() as u64).to_le_bytes());
        hash.update(&file.name);
        hash.update(Sha256::digest(&content));
    }
    let seated = seated(&dir);
    let mut approval = Approval { code: hex(hash), words: BTreeSet::new() };
    for file in files.iter().filter(|f| f.name == GUIDE || is_data(&f.name)) {
        if file.bytes > MAX_DATA { return Err("PLUGIN_CODE_LARGE"); }
        let bytes = match fs::read(dir.join(&file.name)) {
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            read => read.map_err(|_| "PLUGIN_READ")?,
        };
        let text = String::from_utf8_lossy(&bytes);
        let words = if file.name == GUIDE || seated && file.name == DATA { vec![&*text] } else { comments(&text) };
        approval.words.extend(words.into_iter().map(digest));
    }
    let mut whole = Sha256::new_with_prefix(&approval.code);
    for words in &approval.words { whole.update(words); }
    let digest = hex(whole);
    let script = collector(&dir);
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

#[cfg(test)]
#[test]
fn a_record_without_a_part_approves_none_of_it() {
    let kept: Approval = serde_json::from_str(r#"{ "code": "c", "other": [] }"#).unwrap();
    assert_eq!(kept, Approval { code: "c".into(), words: BTreeSet::new() });
}

#[cfg(test)]
#[test]
fn a_package_holds_only_scripts_a_reviewer_can_read() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("cpu");
    fs::create_dir_all(dir.join("lib")).unwrap();
    for file in ["index.html", "data.jsonc", "data.tmp", "plugin.toml", "collect.py", "lib/a.py"] { fs::write(dir.join(file), "x").unwrap(); }
    let refused = || inspect(tmp.path(), "cpu").err();
    assert_eq!(refused(), None, "several scripts may work together");
    for file in ["lib.zip", "tool.exe", "README.md", "noext", "lib/data.jsonc", "lib/index.html"] {
        fs::write(dir.join(file), "x").unwrap();
        assert_eq!(refused(), Some("PLUGIN_FILE"), "{file}");
        fs::remove_file(dir.join(file)).unwrap();
    }
    fs::write(dir.join("lib/a.py"), b"MZ\0\0").unwrap();
    assert_eq!(refused(), Some("PLUGIN_FILE"), "a program under a script's name");
    fs::write(dir.join("lib/a.py"), vec![b'x'; MAX_CODE_FILE as usize + 1]).unwrap();
    assert_eq!(refused(), Some("PLUGIN_CODE_LARGE"));
}
