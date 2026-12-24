//! Which plugins are installed: the folders are the one word on it. The user adds and deletes them by hand.
use super::{Result, package};
use loom_contract::{FileWatch, WatchScope, is_node_id};
use std::collections::BTreeSet;
use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;

/// Whether plugin `name` has no folder. One that cannot be looked at is not taken for deleted.
pub fn removed(root: &Path, name: &str) -> bool {
    package(root, name) == Err("PLUGIN_MISSING")
}

fn installed(root: &Path) -> BTreeSet<String> {
    let names = std::fs::read_dir(root).into_iter().flatten().flatten().filter_map(|entry| entry.file_name().into_string().ok());
    names.filter(|name| is_node_id(name) && !removed(root, name)).collect()
}

/// Calls `changed` each time a plugin's folder has come or gone, until the answer is dropped.
pub fn watch_folders<G>(root: &Path, watcher: impl FileWatch<Path, Guard = G>, changed: impl Fn() + Send + 'static) -> Result<G> {
    std::fs::create_dir_all(root).map_err(|_| "PLUGIN_WATCH")?;
    let (tx, rx) = mpsc::sync_channel(1);
    let mut known = installed(root);
    // The whole tree: a watch tells of files, and a folder put in whole is told of by those in it.
    let guard = watcher.watch(root, WatchScope::Tree, move |_| { let _ = tx.try_send(()); }).map_err(|_| "PLUGIN_WATCH")?;
    let root = root.to_path_buf();
    std::thread::Builder::new().name("plugin-folders".into()).spawn(move || {
        while rx.recv().is_ok() {
            std::thread::sleep(Duration::from_millis(250));
            let _ = rx.try_recv();
            let now = installed(&root);
            if now != known {
                known = now;
                changed();
            }
        }
    }).map_err(|_| "PLUGIN_WATCH")?;
    Ok(guard)
}

#[cfg(test)]
#[test]
fn tells_of_folders_that_come_and_go_and_of_nothing_else() {
    use std::fs;
    use std::sync::{Arc, Mutex};
    type Emit = Box<dyn Fn(Option<&Path>) + Send>;
    #[derive(Clone, Default)]
    struct Fake(Arc<Mutex<Option<Emit>>>);
    impl FileWatch<Path> for Fake {
        type Guard = ();
        type Error = ();
        fn watch(&self, _: &Path, _: WatchScope, emit: impl Fn(Option<&Path>) + Send + 'static) -> std::result::Result<(), ()> {
            *super::lock(&self.0) = Some(Box::new(emit));
            Ok(())
        }
    }
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("plugins");
    let (fake, (tx, rx)) = (Fake::default(), mpsc::channel());
    watch_folders(&root, fake.clone(), move || { let _ = tx.send(()); }).unwrap();
    let event = || super::lock(&fake.0).as_ref().unwrap()(None);
    let told = |wait| rx.recv_timeout(Duration::from_millis(wait)).is_ok();
    assert!(removed(&root, "cpu"));
    assert!(!removed(&root, "../cpu"), "no plugin's name: it says nothing of a folder");
    fs::create_dir(root.join("cpu")).unwrap();
    event();
    assert!(told(5000));
    assert!(!removed(&root, "cpu"));
    fs::write(root.join("cpu/data.jsonc"), "{}").unwrap();
    event();
    assert!(!told(600), "a file in it changed");
    fs::remove_dir_all(root.join("cpu")).unwrap();
    event();
    assert!(told(5000));
    assert!(removed(&root, "cpu"));
}
