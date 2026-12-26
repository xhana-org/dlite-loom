//! The data files connections follow: one watcher for each file, shared by every connection on it.
use super::{At, Result, Shelf, lock};
use loom_contract::{FileWatch, Span, WatchScope};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    hash::{DefaultHasher, Hasher},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, Weak, mpsc},
    time::Duration,
};

/// A plugin's data file: what is followed, read and reported as changed.
#[derive(Clone, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
pub struct Source {
    name: String,
    file: String,
    /// For whom, where there is more than one copy.
    #[serde(flatten)]
    at: At,
}

#[derive(Serialize)]
pub struct Snapshot {
    revision: String,
    text: String,
}

fn snapshot(text: String, revision: Option<String>) -> Option<Snapshot> {
    let mut hash = DefaultHasher::new();
    hash.write(text.as_bytes());
    let next = format!("{:x}", hash.finish());
    (revision.as_ref() != Some(&next)).then_some(Snapshot { revision: next, text })
}

#[derive(Deserialize)]
pub struct Read {
    #[serde(flatten)]
    source: Source,
    revision: Option<String>,
}

/// Every watched data file. Only the connections following one keep its watcher.
pub struct Watches<G>(Mutex<HashMap<Source, Weak<G>>>);

struct Follow<G> {
    _watch: Arc<G>,
    /// The next change is news: the client has read since the last one it was told of.
    armed: bool,
}

/// The data files one connection follows.
pub struct Followed<G>(Mutex<HashMap<Source, Follow<G>>>);

impl<G> Default for Watches<G> {
    fn default() -> Self { Self(Mutex::default()) }
}

impl<G> Default for Followed<G> {
    fn default() -> Self { Self(Mutex::default()) }
}

impl<G> Followed<G> {
    /// Whether to tell the connection of a change: once until it reads, so a slow reader always
    /// gets the latest file.
    pub fn notify(&self, source: &Source) -> bool {
        lock(&self.0).get_mut(source).is_some_and(|follow| std::mem::take(&mut follow.armed))
    }

    pub fn read(&self, shelf: &Shelf, request: Read) -> Result<Option<Snapshot>> {
        let Read { source, revision } = request;
        // Rearm before opening the file so a concurrent replacement triggers another read.
        lock(&self.0).get_mut(&source).ok_or("PLUGIN_INACTIVE")?.armed = true;
        Ok(snapshot(shelf.text(&source.name, &source.file, &source.at)?, revision))
    }

    pub fn unfollow(&self, source: &Source) {
        let released = lock(&self.0).remove(source);
        drop(released);
    }
}

impl<G> Watches<G> {
    /// Follows `source` for the connection. `changed` hears of its changes, whoever follows it.
    pub fn follow(
        &self, followed: &Followed<G>, shelf: &Shelf, source: Source,
        watcher: impl FileWatch<Path, Guard = G>, changed: impl Fn(&Source) + Send + 'static,
    ) -> Result<()> {
        let watch = self.watch(shelf, &source, watcher, changed)?;
        lock(&followed.0).insert(source, Follow { _watch: watch, armed: false });
        Ok(())
    }

    fn watch(
        &self, shelf: &Shelf, source: &Source,
        watcher: impl FileWatch<Path, Guard = G>, changed: impl Fn(&Source) + Send + 'static,
    ) -> Result<Arc<G>> {
        let mut all = lock(&self.0);
        all.retain(|_, weak| weak.strong_count() > 0);
        if let Some(watch) = all.get(source).and_then(Weak::upgrade) { return Ok(watch); }
        let data = shelf.declared(&source.name, &source.file)?;
        // With no copy to follow, the form shows: it is what the file in the folder is.
        let path = shelf.place(&source.name, &data, &source.at).unwrap_or_else(|| shelf.root().join(&source.name).join(&source.file));
        let (dir, target) = path.parent().zip(path.file_name()).map(|(dir, file)| (dir.to_path_buf(), PathBuf::from(file))).ok_or("PLUGIN_WATCH")?;
        // The folder must be there to be watched.
        if data.per != Span::All { std::fs::create_dir_all(&dir).map_err(|_| "PLUGIN_WATCH")?; }
        let (tx, rx) = mpsc::sync_channel(1);
        // Watch the parent so atomic rename, deletion and recreation all work.
        let guard = watcher.watch(&dir, WatchScope::Directory, move |path| {
            if path.is_none_or(|p| p == target) {
                let _ = tx.try_send(());
            }
        }).map_err(|_| "PLUGIN_WATCH")?;
        let told = source.clone();
        std::thread::Builder::new().name("plugin-change".into()).spawn(move || {
            while rx.recv().is_ok() {
                std::thread::sleep(Duration::from_millis(125));
                let _ = rx.try_recv();
                changed(&told);
            }
        }).map_err(|_| "PLUGIN_WATCH")?;
        let watch = Arc::new(guard);
        all.insert(source.clone(), Arc::downgrade(&watch));
        Ok(watch)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Desk;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[derive(Clone, Default)]
    struct Fake(Arc<AtomicUsize>);
    struct Alive(Arc<AtomicUsize>);
    impl Drop for Alive {
        fn drop(&mut self) { self.0.fetch_sub(1, Ordering::SeqCst); }
    }
    impl FileWatch<Path> for Fake {
        type Guard = Alive;
        type Error = ();
        fn watch(&self, _: &Path, _: WatchScope, _: impl Fn(Option<&Path>) + Send + 'static) -> std::result::Result<Alive, ()> {
            self.0.fetch_add(1, Ordering::SeqCst);
            Ok(Alive(self.0.clone()))
        }
    }

    fn source(name: &str) -> Source { Source { name: name.into(), file: "data.jsonc".into(), at: At::default() } }

    #[test]
    fn follow_and_read_decode_the_same_source() {
        for session in [None, Some("t1")] {
            let args = serde_json::json!({
                "name": "system-monitor", "file": "stats.json", "session": session, "workspace": "w1"
            });
            let followed: Source = serde_json::from_value(args.clone()).unwrap();
            assert_eq!(serde_json::to_value(&followed).unwrap(), args);
            let read: Read = serde_json::from_value(args).unwrap();
            assert_eq!(read.source, followed);
        }
    }

    #[test]
    fn follows_several_files_each_on_its_own() {
        let desk = Desk::new();
        for name in ["cpu", "quota"] {
            desk.write(name, "plugin.toml", r#"{ "data": [{ "file": "data.jsonc" }] }"#);
            desk.write(name, "data.jsonc", name);
        }
        let (fake, all) = (Fake::default(), Watches::default());
        let (a, b) = (Followed::default(), Followed::default());
        let alive = || fake.0.load(Ordering::SeqCst);
        let follow = |by: &Followed<Alive>, name: &str| all.follow(by, &desk.shelf, source(name), fake.clone(), |_| {});
        let read = |by: &Followed<Alive>, name: &str| by.read(&desk.shelf, Read { source: source(name), revision: None });

        assert_eq!(read(&a, "cpu").err(), Some("PLUGIN_INACTIVE"));
        follow(&a, "cpu").unwrap();
        follow(&a, "quota").unwrap();
        follow(&b, "cpu").unwrap();
        assert_eq!(alive(), 2);
        assert_eq!(read(&a, "cpu").unwrap().unwrap().text, "cpu");
        let quota = read(&a, "quota").unwrap().unwrap();
        assert_eq!(quota.text, "quota");
        assert!(a.read(&desk.shelf, Read { source: source("quota"), revision: Some(quota.revision) }).unwrap().is_none());

        // Told once until it reads again, and only of the file that changed.
        assert!(a.notify(&source("cpu")));
        assert!(!a.notify(&source("cpu")));
        assert!(a.notify(&source("quota")));
        assert!(!b.notify(&source("cpu")));
        read(&a, "cpu").unwrap();
        assert!(a.notify(&source("cpu")));

        // The last connection to let go of a file ends its watcher.
        a.unfollow(&source("cpu"));
        assert!(!a.notify(&source("cpu")));
        assert_eq!(alive(), 2);
        drop(b);
        assert_eq!(alive(), 1);
        drop(a);
        assert_eq!(alive(), 0);

        let other = Source { file: "plugin.toml".into(), ..source("cpu") };
        assert_eq!(all.follow(&Followed::default(), &desk.shelf, other, fake.clone(), |_| {}), Err("PLUGIN_UNDECLARED"));
    }
}
