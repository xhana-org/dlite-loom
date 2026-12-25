//! Which plugins are installed and what they say: the folders are the one word on it. The user adds, edits
//! and deletes them by hand.
use super::{Shelf, VIEW};
use loom_contract::{FileWatch, Span, WatchScope};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::mpsc;
use std::time::Duration;

type Result<T> = std::result::Result<T, &'static str>;

/// What agents and the scripts go by, of each plugin: its manifest and the forms of its copies. The data
/// of a plugin changes all the time, and its followers hear of that on their own.
fn standing(shelf: &Shelf) -> BTreeMap<String, String> {
    shelf.names().into_iter().map(|name| {
        let dir = shelf.root().join(&name);
        let mut says = std::fs::read_to_string(dir.join(super::manifest::FILE)).unwrap_or_default();
        says.push(if dir.join(VIEW).is_file() { 'v' } else { '-' });
        match shelf.manifest(&name) {
            Ok(manifest) => for data in manifest.data.iter().filter(|d| d.per != Span::All) { says.push_str(&shelf.form(&name, &data.file)); },
            Err(why) => says.push_str(why),
        }
        (name, says)
    }).collect()
}

/// Calls `changed` each time a plugin has come, gone or says otherwise, until the answer is dropped.
pub fn watch_folders<G>(shelf: &Shelf, watcher: impl FileWatch<Path, Guard = G>, changed: impl Fn() + Send + 'static) -> Result<G> {
    let root = shelf.root();
    std::fs::create_dir_all(root).map_err(|_| "PLUGIN_WATCH")?;
    let (tx, rx) = mpsc::sync_channel(1);
    let mut known = standing(shelf);
    // The whole tree: a watch tells of files, and a folder put in whole is told of by those in it.
    let guard = watcher.watch(root, WatchScope::Tree, move |_| { let _ = tx.try_send(()); }).map_err(|_| "PLUGIN_WATCH")?;
    let shelf = shelf.clone();
    std::thread::Builder::new().name("plugin-folders".into()).spawn(move || {
        while rx.recv().is_ok() {
            std::thread::sleep(Duration::from_millis(250));
            let _ = rx.try_recv();
            let now = standing(&shelf);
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
fn tells_of_plugins_that_come_go_or_say_otherwise_and_not_of_their_data() {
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
    let desk = super::tests::Desk::new();
    let shelf = &desk.shelf;
    let (fake, (tx, rx)) = (Fake::default(), mpsc::channel());
    watch_folders(shelf, fake.clone(), move || { let _ = tx.send(()); }).unwrap();
    let event = || super::lock(&fake.0).as_ref().unwrap()(None);
    let told = |wait| rx.recv_timeout(Duration::from_millis(wait)).is_ok();
    assert!(shelf.removed("cpu"));
    assert!(!shelf.removed("../cpu"), "no plugin's name: it says nothing of a folder");
    desk.write("cpu", "plugin.toml", r#"{ "data": [{ "file": "form.jsonc", "per": "session" }, { "file": "data.json" }] }"#);
    event();
    assert!(told(5000));
    assert!(!shelf.removed("cpu"));
    desk.write("cpu", "data.json", "{}");
    event();
    assert!(!told(600), "its data changed");
    for (file, text) in [("form.jsonc", "// new"), ("index.html", "<p>"), ("plugin.toml", "{}")] {
        desk.write("cpu", file, text);
        event();
        assert!(told(5000), "{file}");
    }
    fs::remove_dir_all(shelf.root().join("cpu")).unwrap();
    event();
    assert!(told(5000));
    assert!(shelf.removed("cpu"));
}
