use super::{Result, Snapshot, data, metadata, package, valid};
use loom_contract::{FileWatch, WatchScope};
use serde::Deserialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, Weak, atomic::{AtomicU64, Ordering}, mpsc},
    time::Duration,
};

#[derive(Deserialize)]
pub struct Selection {
    serial: u64,
    name: Option<String>,
    file: Option<String>,
}

#[derive(Deserialize)]
pub struct Read {
    serial: u64,
    revision: Option<String>,
}

struct Source<G> {
    id: u64,
    root: PathBuf,
    name: String,
    file: String,
    _guard: G,
}

/// Only active connections retain a strong reference to the directory watcher.
pub struct Watches<G> {
    sources: Mutex<HashMap<PathBuf, Weak<Source<G>>>>,
    next: AtomicU64,
}

impl<G> Default for Watches<G> {
    fn default() -> Self {
        Self { sources: Mutex::new(HashMap::new()), next: AtomicU64::new(1) }
    }
}

/// At most one visible plugin per connection. Serial numbers order concurrent tab switches.
pub struct Subscription<G> {
    current: Mutex<(u64, Option<Arc<Source<G>>>)>,
    armed: AtomicU64,
}

impl<G> Default for Subscription<G> {
    fn default() -> Self {
        Self { current: Mutex::new((0, None)), armed: AtomicU64::new(0) }
    }
}

impl<G> Subscription<G> {
    /// One outstanding invalidation. A slow reader always gets the latest file.
    pub fn notify(&self, id: u64) -> bool {
        self.armed.compare_exchange(id, 0, Ordering::AcqRel, Ordering::Relaxed).is_ok()
    }

    pub fn read(&self, request: Read) -> Result<Option<Snapshot>> {
        let source = {
            let current = self.current.lock().unwrap();
            if current.0 != request.serial { return Err("PLUGIN_INACTIVE"); }
            let source = current.1.clone().ok_or("PLUGIN_INACTIVE")?;
            // Rearm before opening the file so a concurrent replacement triggers another read.
            self.armed.store(source.id, Ordering::Release);
            source
        };
        data(&source.root, &source.name, &source.file, request.revision)
    }
}

impl<G> Watches<G> {
    pub fn subscribe(
        &self, session: &Subscription<G>, root: &Path, selection: Selection,
        watcher: impl FileWatch<Path, Guard=G>, changed: impl Fn(u64) + Send + 'static,
    ) -> Result<Option<u64>> {
        let mut current = session.current.lock().unwrap();
        if selection.serial <= current.0 { return Ok(None); }
        session.armed.store(0, Ordering::Release);
        *current = (selection.serial, None);
        let Some(name) = selection.name else { return Ok(None) };
        let file = selection.file.ok_or("PLUGIN_NAME")?;
        if !file.strip_suffix(".jsonc").is_some_and(valid) { return Err("PLUGIN_NAME"); }
        let dir = package(root, &name)?;
        if !metadata(&dir.join("index.html"))?.is_file() { return Err("PLUGIN_MISSING"); }
        let key = dir.join(&file);
        let mut sources = self.sources.lock().unwrap();
        sources.retain(|_, weak| weak.strong_count() > 0);
        let source = match sources.get(&key).and_then(Weak::upgrade) {
            Some(source) => source,
            None => {
                if sources.len() >= 32 { return Err("PLUGIN_LIMIT"); }
                let id = self.next.fetch_add(1, Ordering::Relaxed);
                let target = PathBuf::from(&file);
                let (tx, rx) = mpsc::sync_channel(1);
                // Watch the parent so atomic rename, deletion and recreation all work.
                let guard = watcher.watch(&dir, WatchScope::Directory, move |path| {
                    if path.is_none_or(|p| p == target) {
                        let _ = tx.try_send(());
                    }
                }).map_err(|_| "PLUGIN_WATCH")?;
                std::thread::Builder::new().name("plugin-change".into()).spawn(move || {
                    while rx.recv().is_ok() {
                        std::thread::sleep(Duration::from_millis(125));
                        let _ = rx.try_recv();
                        changed(id);
                    }
                }).map_err(|_| "PLUGIN_WATCH")?;
                let source = Arc::new(Source { id, root: root.into(), name, file, _guard: guard });
                sources.insert(key, Arc::downgrade(&source));
                source
            }
        };
        let id = source.id;
        current.1 = Some(source);
        Ok(Some(id))
    }
}
