//! A project kept as a folder: one `.loom` for the whole and a `.toml` for each of its nodes, so one can be
//! handed on alone.
use crate::toml_text;
use serde::{Serialize, de::DeserializeOwned};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{PoisonError, RwLock};
use std::{fs, io::ErrorKind};

type Result<T> = std::result::Result<T, &'static str>;

/// The file that says how the others are joined.
pub const LOOM: &str = "pipeline.loom";
const NODE: &str = "toml";
/// How many files, and how large one may be: a folder picked by mistake is refused before it is read through.
const FILES: usize = 4096;
const SIZE: u64 = 4 * 1024 * 1024;

/// Readers wait while a folder is written.
static FOLDERS: RwLock<()> = RwLock::new(());

/// Opens a project's files, given by their places in its folder: what `open` makes of the `.loom` and of each
/// node, named by its place without the extension.
pub fn decode_bundle<L: DeserializeOwned, N: DeserializeOwned, T>(files: &[(impl AsRef<str>, impl AsRef<str>)], open: fn(L, Vec<(String, N)>) -> Result<T>) -> Result<T> {
    let mut loom = None;
    let mut nodes = Vec::new();
    for (name, text) in files {
        let (name, text) = (name.as_ref(), text.as_ref());
        if name == LOOM {
            loom = Some(toml_text::read(text)?);
        } else if let Some(name) = name.strip_suffix(".toml") {
            nodes.push((name.to_owned(), toml_text::read(text)?));
        }
    }
    open(loom.ok_or("FORMAT")?, nodes)
}

/// The files of a project, by their places in its folder.
pub fn encode_bundle<L: Serialize, N: Serialize>((loom, nodes): &(L, Vec<(String, N)>)) -> Result<Vec<(String, String)>> {
    let nodes = nodes.iter().map(|(name, node)| Ok((format!("{name}.{NODE}"), toml_text::write(node)?)));
    std::iter::once(Ok((LOOM.to_owned(), toml_text::write(loom)?))).chain(nodes).collect()
}

fn read_files(folder: &Path) -> Result<Vec<(String, String)>> {
    let mut files = Vec::new();
    let mut folders = vec![(folder.to_path_buf(), String::new())];
    while let Some((folder, place)) = folders.pop() {
        for entry in fs::read_dir(folder).map_err(|_| "READ")? {
            let entry = entry.map_err(|_| "READ")?;
            let kind = entry.file_type().map_err(|_| "READ")?;
            let Ok(name) = entry.file_name().into_string() else { continue };
            let place = format!("{place}{name}");
            // Nodes are one folder deep.
            if kind.is_dir() && !place.contains('/') {
                folders.push((entry.path(), format!("{place}/")));
            } else if kind.is_file() && (place == LOOM || place.ends_with(".toml")) {
                if files.len() == FILES || entry.metadata().map_err(|_| "READ")?.len() > SIZE { return Err("LIMIT"); }
                let bytes = fs::read(entry.path()).map_err(|_| "READ")?;
                files.push((place, String::from_utf8(bytes).map_err(|_| "FORMAT")?));
            }
        }
    }
    files.sort();
    Ok(files)
}

/// Reads a project's folder; a missing one is `None`.
pub fn read_bundle<L: DeserializeOwned, N: DeserializeOwned, T>(folder: &Path, open: fn(L, Vec<(String, N)>) -> Result<T>) -> Result<Option<T>> {
    let _shared = FOLDERS.read().unwrap_or_else(PoisonError::into_inner);
    match fs::metadata(folder) {
        Ok(_) => decode_bundle(&read_files(folder)?, open).map(Some),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err("READ"),
    }
}

/// Writes a project's folder: only the files that say otherwise, each replaced whole. The `.loom` goes after the nodes it
/// names and before the ones it no longer does are deleted, so a write cut off loses no node.
pub fn write_bundle<L: Serialize, N: Serialize>(folder: &Path, data: &(L, Vec<(String, N)>)) -> Result<()> {
    let mut files = encode_bundle(data)?;
    let _one = FOLDERS.write().unwrap_or_else(PoisonError::into_inner);
    let kept: BTreeMap<String, String> = if folder.exists() { read_files(folder)?.into_iter().collect() } else { BTreeMap::new() };
    files.sort_by_key(|(name, _)| name == LOOM);
    for (name, text) in files.iter().filter(|(name, text)| kept.get(name) != Some(text)) {
        let path = folder.join(name);
        fs::create_dir_all(path.parent().ok_or("WRITE")?).map_err(|_| "WRITE")?;
        crate::replace(&path, text.as_bytes(), path.exists()).map_err(|_| "WRITE")?;
    }
    for name in kept.keys().filter(|name| !files.iter().any(|(held, _)| held == *name)) {
        fs::remove_file(folder.join(name)).map_err(|_| "WRITE")?;
    }
    Ok(())
}

/// The names of the project folders in `folder`, in order.
pub fn bundle_keys(folder: &Path) -> Vec<String> {
    let mut keys: Vec<String> = fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path())
        .filter(|path| path.join(LOOM).is_file())
        .filter_map(|path| Some(path.file_name()?.to_str()?.to_owned()))
        .collect();
    keys.sort();
    keys
}

/// A project the user picks by its `.loom`, read as a copy: nothing remembers where it came from.
pub fn import_bundle<L: DeserializeOwned, N: DeserializeOwned, T>(open: fn(L, Vec<(String, N)>) -> Result<T>) -> Result<Option<T>> {
    let Some(path) = rfd::FileDialog::new().add_filter("*.loom", &["loom"]).pick_file() else { return Ok(None) };
    if path.file_name().is_none_or(|name| name != LOOM) { return Err("LOOM"); }
    read_bundle(path.parent().ok_or("READ")?, open)?.ok_or("READ").map(Some)
}

/// Writes a copy of the project as a new folder `name` in one the user picks; `None` when cancelled.
pub fn export_bundle<L: Serialize, N: Serialize>(name: &str, data: &(L, Vec<(String, N)>)) -> Result<Option<PathBuf>> {
    let Some(parent) = rfd::FileDialog::new().pick_folder() else { return Ok(None) };
    let name: String = name.trim().chars().map(|c| if c.is_control() || r#"<>:"/\|?*"#.contains(c) { '-' } else { c }).collect();
    let name = name.trim_matches(['.', ' ']);
    let folder = parent.join(if name.is_empty() { "preset" } else { name });
    if folder.try_exists().map_err(|_| "READ")? { return Err("CONFLICT"); }
    write_bundle(&folder, data)?;
    Ok(Some(folder))
}

#[cfg(test)]
mod tests {
    use super::*;

    type Data = BTreeMap<String, String>;
    fn open(loom: Data, mut nodes: Vec<(String, Data)>) -> Result<(Data, Vec<(String, Data)>)> { nodes.sort(); Ok((loom, nodes)) }
    fn data(text: &str, nodes: &[&str]) -> (Data, Vec<(String, Data)>) {
        let one = |text: &str| Data::from([("a".to_owned(), text.to_owned())]);
        (one(text), nodes.iter().map(|name| (name.to_string(), one(name))).collect())
    }

    #[test]
    fn only_the_files_that_change_are_written_and_one_that_went_is_deleted() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("presets").join("p");
        let read = || read_bundle(&folder, open).unwrap();
        assert!(read().is_none());
        write_bundle(&folder, &data("one", &["entry", "roles/a", "roles/a.commands"])).unwrap();
        assert_eq!(read().unwrap(), data("one", &["entry", "roles/a", "roles/a.commands"]));
        assert_eq!(fs::read_to_string(folder.join("roles").join("a.toml")).unwrap(), "a = \"roles/a\"\n");
        // A file kept as it was is not touched: a mark in one the save does not change stays.
        let old = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_000_000_000);
        let entry = folder.join("entry.toml");
        fs::OpenOptions::new().write(true).open(&entry).unwrap().set_modified(old).unwrap();
        write_bundle(&folder, &data("two", &["entry", "roles/a"])).unwrap();
        assert_eq!(fs::metadata(&entry).unwrap().modified().unwrap(), old);
        assert_eq!(read().unwrap(), data("two", &["entry", "roles/a"]));
        assert_eq!(bundle_keys(folder.parent().unwrap()), ["p"]);
        fs::remove_file(folder.join(LOOM)).unwrap();
        assert_eq!(read_bundle(&folder, open).unwrap_err(), "FORMAT");
    }
}
