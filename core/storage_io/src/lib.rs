use loom_contract::Account;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

pub enum Record {
    Window,
    AgentOptions,
    /// What the app keeps of the ACP registry, and the agents the user added from it.
    AgentCatalog,
    AcpSettings,
    AcpDefaults,
    AcpSchema,
    /// The models and the role the user last used.
    AgentRecent,
    GroupSeats,
    RuntimeId,
    GitView,
    Workspaces,
    Bookmarks,
    CommandHistory,
    Settings,
    Remote,
    /// The other desktops this computer reaches.
    KnownDesktops,
    /// Notifications waiting for their time, and the devices they go to.
    Notices,
    /// The plugins the user was told of and let run.
    KnownPlugins,
    /// The plugins the app came with that it has installed once.
    BundledPlugins,
    /// The views pinned around the chat.
    Pins,
    /// Each account's usage as last read, for the user's plugins. The app writes it and never reads it.
    Usage,
    /// Whether an update restarts the app, so its window opens; false once read.
    Reopen,
    /// The start-up registration as the app last made it.
    Autostart,
}

pub struct AppData(pub PathBuf);

impl AppData {
    /// The webviews' own folder (pages' cache, cookies and storage) under `local`, the system's folder for
    /// this app's local data. On Linux that is the app's data folder itself, so they get one inside it.
    /// macOS keeps them in a place of its own.
    pub fn webview(local: &Path) -> PathBuf {
        local.join("webview")
    }

    pub fn plugins(&self) -> PathBuf {
        self.0.join("plugins")
    }

    /// The empty folder sessions of the app's own roles work in, away from the user's projects.
    pub fn builtin_work(&self) -> std::io::Result<PathBuf> {
        let dir = self.0.join("builtin");
        std::fs::create_dir_all(&dir)?;
        Ok(dir)
    }

    pub fn access<T>(&self, record: Record, operation: impl FnOnce(&Path) -> T) -> T {
        let name = match record {
            Record::Window => "window.json",
            Record::Reopen => "reopen.json",
            Record::Autostart => "autostart.json",
            Record::AgentOptions => "agent-options.json",
            Record::AgentCatalog => "agent-catalog.json",
            Record::AcpSettings => "acp.json",
            Record::AcpDefaults => "acp.default.json",
            Record::AcpSchema => "acp.schema.json",
            Record::GroupSeats => "group-seats.json",
            Record::RuntimeId => "runtime-id",
            Record::AgentRecent => "agent-recent.json",
            Record::GitView => "git-view.json",
            Record::Workspaces => "workspaces.json",
            Record::Bookmarks => "bookmarks.json",
            Record::CommandHistory => "command-history.json",
            Record::Settings => "settings.json",
            Record::Remote => "remote.json",
            Record::KnownDesktops => "known-desktops.json",
            Record::Notices => "notices.json",
            Record::KnownPlugins => "known-plugins.json",
            Record::BundledPlugins => "bundled-plugins.json",
            Record::Pins => "pins.json",
            Record::Usage => "usage.json",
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

    pub fn presets(&self) -> PathBuf {
        self.0.join("sources").join("presets")
    }

    /// The folder preset `key`'s files are in.
    pub fn preset_source(&self, key: &str) -> PathBuf {
        self.presets().join(Self::safe_name(key))
    }

    /// Beside preset `key`: each English of it with the texts it was translated from.
    pub fn preset_english(&self, key: &str) -> PathBuf {
        self.0.join("sources").join("presets").join(format!("{}.english.json", Self::safe_name(key)))
    }

    /// The file for docs node `id` when it names none: one for every preset and project, put there empty. One already
    /// written stays, and when it cannot be put there, the agent's own write says why.
    pub fn doc_file(&self, id: &str) -> PathBuf {
        let file = self.0.join("docs").join(format!("{}.md", Self::safe_name(id)));
        let _ = file.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::File::create_new(&file).map(drop));
        file
    }

    /// The folder of signing-key files, used only when the system has no key store of its own.
    pub fn keys(&self) -> PathBuf {
        self.0.join("keys")
    }

    /// The folder a sidebar tab's agent session keeps its history in.
    pub fn session_dir(&self, tab: &str) -> PathBuf {
        self.0.join("sessions").join(Self::safe_name(tab))
    }

    /// The folder account `account`'s agent keeps its sign-in, settings and sessions in; None for an
    /// agent's own, which keeps them where its CLI does. An account is there while its folder is.
    pub fn account_home(&self, account: Account<&str>) -> Option<PathBuf> {
        (account.n > 0).then(|| self.0.join("accounts").join(format!("{}-{}", Self::safe_name(account.agent), account.n)))
    }

    /// The accounts this computer has besides each agent's own, in order.
    pub fn accounts(&self) -> Vec<Account<String>> {
        let entries = std::fs::read_dir(self.0.join("accounts")).into_iter().flatten().flatten();
        let mut accounts: Vec<Account<String>> = entries.filter(|e| e.path().is_dir()).filter_map(|e| {
            let name = e.file_name();
            let (agent, n) = name.to_str()?.rsplit_once('-')?;
            let account = Account { agent, n: n.parse().ok().filter(|&n| n > 0)? };
            // Only the folder `account_home` names counts (`claude-01` is not `claude-1`'s).
            (self.account_home(account)? == e.path()).then(|| Account { agent: agent.to_owned(), n: account.n })
        }).collect();
        accounts.sort();
        accounts
    }

    /// A folder for one more account of `agent`: the number after its highest. None when it has
    /// as many as fit.
    pub fn add_account<'a>(&self, agent: &'a str) -> Option<Account<&'a str>> {
        let last = self.accounts().into_iter().filter(|a| a.agent == agent).map(|a| a.n).max().unwrap_or(0);
        let account = Account { agent, n: last.checked_add(1)? };
        std::fs::create_dir_all(self.account_home(account)?).ok()?;
        Some(account)
    }

    /// Deletes account `account`'s folder and with it the sign-in kept there. Never an agent's own.
    pub fn remove_account(&self, account: Account<&str>) -> std::io::Result<()> {
        let home = self.account_home(account).ok_or(std::io::ErrorKind::InvalidInput)?;
        match std::fs::remove_dir_all(home) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            other => other,
        }
    }
}

/// Save unreadable record contents before replacing them. Existing backups are never reused.
pub fn preserve_invalid(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let name = path.file_name().ok_or(std::io::ErrorKind::InvalidInput)?.to_string_lossy();
    let mut n = 0u64;
    loop {
        let backup = path.with_file_name(format!("{name}.corrupt-{n}"));
        match std::fs::File::create_new(backup) {
            Ok(mut file) => {
                file.write_all(bytes)?;
                return file.sync_all();
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(e),
        }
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
/// Named for the user on Unix, where every user of the computer may share one `/tmp`.
pub fn default_message_directory() -> PathBuf {
    let user = std::env::var("USER").ok().filter(|_| cfg!(unix));
    let name = user.map_or("xhana.dliteloom".to_owned(), |user| format!("xhana.dliteloom-{}", AppData::safe_name(&user)));
    std::env::var_os("TEMP").map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(std::env::temp_dir)
        .join(name)
}

/// The folder the session on a sidebar tab has its own copies of plugins' data in, by plugin. Beside
/// the messages, not in the app's data: an agent's sandbox may write there.
pub fn seat_values(tab: &str) -> PathBuf {
    default_message_directory().join("plugins").join("sessions").join(AppData::safe_name(tab))
}

/// The same for the copies a workspace's sessions share.
pub fn workspace_values(id: &str) -> PathBuf {
    default_message_directory().join("plugins").join("workspaces").join(AppData::safe_name(id))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_docs_file_is_put_there_empty_and_one_already_written_stays() {
        let root = std::env::temp_dir().join(format!("loom-docs-{}", std::process::id()));
        let data = AppData(root.clone());
        let file = data.doc_file("user-pref");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "");
        std::fs::write(&file, "kept").unwrap();
        assert_eq!(data.doc_file("user-pref"), file);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "kept");
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn accounts_are_their_folders_numbered_after_the_highest() {
        let root = std::env::temp_dir().join(format!("loom-accounts-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let data = AppData(root.clone());
        let own = Account { agent: "claude", n: 0 };
        assert_eq!(data.account_home(own), None);
        assert!(data.accounts().is_empty());
        let first = data.add_account("claude").unwrap();
        let second = data.add_account("claude").unwrap();
        let codex = data.add_account("codex").unwrap();
        assert_eq!((first.n, second.n, codex.n), (1, 2, 1));
        // A stray folder that only looks like one is not an account.
        std::fs::create_dir_all(root.join("accounts").join("claude-01")).unwrap();
        let keys = || data.accounts().iter().map(ToString::to_string).collect::<Vec<_>>();
        assert_eq!(keys(), ["claude:1", "claude:2", "codex:1"]);
        data.remove_account(first).unwrap();
        assert_eq!(keys(), ["claude:2", "codex:1"]);
        // The next one goes after the highest, so a removed number is not given out again while a higher one is there.
        assert_eq!(data.add_account("claude").unwrap().n, 3);
        assert!(data.remove_account(own).is_err());
        // An agent's name never leads out of the accounts' folder.
        assert_eq!(data.account_home(Account { agent: "../../x", n: 1 }).unwrap().parent(), Some(root.join("accounts").as_path()));
        let _ = std::fs::remove_dir_all(&root);
    }
}
