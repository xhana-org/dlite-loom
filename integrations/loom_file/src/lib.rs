mod preview;
mod terminal_link;
pub use terminal_link::{terminal_link, terminal_link_in, SourcePreview};
mod bundle;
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

pub use bundle::{remove_preset_files, write_bundle, write_published};

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
};

type Result<T> = std::result::Result<T, &'static str>;

#[derive(Default)]
pub struct Files(Mutex<Option<Target>>);
struct Target {
    path: PathBuf,
    bytes: Vec<u8>,
    token: String,
}

#[derive(Serialize)]
pub struct Selection<T> {
    path: String,
    token: String,
    data: T,
}

#[derive(Serialize, Deserialize)]
struct Envelope<T> {
    version: u32,
    data: T,
}

fn decode<T: DeserializeOwned>(
    bytes: &[u8],
    version: u32,
    validate: fn(&T) -> Result<()>,
) -> Result<T> {
    #[derive(Deserialize)]
    struct Header {
        version: u32,
    }
    let header: Header = serde_json::from_slice(bytes).map_err(|_| "FORMAT")?;
    if !(1..=version).contains(&header.version) {
        return Err("VERSION");
    }
    let file: Envelope<T> = serde_json::from_slice(bytes).map_err(|_| "FORMAT")?;
    validate(&file.data)?;
    Ok(file.data)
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

/// A UTF-8 text file in the user's folders; a missing file is `None`.
pub fn read_text(path: &Path) -> Result<Option<String>> {
    match fs::read(path) {
        Ok(bytes) => String::from_utf8(bytes).map(Some).map_err(|_| "FORMAT"),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(_) => Err("READ"),
    }
}

/// Replaces a text file in an existing folder atomically.
pub fn write_text(path: &Path, text: &str) -> Result<()> {
    replace(path, text.as_bytes(), path.exists()).map_err(|_| "WRITE")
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

fn selected<T>(slot: &mut Option<Target>, path: PathBuf, bytes: Vec<u8>, data: T) -> Selection<T> {
    let token = slot
        .as_ref()
        .and_then(|t| t.token.parse::<u64>().ok())
        .unwrap_or_default()
        + 1;
    let result = Selection {
        path: path.to_string_lossy().into_owned(),
        token: token.to_string(),
        data,
    };
    *slot = Some(Target {
        path,
        bytes,
        token: result.token.clone(),
    });
    result
}

pub fn encode_project<T: Serialize>(version: u32, data: &T) -> Result<Vec<u8>> {
    serde_json::to_vec_pretty(&Envelope { version, data }).map_err(|_| "FORMAT")
}

impl Files {
    pub fn open<T: DeserializeOwned>(
        &self,
        version: u32,
        validate: fn(&T) -> Result<()>,
    ) -> Result<Option<Selection<T>>> {
        let mut slot = self.0.try_lock().map_err(|_| "BUSY")?;
        let Some(path) = rfd::FileDialog::new()
            .add_filter("*.loom", &["loom"])
            .pick_file()
        else {
            return Ok(None);
        };
        let bytes = fs::read(&path).map_err(|_| "READ")?;
        let data = decode(&bytes, version, validate)?;
        Ok(Some(selected(&mut slot, path, bytes, data)))
    }

    pub fn save<T: Serialize + DeserializeOwned>(
        &self,
        token: Option<String>,
        data: T,
        version: u32,
        validate: fn(&T) -> Result<()>,
    ) -> Result<Option<Selection<()>>> {
        let mut slot = self.0.try_lock().map_err(|_| "BUSY")?;
        validate(&data)?;
        let path = match token.as_ref() {
            Some(id) => slot
                .as_ref()
                .filter(|t| &t.token == id)
                .ok_or("CONFLICT")?
                .path
                .clone(),
            None => {
                let Some(mut path) = rfd::FileDialog::new()
                    .add_filter("*.loom", &["loom"])
                    .save_file()
                else {
                    return Ok(None);
                };
                if path.extension().is_none() {
                    path.set_extension("loom");
                    if path.try_exists().map_err(|_| "READ")? {
                        return Err("CONFLICT");
                    }
                }
                if !path
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("loom"))
                {
                    return Err("EXTENSION");
                }
                path
            }
        };
        let bytes = encode_project(version, &data)?;
        let existing = match fs::read(&path) {
            Ok(old) => {
                decode(&old, version, validate)?;
                if token.is_some() && slot.as_ref().is_none_or(|t| t.bytes != old) {
                    return Err("CONFLICT");
                }
                true
            }
            Err(e) if e.kind() == ErrorKind::NotFound && token.is_none() => false,
            Err(e) if e.kind() == ErrorKind::NotFound => return Err("CONFLICT"),
            Err(_) => return Err("READ"),
        };
        replace(&path, &bytes, existing).map_err(|_| "WRITE")?;
        Ok(Some(selected(&mut slot, path, bytes, ())))
    }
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
