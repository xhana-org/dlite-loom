use std::{
    collections::HashSet,
    fs::{self, File},
    io::Write,
    path::{Component, Path, PathBuf},
};

fn write_files_into(
    root: &Path,
    files: Vec<loom_contract::BundleFile<PathBuf, Vec<u8>>>,
) -> Result<(), &'static str> {
    let mut dirs = HashSet::new();
    for loom_contract::BundleFile { relative: path, bytes } in files {
        let mut target = root.to_path_buf();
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
    Ok(())
}

pub fn write_published(
    dir: &Path,
    files: Vec<loom_contract::BundleFile<PathBuf, Vec<u8>>>,
) -> Result<(), &'static str> {
    let parent = dir.parent().ok_or("FOLDER")?;
    fs::create_dir_all(parent).map_err(|_| "FOLDER")?;
    let staging = tempfile::Builder::new()
        .prefix(".loom-pub-")
        .tempdir_in(parent)
        .map_err(|_| "FOLDER")?;
    write_files_into(staging.path(), files)?;
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|_| "WRITE")?;
    }
    let staged = staging.keep();
    fs::rename(&staged, dir).map_err(|_| "WRITE")?;
    Ok(())
}

pub fn remove_preset_files(source: &Path, published: &Path) -> Result<(), &'static str> {
    if source.exists() {
        fs::remove_file(source).map_err(|_| "WRITE")?;
    }
    if published.exists() {
        fs::remove_dir_all(published).map_err(|_| "WRITE")?;
    }
    Ok(())
}

pub fn write_bundle(files: Vec<loom_contract::BundleFile<PathBuf, Vec<u8>>>) -> Result<Option<PathBuf>, &'static str> {
    let Some(parent) = rfd::FileDialog::new().pick_folder() else {
        return Ok(None);
    };
    let root = tempfile::Builder::new()
        .prefix("loom-skills-")
        .tempdir_in(&parent)
        .map_err(|_| "FOLDER")?;
    write_files_into(root.path(), files)?;
    Ok(Some(root.keep()))
}
