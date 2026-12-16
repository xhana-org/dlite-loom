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

fn local(path: &Path) -> bool {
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
