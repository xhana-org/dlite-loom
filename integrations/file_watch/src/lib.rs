use loom_contract::{FileWatch, WatchScope};
use notify::{EventKind, RecursiveMode, Watcher};
use std::path::Path;

#[derive(Clone, Copy)]
pub struct NativeWatch;

pub type Guard = notify::RecommendedWatcher;

impl FileWatch<Path> for NativeWatch {
    type Guard = Guard;
    type Error = notify::Error;

    fn watch(
        &self,
        dir: &Path,
        scope: WatchScope,
        emit: impl Fn(Option<&Path>) + Send + 'static,
    ) -> Result<Guard, Self::Error> {
        let base = dir.to_owned();
        let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
            let Ok(event) = result else { return emit(None) };
            if event.need_rescan() { return emit(None); }
            if matches!(event.kind, EventKind::Access(_)) { return; }
            for path in &event.paths {
                if let Ok(relative) = path.strip_prefix(&base) {
                    if !relative.as_os_str().is_empty() && !path.is_dir() {
                        emit(Some(relative));
                    }
                }
            }
        })?;
        watcher.watch(dir, match scope {
            WatchScope::Directory => RecursiveMode::NonRecursive,
            WatchScope::Tree => RecursiveMode::Recursive,
        })?;
        Ok(watcher)
    }
}
