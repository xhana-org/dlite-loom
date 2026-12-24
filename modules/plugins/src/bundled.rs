//! The plugins the app comes with. Installed, they are the user's like any other.
use super::{Approval, Result, metadata, package};
use std::collections::BTreeSet;
use std::fs;
use std::path::Path;

const FILES: [(&str, [(&str, &str); 3]); 1] = [("next-task", [
    ("index.html", include_str!("../bundled/next-task/index.html")),
    (package::DATA, include_str!("../bundled/next-task/data.jsonc")),
    (package::GUIDE, include_str!("../bundled/next-task/plugin.toml")),
])];

/// Puts each bundled plugin not in `given` in `root`, unless a folder has its name, and adds it to `given`: one
/// the user deleted stays deleted. What the app itself wrote needs no asking: `approve` keeps it as approved,
/// before the folder shows.
pub fn install(root: &Path, given: &mut BTreeSet<String>, approve: impl Fn(&str, &Approval) -> Result<()>) -> Result<()> {
    for (name, files) in FILES {
        if given.contains(name) { continue; }
        if !matches!(metadata(&root.join(name)), Err("PLUGIN_MISSING")) {
            given.insert(name.to_owned());
            continue;
        }
        // No plugin's name has a dot: a folder half written is none.
        let staged = format!("{name}.new");
        let dir = root.join(&staged);
        fs::create_dir_all(&dir).map_err(|_| "PLUGIN_WRITE")?;
        for (file, text) in files { fs::write(dir.join(file), text).map_err(|_| "PLUGIN_WRITE")?; }
        approve(name, &package::inspect_dir(dir.clone())?.approval)?;
        fs::rename(&dir, root.join(name)).map_err(|_| "PLUGIN_WRITE")?;
        given.insert(name.to_owned());
    }
    Ok(())
}

#[cfg(test)]
#[test]
fn installs_each_once_approved_and_leaves_what_the_user_did() {
    use std::cell::RefCell;
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path().join("plugins");
    let kept = RefCell::new(None);
    let go = |given: &mut BTreeSet<String>| install(&root, given, |_, approval| { *kept.borrow_mut() = Some(approval.clone()); Ok(()) }).unwrap();
    let mut given = BTreeSet::new();
    go(&mut given);
    assert!(given.contains("next-task"));
    assert_eq!(super::list(&root).unwrap().names, ["next-task"]);
    let kept_now = kept.borrow().clone();
    let guides = super::guides(&root, |_| kept_now.as_ref());
    assert!(guides[0].approved && matches!(&guides[0].values, Some(super::Values::Seat(form)) if form.contains("\"tasks\": []")));
    assert!(!package::inspect(&root, "next-task").unwrap().unapproved(kept_now.as_ref()));
    // The user's own edit stays, and asks like any other.
    fs::write(root.join("next-task").join(package::DATA), "{}").unwrap();
    kept.replace(None);
    go(&mut BTreeSet::new());
    assert!(kept.borrow().is_none());
    assert!(!super::guides(&root, |_| kept_now.as_ref())[0].approved, "the whole form is words agents follow");
    // Nor does one they deleted come back.
    fs::remove_dir_all(root.join("next-task")).unwrap();
    go(&mut given);
    assert!(super::removed(&root, "next-task"));
}
