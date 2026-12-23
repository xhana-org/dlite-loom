//! HTML views, package-local JSONC snapshots and the collector scripts that write them.
mod collector;
mod package;
mod subscription;
pub use collector::{Collectors, Held, Host, Run, State};
pub use package::{Approval, review};
pub use subscription::{Followed, Source, Watches};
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

fn valid(name: &str) -> bool {
    !name.is_empty() && name.len() <= 128 && name.trim() == name
        && name.chars().all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '_'))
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
    if !valid(name) { return Err("PLUGIN_NAME"); }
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
    String::from_utf8(bytes).map_err(|_| "PLUGIN_FORMAT")
}

pub fn view(root: &Path, query: Query) -> Result<String> {
    read(&package(root, &query.name)?, "index.html", 1024 * 1024)
}

fn data(root: &Path, name: &str, file: &str, revision: Option<String>) -> Result<Option<Snapshot>> {
    let dir = package(root, name)?;
    if !metadata(&dir.join("index.html"))?.is_file() { return Err("PLUGIN_MISSING"); }
    let text = read(&dir, file, 256 * 1024)?;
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
        let dir = root.join("system monitor");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("data.jsonc"), "42").unwrap();
        let snapshot = |rev| data(&root, "system monitor", "data.jsonc", rev);
        assert!(snapshot(None).is_err());
        fs::write(dir.join("index.html"), "<p>ok</p>").unwrap();
        assert_eq!(list(&root).unwrap().names, ["system monitor"]);
        assert_eq!(view(&root, query("system monitor")).unwrap(), "<p>ok</p>");
        let revision = snapshot(None).unwrap().unwrap().revision;
        assert!(snapshot(Some(revision)).unwrap().is_none());
        fs::write(dir.join("data.jsonc"), vec![0; 262145]).unwrap();
        assert_eq!(snapshot(None).err(), Some("PLUGIN_LARGE"));
    }

    #[test]
    fn rejects_paths_and_device_prefixes() {
        for name in ["", ".", "..", "../x", "x/y", "x\\y", "c:abc", "x.", "x ", "a\0b"] {
            assert_eq!(view(Path::new("."), query(name)).err(), Some("PLUGIN_NAME"));
        }
    }
}
