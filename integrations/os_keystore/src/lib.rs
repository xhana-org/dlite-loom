//! [`KeyStore`] on this computer: the operating system's key store (Windows Credential Manager,
//! macOS Keychain, Linux Secret Service), or, when the system has none, one file per key that
//! only this user may read. Each key lives in one place only. Where is settled on a key's first
//! use in a run, from the mark in the key folder and what the system store answers; nothing is
//! touched before that. A key read once is kept in memory, so its owners may ask on every use.

use loom_contract::{KeyProtection, KeyStore};
use std::{collections::HashMap, fs, path::PathBuf, sync::{Mutex, OnceLock}};

/// In the key folder: `os` or `file`, where this computer's keys live. No key name starts with a
/// dot, so it is never taken for a key.
const MARK: &str = ".store";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Row {
    Os,
    File,
}

pub struct OsKeystore {
    /// The system store's service name.
    service: &'static str,
    /// The folder of key files, and of the mark.
    folder: PathBuf,
    row: OnceLock<Result<Row, &'static str>>,
    read: Mutex<HashMap<String, [u8; 32]>>,
}

impl OsKeystore {
    pub fn new(service: &'static str, folder: PathBuf) -> Self {
        OsKeystore { service, folder, row: OnceLock::new(), read: Mutex::default() }
    }

    fn row(&self) -> Result<Row, &'static str> {
        *self.row.get_or_init(|| self.settle())
    }

    /// Keys move only up, from files into the system store, and only after it has answered: copied,
    /// then marked `os`, then the files dropped (a move cut short leaves the files and the mark, so
    /// the files still hold the truth). Marked `os`, the system store is used whatever it answers;
    /// one that cannot answer is an error, never a reason to keep keys elsewhere. With no mark yet
    /// (the first use on this computer) its answer settles the mark.
    fn settle(&self) -> Result<Row, &'static str> {
        let mark = match fs::read(self.folder.join(MARK)) {
            Ok(mark) => Some(mark),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => return Err("KEY_STORE"),
        };
        if mark.as_deref() == Some(b"os") {
            return Ok(Row::Os);
        }
        let answers = keyring::Entry::new(self.service, "probe")
            .is_ok_and(|entry| matches!(entry.get_secret(), Ok(_) | Err(keyring::Error::NoEntry)));
        if answers && self.move_files().is_ok() {
            return Ok(Row::Os);
        }
        if mark.is_none() {
            private_file::replace(&self.folder, MARK, b"file").map_err(|_| "KEY_STORE")?;
        }
        Ok(Row::File)
    }

    /// Copies every key file into the system store, marks the folder `os`, then drops the files
    /// it copied. Anything in the folder that is not a key is left as it is.
    fn move_files(&self) -> Result<(), &'static str> {
        let names: Vec<String> = match fs::read_dir(&self.folder) {
            Ok(entries) => entries.flatten().filter_map(|e| e.file_name().into_string().ok())
                .filter(|name| checked(name).is_ok()).collect(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(_) => return Err("KEY_STORE"),
        };
        let keys: Vec<(String, [u8; 32])> = names.into_iter()
            .filter_map(|name| {
                let key = self.from_file(&name).ok()??;
                Some((name, key))
            })
            .collect();
        for (name, key) in &keys {
            self.to_os(name, key)?;
        }
        private_file::replace(&self.folder, MARK, b"os").map_err(|_| "KEY_STORE")?;
        for (name, _) in &keys {
            let _ = fs::remove_file(self.folder.join(name));
        }
        Ok(())
    }

    fn from_file(&self, name: &str) -> Result<Option<[u8; 32]>, &'static str> {
        match fs::read(self.folder.join(name)) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            read => exact(read.map_err(|_| "KEY_STORE")?).map(Some),
        }
    }

    fn to_os(&self, name: &str, key: &[u8; 32]) -> Result<(), &'static str> {
        keyring::Entry::new(self.service, name).and_then(|e| e.set_secret(key)).map_err(|_| "KEY_STORE")
    }

    fn cached(&self) -> std::sync::MutexGuard<'_, HashMap<String, [u8; 32]>> {
        self.read.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A key that is not there is missing; one that cannot be read is an error, so its owner
    /// never replaces it.
    fn load(&self, name: &str) -> Result<Option<[u8; 32]>, &'static str> {
        match self.row()? {
            Row::File => self.from_file(name),
            Row::Os => match keyring::Entry::new(self.service, name).and_then(|e| e.get_secret()) {
                Err(keyring::Error::NoEntry) => Ok(None),
                read => exact(read.map_err(|_| "KEY_STORE")?).map(Some),
            },
        }
    }
}

/// Key names are their owners' constants; anything else could reach outside the folder.
fn checked(name: &str) -> Result<&str, &'static str> {
    let fine = !name.is_empty() && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if fine { Ok(name) } else { Err("KEY_NAME") }
}

fn exact(bytes: Vec<u8>) -> Result<[u8; 32], &'static str> {
    bytes.try_into().map_err(|_| "KEY_STORE")
}

impl KeyStore for OsKeystore {
    fn get(&self, name: &str) -> Result<Option<[u8; 32]>, &'static str> {
        let name = checked(name)?;
        if let Some(key) = self.cached().get(name) {
            return Ok(Some(*key));
        }
        let key = self.load(name)?;
        if let Some(key) = key {
            self.cached().insert(name.to_owned(), key);
        }
        Ok(key)
    }

    fn set(&self, name: &str, key: &[u8; 32]) -> Result<(), &'static str> {
        let name = checked(name)?;
        match self.row()? {
            Row::Os => self.to_os(name, key)?,
            Row::File => private_file::replace(&self.folder, name, key).map_err(|_| "KEY_STORE")?,
        }
        self.cached().insert(name.to_owned(), *key);
        Ok(())
    }

    fn protection(&self) -> Option<KeyProtection> {
        match self.row.get()? {
            Ok(Row::Os) => Some(KeyProtection::Os),
            Ok(Row::File) => Some(KeyProtection::File),
            Err(_) => None,
        }
    }
}

/// Writes in one step, readable by this user only from the moment the file exists (folder 0700,
/// file 0600 on Unix; Windows keeps its keys in Credential Manager).
mod private_file {
    use std::{fs, io::Write, path::Path};

    #[cfg(unix)]
    fn private(folder: &Path, file: &mut fs::OpenOptions) -> std::io::Result<()> {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        file.mode(0o600);
        fs::set_permissions(folder, fs::Permissions::from_mode(0o700))
    }
    #[cfg(not(unix))]
    fn private(_: &Path, _: &mut fs::OpenOptions) -> std::io::Result<()> {
        Ok(())
    }

    pub fn replace(folder: &Path, name: &str, bytes: &[u8]) -> std::io::Result<()> {
        fs::create_dir_all(folder)?;
        let mut file = fs::OpenOptions::new();
        private(folder, file.write(true).create_new(true))?;
        let tmp = folder.join(format!(".{name}.{}.tmp", std::process::id()));
        let _ = fs::remove_file(&tmp);
        let written = file.open(&tmp).and_then(|mut f| {
            f.write_all(bytes)?;
            f.sync_all()
        });
        match written.and_then(|()| fs::rename(&tmp, folder.join(name))) {
            Ok(()) => Ok(()),
            Err(e) => {
                let _ = fs::remove_file(&tmp);
                Err(e)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn key_files_keep_one_key_each_for_this_user_only() {
        let folder = std::env::temp_dir().join(format!("loom-keys-{}", std::process::id()));
        // A folder left open to others is closed again on the next write.
        std::fs::create_dir_all(&folder).unwrap();
        #[cfg(unix)]
        std::fs::set_permissions(&folder, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
        let store = OsKeystore { service: "test", folder: folder.clone(), row: OnceLock::from(Ok(Row::File)), read: Mutex::default() };
        assert_eq!(store.protection(), Some(KeyProtection::File));
        assert_eq!(store.get("vapid"), Ok(None));
        store.set("vapid", &[7; 32]).unwrap();
        store.set("vapid", &[8; 32]).unwrap();
        assert_eq!(store.get("vapid"), Ok(Some([8; 32])));
        assert_eq!(store.get("easy-key"), Ok(None));
        assert_eq!(store.set("../x", &[0; 32]), Err("KEY_NAME"));
        std::fs::write(folder.join("short"), [1, 2]).unwrap();
        assert_eq!(store.get("short"), Err("KEY_STORE"));
        // A read is kept: the file going away later does not lose the key for this run.
        std::fs::remove_file(folder.join("short")).unwrap();
        std::fs::write(folder.join("kept"), [9; 32]).unwrap();
        assert_eq!(store.get("kept"), Ok(Some([9; 32])));
        std::fs::remove_file(folder.join("kept")).unwrap();
        assert_eq!(store.get("kept"), Ok(Some([9; 32])));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(&folder.join("vapid")), 0o600);
            assert_eq!(mode(&folder), 0o700);
        }
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 1);
        std::fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn once_keys_went_to_the_system_store_they_never_come_back_to_files() {
        let folder = std::env::temp_dir().join(format!("loom-keys-mark-{}", std::process::id()));
        private_file::replace(&folder, MARK, b"os").unwrap();
        let store = OsKeystore { service: "test", folder: folder.clone(), row: OnceLock::new(), read: Mutex::default() };
        // Settled by the mark alone, whatever the system store answers here.
        // Nothing is settled before a key is used.
        assert_eq!(store.protection(), None);
        assert_eq!(store.row(), Ok(Row::Os));
        assert_eq!(store.protection(), Some(KeyProtection::Os));
        assert_eq!(checked(MARK), Err("KEY_NAME"));
        std::fs::remove_dir_all(folder).unwrap();
    }
}
