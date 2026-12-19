//! [`KeyStore`] on this computer: the operating system's key store (Windows Credential Manager,
//! macOS Keychain, Linux Secret Service), or, when the system has none, one file per key that
//! only this user may read. Which one is settled once, when the store opens.

use loom_contract::{KeyProtection, KeyStore};
use std::path::PathBuf;

pub struct OsKeystore(At);

enum At {
    /// The system store, under this service name.
    Os(&'static str),
    /// The folder of key files.
    File(PathBuf),
}

impl OsKeystore {
    /// The system store under `service` when it answers, else key files in `folder`.
    pub fn open(service: &'static str, folder: PathBuf) -> Self {
        let answers = keyring::Entry::new(service, "probe")
            .is_ok_and(|entry| matches!(entry.get_secret(), Ok(_) | Err(keyring::Error::NoEntry)));
        OsKeystore(if answers { At::Os(service) } else { At::File(folder) })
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
        let read = match &self.0 {
            At::Os(service) => match keyring::Entry::new(service, name).and_then(|e| e.get_secret()) {
                Err(keyring::Error::NoEntry) => return Ok(None),
                read => read.map_err(|_| "KEY_STORE")?,
            },
            At::File(folder) => match std::fs::read(folder.join(name)) {
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                read => read.map_err(|_| "KEY_STORE")?,
            },
        };
        exact(read).map(Some)
    }

    fn set(&self, name: &str, key: &[u8; 32]) -> Result<(), &'static str> {
        let name = checked(name)?;
        match &self.0 {
            At::Os(service) => keyring::Entry::new(service, name).and_then(|e| e.set_secret(key)).map_err(|_| "KEY_STORE"),
            At::File(folder) => private_file::replace(folder, name, key).map_err(|_| "KEY_STORE"),
        }
    }

    fn protection(&self) -> KeyProtection {
        match self.0 {
            At::Os(_) => KeyProtection::Os,
            At::File(_) => KeyProtection::File,
        }
    }
}

/// Writes in one step, readable by this user only from the moment the file exists (folder 0700,
/// file 0600 on Unix; Windows keeps its keys in Credential Manager).
mod private_file {
    use std::{fs, io::Write, path::Path};

    #[cfg(unix)]
    fn private(dir: &mut fs::DirBuilder, file: &mut fs::OpenOptions) {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
        dir.mode(0o700);
        file.mode(0o600);
    }
    #[cfg(not(unix))]
    fn private(_: &mut fs::DirBuilder, _: &mut fs::OpenOptions) {}

    pub fn replace(folder: &Path, name: &str, bytes: &[u8]) -> std::io::Result<()> {
        let (mut dir, mut file) = (fs::DirBuilder::new(), fs::OpenOptions::new());
        private(dir.recursive(true), file.write(true).create_new(true));
        dir.create(folder)?;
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
        let store = OsKeystore(At::File(folder.clone()));
        assert_eq!(store.protection(), KeyProtection::File);
        assert_eq!(store.get("vapid"), Ok(None));
        store.set("vapid", &[7; 32]).unwrap();
        store.set("vapid", &[8; 32]).unwrap();
        assert_eq!(store.get("vapid"), Ok(Some([8; 32])));
        assert_eq!(store.get("easy-key"), Ok(None));
        assert_eq!(store.set("../x", &[0; 32]), Err("KEY_NAME"));
        std::fs::write(folder.join("short"), [1, 2]).unwrap();
        assert_eq!(store.get("short"), Err("KEY_STORE"));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = |p: &std::path::Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode(&folder.join("vapid")), 0o600);
            assert_eq!(mode(&folder), 0o700);
        }
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 2);
        std::fs::remove_dir_all(folder).unwrap();
    }
}
