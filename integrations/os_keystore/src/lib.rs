//! [`KeyStore`] on this computer: the operating system's key store (Windows Credential Manager,
//! macOS Keychain, Linux Secret Service), or, when the system has none, one file per key that
//! only this user may read. Which one is settled once, when the store opens. A key read once is
//! kept in memory, so its owners may ask on every use.

use loom_contract::{KeyProtection, KeyStore};
use std::{collections::HashMap, path::PathBuf, sync::Mutex, time::Duration};

/// How long the system store may take to say whether it is there (a D-Bus without Secret Service
/// can wait far longer before it refuses).
const PROBE: Duration = Duration::from_secs(3);

pub struct OsKeystore {
    /// The system store's service name, when it answered at open.
    os: Option<&'static str>,
    /// The folder of key files: where keys go without a system store, and where a key kept before
    /// the system store appeared is found and moved into it.
    folder: PathBuf,
    read: Mutex<HashMap<String, [u8; 32]>>,
}

impl OsKeystore {
    /// The system store under `service` when it answers within [`PROBE`], else key files in `folder`.
    pub fn open(service: &'static str, folder: PathBuf) -> Self {
        let (told, heard) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let answers = keyring::Entry::new(service, "probe")
                .is_ok_and(|entry| matches!(entry.get_secret(), Ok(_) | Err(keyring::Error::NoEntry)));
            let _ = told.send(answers);
        });
        let os = heard.recv_timeout(PROBE).unwrap_or(false).then_some(service);
        OsKeystore { os, folder, read: Mutex::default() }
    }

    fn cached(&self) -> std::sync::MutexGuard<'_, HashMap<String, [u8; 32]>> {
        self.read.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn from_file(&self, name: &str) -> Result<Option<[u8; 32]>, &'static str> {
        match std::fs::read(self.folder.join(name)) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            read => exact(read.map_err(|_| "KEY_STORE")?).map(Some),
        }
    }

    /// A key that is in neither row is missing; one that a row could not read is an error, so
    /// its owner never replaces it.
    fn load(&self, name: &str) -> Result<Option<[u8; 32]>, &'static str> {
        let Some(service) = self.os else { return self.from_file(name) };
        match keyring::Entry::new(service, name).and_then(|e| e.get_secret()) {
            Err(keyring::Error::NoEntry) => {}
            read => return exact(read.map_err(|_| "KEY_STORE")?).map(Some),
        }
        // Kept in a file while this computer had no system store: moved into the store.
        let Some(key) = self.from_file(name)? else { return Ok(None) };
        keyring::Entry::new(service, name).and_then(|e| e.set_secret(&key)).map_err(|_| "KEY_STORE")?;
        let _ = std::fs::remove_file(self.folder.join(name));
        Ok(Some(key))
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
        match self.os {
            Some(service) => keyring::Entry::new(service, name).and_then(|e| e.set_secret(key)).map_err(|_| "KEY_STORE")?,
            None => private_file::replace(&self.folder, name, key).map_err(|_| "KEY_STORE")?,
        }
        self.cached().insert(name.to_owned(), *key);
        Ok(())
    }

    fn protection(&self) -> KeyProtection {
        if self.os.is_some() { KeyProtection::Os } else { KeyProtection::File }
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
        let store = OsKeystore { os: None, folder: folder.clone(), read: Mutex::default() };
        assert_eq!(store.protection(), KeyProtection::File);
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
}
