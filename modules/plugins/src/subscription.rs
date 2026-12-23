//! The data files connections follow: one watcher for each file, shared by every connection on it.
use super::{Result, Snapshot, data, lock, metadata, package, valid};
use loom_contract::{FileWatch, WatchScope};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, Weak, mpsc},
    time::Duration,
};

const MAX_WATCHES: usize = 32;

/// A plugin's data file: what is followed, read and reported as changed.
#[derive(Clone, PartialEq, Eq, Hash, Debug, Serialize, Deserialize)]
pub struct Source {
    name: String,
    file: String,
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

    pub fn read(&self, root: &Path, request: Read) -> Result<Option<Snapshot>> {
        let Read { source, revision } = request;
        // Rearm before opening the file so a concurrent replacement triggers another read.
        lock(&self.0).get_mut(&source).ok_or("PLUGIN_INACTIVE")?.armed = true;
        data(root, &source.name, &source.file, revision)
    }

    pub fn unfollow(&self, source: &Source) {
        let released = lock(&self.0).remove(source);
        drop(released);
    }
}

impl<G> Watches<G> {
    /// Follows `source` for the connection. `changed` hears of its changes, whoever follows it.
    pub fn follow(
        &self, followed: &Followed<G>, root: &Path, source: Source,
        watcher: impl FileWatch<Path, Guard = G>, changed: impl Fn(&Source) + Send + 'static,
    ) -> Result<()> {
        if !source.file.strip_suffix(".jsonc").is_some_and(valid) { return Err("PLUGIN_NAME"); }
        let dir = package(root, &source.name)?;
        if !metadata(&dir.join("index.html"))?.is_file() { return Err("PLUGIN_MISSING"); }
        let watch = self.watch(&dir, &source, watcher, changed)?;
        lock(&followed.0).insert(source, Follow { _watch: watch, armed: false });
        Ok(())
    }

    fn watch(
        &self, dir: &Path, source: &Source,
        watcher: impl FileWatch<Path, Guard = G>, changed: impl Fn(&Source) + Send + 'static,
    ) -> Result<Arc<G>> {
        let mut all = lock(&self.0);
        all.retain(|_, weak| weak.strong_count() > 0);
        if let Some(watch) = all.get(source).and_then(Weak::upgrade) { return Ok(watch); }
        if all.len() >= MAX_WATCHES { return Err("PLUGIN_LIMIT"); }
        let target = PathBuf::from(&source.file);
        let (tx, rx) = mpsc::sync_channel(1);
        // Watch the parent so atomic rename, deletion and recreation all work.
        let guard = watcher.watch(dir, WatchScope::Directory, move |path| {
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
    use std::fs;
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

    fn source(name: &str) -> Source { Source { name: name.into(), file: "data.jsonc".into() } }

    #[test]
    fn follows_several_files_each_on_its_own() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        for name in ["cpu", "quota"] {
            fs::create_dir(root.join(name)).unwrap();
            fs::write(root.join(name).join("index.html"), "<p>").unwrap();
            fs::write(root.join(name).join("data.jsonc"), name).unwrap();
        }
        let (fake, all) = (Fake::default(), Watches::default());
        let (a, b) = (Followed::default(), Followed::default());
        let alive = || fake.0.load(Ordering::SeqCst);
        let follow = |by: &Followed<Alive>, name: &str| all.follow(by, root, source(name), fake.clone(), |_| {});
        let read = |by: &Followed<Alive>, name: &str| by.read(root, Read { source: source(name), revision: None });

        assert_eq!(read(&a, "cpu").err(), Some("PLUGIN_INACTIVE"));
        follow(&a, "cpu").unwrap();
        follow(&a, "quota").unwrap();
        follow(&b, "cpu").unwrap();
        assert_eq!(alive(), 2);
        assert_eq!(read(&a, "cpu").unwrap().unwrap().text, "cpu");
        assert_eq!(read(&a, "quota").unwrap().unwrap().text, "quota");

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

        assert_eq!(all.follow(&Followed::default(), root, Source { name: "cpu".into(), file: "../x.jsonc".into() }, fake.clone(), |_| {}), Err("PLUGIN_NAME"));
    }
}
