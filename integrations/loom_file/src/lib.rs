mod bundle;

pub struct NativeFiles;

impl loom_contract::FileProbe<Path> for NativeFiles {
    fn is_file(&self, path: &Path) -> bool {
        path.is_file()
    }
}

pub use bundle::write_bundle;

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
        let bytes = serde_json::to_vec_pretty(&Envelope { version, data }).map_err(|_| "FORMAT")?;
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
