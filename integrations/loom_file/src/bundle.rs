use std::{
    collections::HashSet,
    fs::{self, File},
    io::Write,
    path::{Component, PathBuf},
};

pub fn write_bundle(files: Vec<loom_contract::BundleFile<PathBuf, Vec<u8>>>) -> Result<Option<PathBuf>, &'static str> {
    let Some(parent) = rfd::FileDialog::new().pick_folder() else {
        return Ok(None);
    };
    let root = tempfile::Builder::new()
        .prefix("loom-skills-")
        .tempdir_in(&parent)
        .map_err(|_| "FOLDER")?;
    let mut dirs = HashSet::new();
    for loom_contract::BundleFile { relative: path, bytes } in files {
        let mut target = root.path().to_path_buf();
        let mut components = path.components().peekable();
        while let Some(part) = components.next() {
            let Component::Normal(name) = part else {
                return Err("PATH");
            };
            target.push(name);
            if components.peek().is_some() {
                if dirs.insert(target.clone()) {
                    fs::create_dir(&target).map_err(|_| "FOLDER")?;
                } else if !fs::symlink_metadata(&target)
                    .is_ok_and(|meta| meta.is_dir() && !meta.is_symlink())
                {
                    return Err("FOLDER");
                }
            }
        }
        let mut file = File::create_new(target).map_err(|_| "WRITE")?;
        file.write_all(&bytes)
            .and_then(|_| file.sync_all())
            .map_err(|_| "WRITE")?;
    }
    Ok(Some(root.keep()))
}
