mod preview;
mod terminal_link;
pub use terminal_link::{terminal_link, terminal_link_in, SourcePreview};
mod bundle;
mod loom_text;
mod script;
pub use script::{import_script, pick_script, confirm_and_run};

pub struct NativeFiles;

impl loom_contract::FileProbe<Path> for NativeFiles {
    fn is_file(&self, path: &Path) -> bool {
        path.is_file()
    }
}

mod folders;
mod attachment;
pub use attachment::save_attachment;
pub use folders::{delete_entry, folders, paste_entry, rename_entry, DeleteArgs, FolderPage, FolderQuery, PasteArgs, RenameArgs};

pub use bundle::{write_bundle, write_published};

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

type Result<T> = std::result::Result<T, &'static str>;

/// Why a `.loom` file could not be read, and where when a line says it.
#[derive(Debug, PartialEq, Serialize)]
pub struct Unreadable {
    pub code: &'static str,
    /// The line, from 1, for `COMMENT`.
    #[serde(skip_serializing_if = "String::is_empty")]
    pub at: String,
}

impl From<&'static str> for Unreadable {
    fn from(code: &'static str) -> Self {
        Unreadable { code, at: String::new() }
    }
}

/// A `.loom` file is one mapping: `version` first, then the data's own fields beside it.
fn decode<F: DeserializeOwned, T>(bytes: &[u8], version: u32, open: fn(F) -> Result<T>) -> std::result::Result<T, Unreadable> {
    let text = std::str::from_utf8(bytes).map_err(|_| "FORMAT")?;
    if let Some(line) = loom_text::comment(text) {
        return Err(Unreadable { code: "COMMENT", at: line.to_string() });
    }
    let serde_yaml_ng::Value::Mapping(mut top) = serde_yaml_ng::from_slice(bytes).map_err(|_| "FORMAT")? else {
        return Err("FORMAT".into());
    };
    if top.remove("version").and_then(|v| v.as_u64()) != Some(version.into()) {
        return Err("VERSION".into());
    }
    let file = F::deserialize(serde_yaml_ng::Value::Mapping(top)).map_err(|_| "FORMAT")?;
    Ok(open(file)?)
}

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
    let bytes = serde_json::to_vec_pretty(data).map_err(|_| "FORMAT")?;
    fs::create_dir_all(path.parent().ok_or("WRITE")?).map_err(|_| "WRITE")?;
    replace(path, &bytes, path.exists()).map_err(|_| "WRITE")
}

fn replace(path: &Path, bytes: &[u8], existing: bool) -> std::io::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().ok_or(ErrorKind::InvalidInput)?)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    if existing {
        tmp.persist(path)?;
    } else {
        tmp.persist_noclobber(path)?;
    }
    Ok(())
}

/// A `.loom` file's bytes: plain YAML text, one-line words quoted and long words as literal blocks.
pub fn encode_project<T: Serialize>(version: u32, data: &T) -> Result<Vec<u8>> {
    loom_text::write(version, data).map(String::into_bytes)
}

/// A `.loom` text held in memory, such as a bundled preset, opened into what `open` makes of it.
pub fn decode_project<F: DeserializeOwned, T>(text: &str, version: u32, open: fn(F) -> Result<T>) -> std::result::Result<T, Unreadable> {
    decode(text.as_bytes(), version, open)
}

/// Reads a `.loom` project file; a missing file is `None`.
pub fn read_project<F: DeserializeOwned, T>(path: &Path, version: u32, open: fn(F) -> Result<T>) -> std::result::Result<Option<T>, Unreadable> {
    match fs::read(path) {
        Ok(bytes) => decode(&bytes, version, open).map(Some),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err("READ".into()),
    }
}

/// Replaces a `.loom` project file atomically, creating its folder on first use.
pub fn write_project<T: Serialize>(path: &Path, version: u32, data: &T) -> Result<()> {
    let bytes = encode_project(version, data)?;
    fs::create_dir_all(path.parent().ok_or("WRITE")?).map_err(|_| "WRITE")?;
    replace(path, &bytes, path.exists()).map_err(|_| "WRITE")
}

/// A `.loom` file the user picks, read as a copy: nothing remembers where it came from.
pub fn import_project<F: DeserializeOwned, T>(version: u32, open: fn(F) -> Result<T>) -> std::result::Result<Option<T>, Unreadable> {
    let Some(path) = rfd::FileDialog::new().add_filter("*.loom", &["loom"]).pick_file() else {
        return Ok(None);
    };
    read_project(&path, version, open)?.ok_or("READ".into()).map(Some)
}

/// Writes a copy of the project to a `.loom` file the user picks; `None` when cancelled.
pub fn export_project<T: Serialize>(data: &T, version: u32) -> Result<Option<PathBuf>> {
    let Some(mut path) = rfd::FileDialog::new().add_filter("*.loom", &["loom"]).save_file() else {
        return Ok(None);
    };
    if path.extension().is_none() {
        path.set_extension("loom");
        // The dialog confirmed the name without the extension, not this file.
        if path.try_exists().map_err(|_| "READ")? {
            return Err("CONFLICT");
        }
    }
    if !path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("loom")) {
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
    let folder = rfd::FileDialog::new().set_title("작업 폴더").pick_folder()?;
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
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("presets").join("default.loom");
    let ok = |d: Data| Ok(d);
    assert_eq!(read_project(&path, 4, ok).unwrap(), None);
    let data = Data { names: vec!["a".to_owned()] };
    write_project(&path, 4, &data).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), "version: 4\nnames:\n- \"a\"\n");
    assert_eq!(read_project(&path, 4, ok).unwrap(), Some(data));
    assert_eq!(read_project(&path, 3, ok).unwrap_err(), "VERSION".into());
    let reject = |_: Data| Err::<Data, _>("REFERENCE");
    assert_eq!(read_project(&path, 4, reject).unwrap_err(), "REFERENCE".into());
    fs::write(&path, "version: 4\nnames: []\nextra: 1\n").unwrap();
    assert_eq!(read_project(&path, 4, ok).unwrap_err(), "FORMAT".into());
}
