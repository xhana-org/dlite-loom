use std::path::{Path, PathBuf};

pub enum Record {
    ModelUsage,
    Layouts,
    Window,
    TerminalPatterns,
    QuotaView,
    AgentChoices,
    GitView,
    Workspaces,
    Settings,
    Remote,
    Push,
}

pub struct AppData(pub PathBuf);

impl AppData {
    pub fn access<T>(&self, record: Record, operation: impl FnOnce(&Path) -> T) -> T {
        let name = match record {
            Record::TerminalPatterns => "terminal-patterns.json",
            Record::Layouts => "layouts.json",
            Record::ModelUsage => "model-usage.json",
            Record::Window => "window.json",
            Record::QuotaView => "quota-view.json",
            Record::AgentChoices => "agent-choices.json",
            Record::GitView => "git-view.json",
            Record::Workspaces => "workspaces.json",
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
        self.0.join("sources").join("presets").join(format!("{}.json", Self::safe_name(key)))
    }

    pub fn preset_published(&self, key: &str) -> PathBuf {
        self.0.join("published").join(Self::safe_name(key))
    }

    pub fn published_entry(&self, key: &str) -> PathBuf {
        self.preset_published(key).join("SKILLs.yaml")
    }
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
    pub fn read<T>(&self, read: impl FnOnce() -> Result<T, &'static str>) -> Result<(u64, T), &'static str> {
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
}

#[test]
fn concurrent_snapshots_cannot_overwrite_a_commit() {
    let gate = Revision::default();
    let (rev, _) = gate.read(|| Ok(())).unwrap();
    assert_eq!(gate.commit(rev, || Err("WRITE")), Err("WRITE"));
    assert_eq!(gate.commit(rev, || Ok(())), Ok(rev + 1));
    assert_eq!(gate.commit(rev, || panic!("stale write")), Err("STALE"));
}
