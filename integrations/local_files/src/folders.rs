use super::{Deserialize, Path, PathBuf, Result, Serialize, fs};

#[derive(Deserialize)]
pub struct FolderQuery {
    path: Option<PathBuf>,
    #[serde(default)]
    offset: usize,
    #[serde(default)]
    include_files: bool,
}

#[derive(Serialize)]
pub struct FolderPage {
    current: Option<(PathBuf, String)>,
    parent: Option<PathBuf>,
    entries: Vec<(PathBuf, String)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    files: Vec<(PathBuf, String)>,
    more: bool,
}

fn entry(path: PathBuf) -> (PathBuf, String) {
    let name = path.file_name().unwrap_or(path.as_os_str()).to_string_lossy().into_owned();
    (path, name)
}

/// Best-effort Desktop directory for Windows, macOS, and Linux, falling back to the user's home folder.
pub fn desktop_dir() -> Option<PathBuf> {
    let home = std::env::home_dir().filter(|p| local(p))?;

    #[cfg(target_os = "linux")]
    {
        if let Some(xdg) = std::env::var_os("XDG_DESKTOP_DIR").map(PathBuf::from)
            && local(&xdg)
            && xdg.is_dir()
        {
            return Some(xdg);
        }
        let cfg = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".config"))
            .join("user-dirs.dirs");
        if let Ok(text) = fs::read_to_string(cfg) {
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("XDG_DESKTOP_DIR=") {
                    let unquoted = rest.trim().trim_matches('"');
                    let candidate = if let Some(rel) = unquoted.strip_prefix("$HOME/") {
                        home.join(rel)
                    } else if unquoted == "$HOME" {
                        home.clone()
                    } else {
                        PathBuf::from(unquoted)
                    };
                    if local(&candidate) && candidate.is_dir() {
                        return Some(candidate);
                    }
                }
            }
        }
    }

    let desktop = home.join("Desktop");
    if desktop.is_dir() {
        return Some(desktop);
    }

    #[cfg(windows)]
    {
        // Windows 11 with OneDrive Known Folder Move redirects Desktop under OneDrive.
        for key in ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"] {
            if let Some(od) = std::env::var_os(key) {
                let candidate = PathBuf::from(od).join("Desktop");
                if local(&candidate) && candidate.is_dir() {
                    return Some(candidate);
                }
            }
        }
    }

    Some(home)
}

pub(crate) fn local(path: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        if !matches!(path.components().next(), Some(Component::Prefix(p)) if matches!(p.kind(), Prefix::Disk(_))) {
            return false;
        }
    }
    path.is_absolute() && !path.components().any(|c| c == std::path::Component::ParentDir)
}

pub fn folders(query: FolderQuery) -> Result<FolderPage> {
    const PAGE: usize = 100;
    let Some(path) = query.path else {
        let mut entries: Vec<_> = std::env::home_dir().filter(|p| local(p)).into_iter().map(entry).collect();
        #[cfg(windows)]
        for letter in b'A'..=b'Z' {
            let root = PathBuf::from(format!("{}:\\", letter as char));
            if root.is_dir() { entries.push(entry(root)); }
        }
        #[cfg(not(windows))]
        entries.push(entry(PathBuf::from("/")));
        return Ok(FolderPage { current: None, parent: None, entries, files: Vec::new(), more: false });
    };
    if !local(&path) { return Err("PATH"); }
    let mut dirs = Vec::new();
    let mut files = Vec::new();
    for item in fs::read_dir(&path).map_err(|_| "READ")?.filter_map(|item| item.ok()) {
        if item.file_name().to_str().is_none() {
            continue;
        }
        let Ok(ft) = item.file_type() else { continue };
        if ft.is_dir() {
            dirs.push(entry(item.path()));
        } else if query.include_files && ft.is_file() {
            files.push(entry(item.path()));
        }
    }
    dirs.sort_by_cached_key(|(_, name)| name.to_lowercase());
    files.sort_by_cached_key(|(_, name)| name.to_lowercase());

    let total = dirs.len() + files.len();
    let start = query.offset.min(total);
    let end = (start + PAGE).min(total);
    let more = end < total;

    let dir_start = start.min(dirs.len());
    let dir_end = end.min(dirs.len());
    let page_dirs = dirs[dir_start..dir_end].to_vec();

    let file_start = start.saturating_sub(dirs.len()).min(files.len());
    let file_end = end.saturating_sub(dirs.len()).min(files.len());
    let page_files = files[file_start..file_end].to_vec();

    Ok(FolderPage {
        parent: path.parent().map(Path::to_owned),
        current: Some(entry(path)),
        entries: page_dirs,
        files: page_files,
        more,
    })
}

fn valid_entry_name(name: &str) -> bool {
    !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', '\0'])
        && !name.chars().any(|c| c.is_control())
}

#[derive(Deserialize)]
pub struct RenameArgs {
    path: PathBuf,
    new_name: String,
}

pub fn rename_entry(args: RenameArgs) -> Result<PathBuf> {
    let new_name = args.new_name.trim();
    if !local(&args.path) || !valid_entry_name(new_name) {
        return Err("PATH");
    }
    let parent = args.path.parent().ok_or("PATH")?;
    let target = parent.join(new_name);
    if target == args.path {
        return Ok(target);
    }
    if target.try_exists().map_err(|_| "READ")? {
        return Err("EXISTS");
    }
    fs::rename(&args.path, &target).map_err(|_| "WRITE")?;
    Ok(target)
}

#[derive(Deserialize)]
pub struct DeleteArgs {
    path: PathBuf,
}

pub fn delete_entry(args: DeleteArgs) -> Result<()> {
    if !local(&args.path) || args.path.parent().is_none() {
        return Err("PATH");
    }
    let meta = fs::symlink_metadata(&args.path).map_err(|_| "READ")?;
    if meta.is_dir() {
        fs::remove_dir_all(&args.path).map_err(|_| "WRITE")?;
    } else {
        fs::remove_file(&args.path).map_err(|_| "WRITE")?;
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct PasteArgs {
    source: PathBuf,
    dest_dir: PathBuf,
    #[serde(default)]
    cut: bool,
}

fn unique_dest(dest_dir: &Path, source: &Path) -> Result<PathBuf> {
    let name = source.file_name().ok_or("PATH")?;
    let initial = dest_dir.join(name);
    if !initial.try_exists().map_err(|_| "READ")? {
        return Ok(initial);
    }
    let is_dir = source.is_dir();
    let stem = if is_dir {
        name.to_string_lossy().into_owned()
    } else {
        source.file_stem().unwrap_or(name).to_string_lossy().into_owned()
    };
    let ext = if is_dir {
        String::new()
    } else {
        source
            .extension()
            .map(|e| format!(".{}", e.to_string_lossy()))
            .unwrap_or_default()
    };
    for n in 2..=1000 {
        let candidate = dest_dir.join(format!("{stem} ({n}){ext}"));
        if !candidate.try_exists().map_err(|_| "READ")? {
            return Ok(candidate);
        }
    }
    Err("EXISTS")
}

fn copy_dir_all(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let to = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_all(&entry.path(), &to)?;
        } else {
            fs::copy(entry.path(), &to)?;
        }
    }
    Ok(())
}

pub fn paste_entry(args: PasteArgs) -> Result<PathBuf> {
    if !local(&args.source) || !local(&args.dest_dir) || args.source.parent().is_none() {
        return Err("PATH");
    }
    if !args.dest_dir.is_dir() {
        return Err("PATH");
    }
    let meta = fs::symlink_metadata(&args.source).map_err(|_| "READ")?;
    if meta.is_dir() && args.dest_dir.starts_with(&args.source) {
        return Err("CYCLE");
    }
    if args.cut && args.source.parent() == Some(args.dest_dir.as_path()) {
        return Ok(args.source);
    }
    let target = unique_dest(&args.dest_dir, &args.source)?;
    if args.cut {
        if fs::rename(&args.source, &target).is_ok() {
            return Ok(target);
        }
        if meta.is_dir() {
            copy_dir_all(&args.source, &target).map_err(|_| "WRITE")?;
            fs::remove_dir_all(&args.source).map_err(|_| "WRITE")?;
        } else {
            fs::copy(&args.source, &target).map_err(|_| "WRITE")?;
            fs::remove_file(&args.source).map_err(|_| "WRITE")?;
        }
        return Ok(target);
    }
    if meta.is_dir() {
        copy_dir_all(&args.source, &target).map_err(|_| "WRITE")?;
    } else {
        fs::copy(&args.source, &target).map_err(|_| "WRITE")?;
    }
    Ok(target)
}

#[test]
fn entry_ops_rename_copy_cut_and_delete() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("hello.txt");
    fs::write(&file, "hi").unwrap();

    let renamed = rename_entry(RenameArgs { path: file, new_name: "world.txt".into() }).unwrap();
    assert_eq!(renamed.file_name().unwrap(), "world.txt");
    assert_eq!(fs::read_to_string(&renamed).unwrap(), "hi");

    let copied = paste_entry(PasteArgs { source: renamed.clone(), dest_dir: dir.path().into(), cut: false }).unwrap();
    assert_eq!(copied.file_name().unwrap(), "world (2).txt");
    assert_eq!(fs::read_to_string(&copied).unwrap(), "hi");

    let sub = dir.path().join("sub");
    fs::create_dir(&sub).unwrap();
    let moved = paste_entry(PasteArgs { source: copied.clone(), dest_dir: sub.clone(), cut: true }).unwrap();
    assert!(!copied.exists());
    assert_eq!(moved, sub.join("world (2).txt"));

    assert_eq!(paste_entry(PasteArgs { source: sub.clone(), dest_dir: sub.clone(), cut: false }).unwrap_err(), "CYCLE");

    delete_entry(DeleteArgs { path: sub.clone() }).unwrap();
    assert!(!sub.exists());
}

#[test]
fn browse_only_directories_in_bounded_pages() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("file"), "x").unwrap();
    for i in 0..101 { fs::create_dir(dir.path().join(i.to_string())).unwrap(); }
    let page = |offset| folders(FolderQuery { path: Some(dir.path().into()), offset, include_files: false }).unwrap();
    assert!(page(0).more);
    assert!(page(0).files.is_empty());
    assert_eq!(page(100).entries.len(), 1);

    let with_files = folders(FolderQuery { path: Some(dir.path().into()), offset: 100, include_files: true }).unwrap();
    assert_eq!(with_files.entries.len(), 1);
    assert_eq!(with_files.files.len(), 1);
    assert_eq!(with_files.files[0].1, "file");

    assert!(!local(Path::new("../folder")));
    #[cfg(windows)]
    assert!(!local(Path::new(r"\\server\share")));
}
