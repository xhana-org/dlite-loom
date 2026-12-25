//! The plugins the app comes with. Installed, they are the user's like any other.
use super::{Result, Shelf, manifest};
use std::collections::BTreeSet;
use std::fs;

const FILES: [(&str, [(&str, &str); 3]); 1] = [("next-task", [
    ("index.html", include_str!("../bundled/next-task/index.html")),
    ("data.jsonc", include_str!("../bundled/next-task/data.jsonc")),
    (manifest::FILE, include_str!("../bundled/next-task/plugin.toml")),
])];

/// Puts each bundled plugin not in `given` in its place, unless a folder has its name, and adds it to `given`: one
/// the user deleted stays deleted. What the app itself wrote needs no telling: `known` hears its name before
/// the folder shows.
pub fn install(shelf: &Shelf, given: &mut BTreeSet<String>, known: impl Fn(&str) -> Result<()>) -> Result<()> {
    for (name, files) in FILES {
        if given.contains(name) { continue; }
        if !shelf.removed(name) {
            given.insert(name.to_owned());
            continue;
        }
        // No plugin's name has a dot: a folder half written is none.
        let staged = shelf.root().join(format!("{name}.new"));
        fs::create_dir_all(&staged).map_err(|_| "PLUGIN_WRITE")?;
        for (file, text) in files { fs::write(staged.join(file), text).map_err(|_| "PLUGIN_WRITE")?; }
        known(name)?;
        fs::rename(&staged, shelf.root().join(name)).map_err(|_| "PLUGIN_WRITE")?;
        given.insert(name.to_owned());
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn installs_each_once_known_and_leaves_what_the_user_did() {
    use std::cell::RefCell;
    let desk = super::tests::Desk::new();
    let known = RefCell::new(Vec::new());
    let go = |given: &mut BTreeSet<String>| install(&desk.shelf, given, |name| { known.borrow_mut().push(name.to_owned()); Ok(()) }).unwrap();
    let mut given = BTreeSet::new();
    go(&mut given);
    assert!(given.contains("next-task"));
    assert_eq!((desk.shelf.names(), known.take()), (vec!["next-task".to_owned()], vec!["next-task".to_owned()]));
    // A folder of the user's by that name stays as it is, and unknown.
    go(&mut BTreeSet::new());
    assert!(known.borrow().is_empty());
    // Nor does one they deleted come back.
    fs::remove_dir_all(desk.shelf.root().join("next-task")).unwrap();
    go(&mut given);
    assert!(desk.shelf.removed("next-task"));
}
