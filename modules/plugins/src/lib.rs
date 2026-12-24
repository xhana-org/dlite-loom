//! HTML views, package-local JSONC snapshots and the collector scripts that write them.
mod bundled;
mod collector;
mod folders;
mod package;
mod subscription;
pub use bundled::install;
pub use collector::{Collectors, Held, Host, Run, State};
pub use folders::{removed, watch_folders};
pub use package::{Approval, review};
pub use subscription::{Followed, Source, Watches};
use loom_contract::is_node_id;
use serde::{Deserialize, Serialize};
use std::fs::{self, Metadata};
use std::hash::{DefaultHasher, Hasher};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

type Result<T> = std::result::Result<T, &'static str>;

#[derive(Deserialize)]
pub struct Query {
    name: String,
}

#[derive(Serialize)]
pub struct Catalog {
    directory: PathBuf,
    names: Vec<String>,
}

#[derive(Serialize)]
pub struct Snapshot {
    revision: String,
    text: String,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn metadata(path: &Path) -> Result<Metadata> {
    let meta = fs::symlink_metadata(path).map_err(|e| match e.kind() {
        ErrorKind::NotFound => "PLUGIN_MISSING",
        _ => "PLUGIN_READ",
    })?;
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 { return Err("PLUGIN_LINK"); }
    }
    if meta.is_symlink() { return Err("PLUGIN_LINK"); }
    Ok(meta)
}

fn package(root: &Path, name: &str) -> Result<PathBuf> {
    if !is_node_id(name) { return Err("PLUGIN_NAME"); }
    let dir = root.join(name);
    if !metadata(root)?.is_dir() || !metadata(&dir)?.is_dir() {
        return Err("PLUGIN_MISSING");
    }
    Ok(dir)
}

pub fn list(root: &Path) -> Result<Catalog> {
    let mut catalog = Catalog { directory: root.into(), names: Vec::new() };
    match metadata(root) {
        Err("PLUGIN_MISSING") => return Ok(catalog),
        Ok(meta) if meta.is_dir() => (),
        _ => return Err("PLUGIN_READ"),
    }
    for entry in fs::read_dir(root).map_err(|_| "PLUGIN_READ")?.take(512) {
        let Ok(entry) = entry else { continue };
        let Ok(name) = entry.file_name().into_string() else { continue };
        if let Ok(dir) = package(root, &name) {
            if metadata(&dir.join("index.html")).is_ok_and(|m| m.is_file()) {
                catalog.names.push(name);
            }
        }
    }
    catalog.names.sort();
    Ok(catalog)
}

fn read(dir: &Path, file: &str, limit: u64) -> Result<String> {
    let path = dir.join(file);
    let meta = metadata(&path)?;
    if !meta.is_file() { return Err("PLUGIN_READ"); }
    if meta.len() > limit { return Err("PLUGIN_LARGE"); }
    let mut bytes = Vec::new();
    fs::File::open(path).and_then(|f| f.take(limit + 1).read_to_end(&mut bytes))
        .map_err(|_| "PLUGIN_READ")?;
    if bytes.len() as u64 > limit { return Err("PLUGIN_LARGE"); }
    let text = String::from_utf8(bytes).map_err(|_| "PLUGIN_FORMAT")?;
    // Some shells put a mark at the head of a UTF-8 file.
    Ok(text.strip_prefix('\u{feff}').map_or(text.clone(), str::to_owned))
}

pub fn view(root: &Path, query: Query) -> Result<String> {
    read(&package(root, &query.name)?, "index.html", 2 * 1024 * 1024)
}

/// The values agents write or read, as the package has them.
pub enum Values {
    /// Each session writes its own, in this form.
    Seat(String),
    /// The collector writes this file.
    Program(PathBuf),
}

/// A plugin's guide for agents, as its file holds it.
pub struct Guide {
    pub name: String,
    pub text: Result<String>,
    pub approved: bool,
    pub values: Option<Values>,
}

/// Every plugin with a guide. `approved` tells what the user approved of one.
pub fn guides<'a>(root: &Path, approved: impl Fn(&str) -> Option<&'a Approval>) -> Vec<Guide> {
    let names = list(root).map(|catalog| catalog.names).unwrap_or_default();
    names.into_iter().filter_map(|name| {
        let dir = package(root, &name).ok()?;
        let text = read(&dir, package::GUIDE, 64 * 1024);
        if text == Err("PLUGIN_MISSING") { return None; }
        let data = read(&dir, package::DATA, 256 * 1024);
        let approved = text.as_ref().ok().zip(approved(&name)).is_some_and(|(text, a)| {
            a.covers(text) && data.as_ref().map_or(true, |data| if package::seated(&dir) { a.covers(data) } else { a.covers_comments(data) })
        });
        let (text, values) = match data {
            _ if !package::seated(&dir) => (text, Some(Values::Program(dir.join(package::DATA)))),
            Ok(form) => (text, Some(Values::Seat(form))),
            Err("PLUGIN_MISSING") => (text, None),
            Err(e) => (text.and(Err(e)), None),
        };
        Some(Guide { name, text, approved, values })
    }).collect()
}

/// Whether package `name` holds anything the user has not approved. `PLUGIN_MISSING` or `PLUGIN_NAME`
/// when there is none to show, else why its scripts are refused.
pub fn waits(root: &Path, name: &str, approved: Option<&Approval>) -> Result<bool> {
    if !metadata(&package(root, name)?.join("index.html"))?.is_file() { return Err("PLUGIN_MISSING"); }
    Ok(package::inspect(root, name)?.unapproved(approved))
}

fn data(root: &Path, name: &str, file: &str, revision: Option<String>) -> Result<Option<Snapshot>> {
    let dir = package(root, name)?;
    if !metadata(&dir.join("index.html"))?.is_file() { return Err("PLUGIN_MISSING"); }
    snapshot(read(&dir, file, 256 * 1024)?, revision)
}

fn snapshot(text: String, revision: Option<String>) -> Result<Option<Snapshot>> {
    let mut hash = DefaultHasher::new();
    hash.write(text.as_bytes());
    let next = format!("{:x}", hash.finish());
    Ok((revision.as_ref() != Some(&next)).then_some(Snapshot { revision: next, text }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query(name: &str) -> Query {
        Query { name: name.into() }
    }

    #[test]
    fn discovers_and_reads_only_installed_views() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("plugins");
        assert!(list(&root).unwrap().names.is_empty());
        let dir = root.join("system-monitor");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("data.jsonc"), "42").unwrap();
        let snapshot = |rev| data(&root, "system-monitor", "data.jsonc", rev);
        assert!(snapshot(None).is_err());
        fs::write(dir.join("index.html"), "<p>ok</p>").unwrap();
        assert_eq!(list(&root).unwrap().names, ["system-monitor"]);
        assert_eq!(view(&root, query("system-monitor")).unwrap(), "<p>ok</p>");
        let revision = snapshot(None).unwrap().unwrap().revision;
        assert!(snapshot(Some(revision)).unwrap().is_none());
        fs::write(dir.join("data.jsonc"), vec![0; 262145]).unwrap();
        assert_eq!(snapshot(None).err(), Some("PLUGIN_LARGE"));
    }

    #[test]
    fn rejects_paths_and_device_prefixes() {
        for name in ["", ".", "..", "../x", "x/y", "x\\y", "c:abc", "x.", "x ", "a\0b", "a b", "a_b", "Ab", "가"] {
            assert_eq!(view(Path::new("."), query(name)).err(), Some("PLUGIN_NAME"));
        }
    }
}
