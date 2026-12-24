mod preview;
mod terminal_link;
pub use terminal_link::{terminal_link, terminal_link_in, SourcePreview};
mod versioned_toml;
mod folders;
mod attachment;
pub use attachment::save_attachment;
pub use folders::{delete_entry, folders, paste_entry, rename_entry, DeleteArgs, FolderPage, FolderQuery, PasteArgs, RenameArgs};

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

type Result<T> = std::result::Result<T, &'static str>;

/// Reads an app-owned JSON record; a missing file is an empty record.
pub fn read_app_json<T: DeserializeOwned + Default>(path: &Path) -> Result<T> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|_| "FORMAT"),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(T::default()),
        Err(_) => Err("READ"),
    }
}

pub fn update_app_json<T: DeserializeOwned + Default + Serialize>(
    path: &Path,
    update: impl FnOnce(&mut T),
) -> Result<()> {
    static LOCK: Mutex<()> = Mutex::new(());
    let _guard = LOCK.lock().map_err(|_| "BUSY")?;
    let mut record = read_app_json(path)?;
    update(&mut record);
    write_app_json(path, &record)
}

/// Replaces an app-owned JSON record atomically, creating its folder on first use.
pub fn write_app_json<T: Serialize>(path: &Path, data: &T) -> Result<()> {
    write_app_json_after(path, data, || Ok(()))
}

/// Stage and sync the replacement before allowing the caller to retire the old record's resources.
pub fn write_app_json_after<T: Serialize>(path: &Path, data: &T, retire: impl FnOnce() -> Result<()>) -> Result<()> {
    let bytes = serde_json::to_vec_pretty(data).map_err(|_| "FORMAT")?;
    fs::create_dir_all(path.parent().ok_or("WRITE")?).map_err(|_| "WRITE")?;
    let existing = path.exists();
    let tmp = stage(path, &bytes).map_err(|_| "WRITE")?;
    retire()?;
    publish(path, tmp, existing).map_err(|_| "WRITE")
}

fn replace(path: &Path, bytes: &[u8], existing: bool) -> std::io::Result<()> {
    publish(path, stage(path, bytes)?, existing)
}

fn stage(path: &Path, bytes: &[u8]) -> std::io::Result<tempfile::NamedTempFile> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().ok_or(ErrorKind::InvalidInput)?)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    Ok(tmp)
}

fn publish(path: &Path, tmp: tempfile::NamedTempFile, existing: bool) -> std::io::Result<()> {
    if existing {
        tmp.persist(path)?;
    } else {
        tmp.persist_noclobber(path)?;
    }
    Ok(())
}

#[test]
fn failed_retirement_keeps_the_saved_record_and_removes_the_staged_file() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("layout.json");
    write_app_json(&path, &["kept"]).unwrap();
    assert_eq!(write_app_json_after(&path, &["next"], || Err("BUSY")), Err("BUSY"));
    assert_eq!(read_app_json::<Vec<String>>(&path).unwrap(), ["kept"]);
    assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 1);
}

/// A `.toml` file's bytes.
pub fn encode_project<T: Serialize>(version: u32, data: &T) -> Result<Vec<u8>> {
    versioned_toml::write(version, data).map(String::into_bytes)
}

/// A `.toml` text held in memory, such as a bundled preset, opened into what `open` makes of it.
pub fn decode_project<F: DeserializeOwned, T>(text: &str, version: u32, open: fn(F) -> Result<T>) -> Result<T> {
    open(versioned_toml::read(text, version)?)
}

/// Reads a `.toml` project file; a missing file is `None`.
pub fn read_project<F: DeserializeOwned, T>(path: &Path, version: u32, open: fn(F) -> Result<T>) -> Result<Option<T>> {
    match fs::read(path) {
        Ok(bytes) => decode_project(std::str::from_utf8(&bytes).map_err(|_| "FORMAT")?, version, open).map(Some),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err("READ"),
    }
}

/// The names, without the extension, of the `.toml` files in `folder`, in order.
pub fn project_keys(folder: &Path) -> Vec<String> {
    let mut keys: Vec<String> = fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "toml"))
        .filter_map(|path| Some(path.file_stem()?.to_str()?.to_owned()))
        .collect();
    keys.sort();
    keys
}

/// Replaces a `.toml` project file atomically, creating its folder on first use.
pub fn write_project<T: Serialize>(path: &Path, version: u32, data: &T) -> Result<()> {
    let bytes = encode_project(version, data)?;
    fs::create_dir_all(path.parent().ok_or("WRITE")?).map_err(|_| "WRITE")?;
    replace(path, &bytes, path.exists()).map_err(|_| "WRITE")
}

/// A `.toml` file the user picks, read as a copy: nothing remembers where it came from.
pub fn import_project<F: DeserializeOwned, T>(version: u32, open: fn(F) -> Result<T>) -> Result<Option<T>> {
    let Some(path) = rfd::FileDialog::new().add_filter("*.toml", &["toml"]).pick_file() else {
        return Ok(None);
    };
    read_project(&path, version, open)?.ok_or("READ").map(Some)
}

/// Writes a copy of the project to a `.toml` file the user picks; `None` when cancelled.
pub fn export_project<T: Serialize>(data: &T, version: u32) -> Result<Option<PathBuf>> {
    let Some(mut path) = rfd::FileDialog::new().add_filter("*.toml", &["toml"]).save_file() else {
        return Ok(None);
    };
    if path.extension().is_none() {
        path.set_extension("toml");
        // The dialog confirmed the name without the extension, not this file.
        if path.try_exists().map_err(|_| "READ")? {
            return Err("CONFLICT");
        }
    }
    if !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("toml")) {
        return Err("EXTENSION");
    }
    replace(&path, &encode_project(version, data)?, path.exists()).map_err(|_| "WRITE")?;
    Ok(Some(path))
}

pub fn dropped_documents(paths: Vec<PathBuf>) -> Result<Vec<(String, String)>> {
    use std::io::Read;
    if paths.len() > 32 {
        return Err("LIMIT");
    }
    let mut remaining = 2_097_152;
    let mut documents = Vec::new();
    for path in paths {
        let ext = path.extension().and_then(|s| s.to_str()).unwrap_or_default();
        if !matches!(ext.to_ascii_lowercase().as_str(), "md" | "yaml" | "yml") {
            continue;
        }
        if !path.is_file() || path.is_symlink() {
            return Err("READ");
        }
        let name = path.file_name().and_then(|s| s.to_str()).ok_or("NAME")?;
        let mut text = String::new();
        fs::File::open(&path)
            .map_err(|_| "READ")?
            .take(remaining + 1)
            .read_to_string(&mut text)
            .map_err(|_| "READ")?;
        remaining = remaining.checked_sub(text.len() as u64).ok_or("LIMIT")?;
        documents.push((name.to_owned(), text));
    }
    Ok(documents)
}

/// A picked folder and its display name (the last part, or the whole path for a drive root).
pub fn pick_workspace_folder() -> Option<(PathBuf, String)> {
    let folder = rfd::FileDialog::new().set_title("Workspace folder").pick_folder()?;
    let name = folder.file_name().unwrap_or(folder.as_os_str()).to_string_lossy().into_owned();
    Some((folder, name))
}

pub fn read_seeded_json<T: DeserializeOwned + Serialize>(path: &Path, seed: &str) -> Result<T> {
    match fs::metadata(path) {
        Ok(meta) if meta.len() <= 256 * 1024 => read_app_json::<Option<T>>(path)?.ok_or("FORMAT"),
        Ok(_) => Err("SIZE"),
        Err(e) if e.kind() == ErrorKind::NotFound => {
            let data:T = serde_json::from_str(seed).map_err(|_| "FORMAT")?;
            write_app_json(path, &data)?;
            Ok(data)
        }
        Err(_) => Err("READ"),
    }
}

#[test]
fn seeded_patterns_preserve_local_edits_and_format_errors() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("patterns.json");
    let read = || read_seeded_json::<Vec<String>>(&path, r#"["default"]"#);
    assert_eq!(read().unwrap(), ["default"]);
    write_app_json(&path, &["custom"]).unwrap();
    assert_eq!(read().unwrap(), ["custom"]);
    fs::write(&path, "[").unwrap();
    assert_eq!(read().unwrap_err(), "FORMAT");
    assert_eq!(fs::read_to_string(path).unwrap(), "[");
}


#[test]
fn project_files_hold_their_version_beside_the_data() {
    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Data {
        names: Vec<String>,
        words: std::collections::BTreeMap<String, Words>,
        blocks: Vec<Words>,
    }
    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Words {
        text: String,
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("presets").join("default.toml");
    let ok = |d: Data| Ok(d);
    assert_eq!(read_project(&path, 4, ok).unwrap(), None);
    let word = |text: &str| Words { text: text.to_owned() };
    let data = Data {
        names: vec!["a".to_owned()],
        words: [("b".to_owned(), word("x\ny\n")), ("claude/opus[1m]/high".to_owned(), word("z"))].into(),
        blocks: vec![word("p"), word("q")],
    };
    write_project(&path, 4, &data).unwrap();
    let text = fs::read_to_string(&path).unwrap();
    assert_eq!(text, "version = 4\nnames = [\"a\"]\n\n[words]\nb = { text = \"\"\"\nx\ny\n\"\"\" }\n\"claude/opus[1m]/high\" = { text = \"z\" }\n\n[[blocks]]\ntext = \"p\"\n\n[[blocks]]\ntext = \"q\"\n");
    assert_eq!(read_project(&path, 4, ok).unwrap(), Some(data));
    assert_eq!(read_project(&path, 3, ok).unwrap_err(), "VERSION");
    let reject = |_: Data| Err::<Data, _>("REFERENCE");
    assert_eq!(read_project(&path, 4, reject).unwrap_err(), "REFERENCE");
    // A comment is read past; a field the data does not have is not.
    fs::write(&path, "# 메모\nversion = 4 # 버전\nnames = []\nblocks = []\n[words]\n").unwrap();
    assert!(read_project(&path, 4, ok).unwrap().is_some());
    fs::write(&path, "version = 4\nnames = []\nblocks = []\nextra = 1\n[words]\n").unwrap();
    assert_eq!(read_project(&path, 4, ok).unwrap_err(), "FORMAT");
}
