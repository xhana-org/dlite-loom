use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

pub enum Record {
    ModelUsage,
    Layouts,
    Window,
    QuotaView,
    AgentOptions,
    AgentAdapters,
    GitView,
    Workspaces,
    Bookmarks,
    Settings,
    Remote,
    Push,
}

pub struct AppData(pub PathBuf);

impl AppData {
    pub fn access<T>(&self, record: Record, operation: impl FnOnce(&Path) -> T) -> T {
        let name = match record {
            Record::Layouts => "layouts.json",
            Record::ModelUsage => "model-usage.json",
            Record::Window => "window.json",
            Record::QuotaView => "quota-view.json",
            Record::AgentOptions => "agent-options.json",
            Record::AgentAdapters => "agent-adapters.json",
            Record::GitView => "git-view.json",
            Record::Workspaces => "workspaces.json",
            Record::Bookmarks => "bookmarks.json",
            Record::Settings => "settings.json",
            Record::Remote => "remote.json",
            Record::Push => "push.json",
        };
        operation(&self.0.join(name))
    }

    fn safe_name(key: &str) -> String {
        let cleaned: String = key
            .trim()
            .chars()
            .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
            .collect();
        if cleaned.is_empty() { "default".to_owned() } else { cleaned }
    }

    pub fn preset_source(&self, key: &str) -> PathBuf {
        self.0.join("sources").join("presets").join(format!("{}.loom", Self::safe_name(key)))
    }

    pub fn published_root(&self) -> PathBuf {
        self.0.join("published")
    }

    pub fn preset_published(&self, key: &str) -> PathBuf {
        self.published_root().join(Self::safe_name(key))
    }

    pub fn preset_manifest(&self, key: &str) -> PathBuf {
        self.0.join("manifests").join(format!("{}.json", Self::safe_name(key)))
    }

    pub fn published_entry(&self, key: &str) -> PathBuf {
        self.preset_published(key).join("SKILLs.yaml")
    }

    /// The folder a sidebar tab's agent session keeps its history in.
    pub fn session_dir(&self, tab: &str) -> PathBuf {
        self.0.join("sessions").join(Self::safe_name(tab))
    }
}

/// Replaces `path` with `bytes` in one step, creating its folder: a reader finds the old file or
/// the new one, never part of either.
pub fn replace(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let dir = path.parent().ok_or(std::io::ErrorKind::InvalidInput)?;
    let name = path.file_name().ok_or(std::io::ErrorKind::InvalidInput)?.to_string_lossy();
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join(format!(".{name}.{}.{}.tmp", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    let written = std::fs::File::create(&tmp).and_then(|mut file| {
        file.write_all(bytes)?;
        file.sync_all()
    });
    match written.and_then(|()| std::fs::rename(&tmp, path)) {
        Ok(()) => Ok(()),
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Adds `line` and a newline at the end of `path`, creating it and its folder.
pub fn append_line(path: &Path, line: &[u8]) -> std::io::Result<()> {
    std::fs::create_dir_all(path.parent().ok_or(std::io::ErrorKind::InvalidInput)?)?;
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(path)?;
    let mut bytes = Vec::with_capacity(line.len() + 1);
    bytes.extend_from_slice(line);
    bytes.push(b'\n');
    file.write_all(&bytes)?;
    file.sync_data()
}

/// Where file-delivered messages between agents are written when the project names no folder.
pub fn default_message_directory() -> PathBuf {
    std::env::var_os("TEMP").map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(std::env::temp_dir)
        .join("xhana.dliteloom")
}

/// A record's version and its I/O share the same lock. A fresh host epoch
/// invalidates snapshots held by clients across a restart.
pub struct Revision(std::sync::Mutex<u64>);

impl Default for Revision {
    fn default() -> Self {
        let epoch = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default().as_micros() as u64;
        Self(std::sync::Mutex::new(epoch))
    }
}

impl Revision {
    /// `read` may fail with its own error type, as long as `BUSY` can become one.
    pub fn read<T, E: From<&'static str>>(&self, read: impl FnOnce() -> Result<T, E>) -> Result<(u64, T), E> {
        let version = self.0.lock().map_err(|_| "BUSY")?;
        Ok((*version, read()?))
    }

    pub fn commit(&self, expected: u64, write: impl FnOnce() -> Result<(), &'static str>) -> Result<u64, &'static str> {
        let mut version = self.0.lock().map_err(|_| "BUSY")?;
        if expected != *version { return Err("STALE"); }
        write()?;
        *version += 1;
        Ok(*version)
    }

    /// Reads, changes and writes the record under one lock, from whatever version it is at: for a
    /// change the host makes itself. Readers holding the old version find theirs stale.
    pub fn change(&self, write: impl FnOnce() -> Result<(), &'static str>) -> Result<u64, &'static str> {
        let mut version = self.0.lock().map_err(|_| "BUSY")?;
        write()?;
        *version += 1;
        Ok(*version)
    }
}

#[test]
fn replace_and_append_write_whole_files_and_lines() {
    let dir = std::env::temp_dir().join(format!("loom-storage-{}", std::process::id()));
    let file = dir.join("nested").join("a.json");
    replace(&file, b"one").unwrap();
    replace(&file, b"two").unwrap();
    assert_eq!(std::fs::read(&file).unwrap(), b"two");
    let log = dir.join("log.jsonl");
    append_line(&log, b"1").unwrap();
    append_line(&log, b"2").unwrap();
    assert_eq!(std::fs::read_to_string(&log).unwrap(), "1\n2\n");
    // No temporary file is left behind.
    assert_eq!(std::fs::read_dir(dir.join("nested")).unwrap().count(), 1);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn concurrent_snapshots_cannot_overwrite_a_commit() {
    let gate = Revision::default();
    let (rev, _) = gate.read(|| Ok::<_, &str>(())).unwrap();
    assert_eq!(gate.commit(rev, || Err("WRITE")), Err("WRITE"));
    assert_eq!(gate.commit(rev, || Ok(())), Ok(rev + 1));
    assert_eq!(gate.commit(rev, || panic!("stale write")), Err("STALE"));
}
