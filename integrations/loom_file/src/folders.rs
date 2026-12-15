use super::{Deserialize, Path, PathBuf, Result, Serialize, fs};

#[derive(Deserialize)]
pub struct FolderQuery {
    path: Option<PathBuf>,
    #[serde(default)]
    offset: usize,
}

#[derive(Serialize)]
pub struct FolderPage {
    current: Option<(PathBuf, String)>,
    parent: Option<PathBuf>,
    entries: Vec<(PathBuf, String)>,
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
        return Ok(FolderPage { current: None, parent: None, entries, more: false });
    };
    if !local(&path) { return Err("PATH"); }
    let mut entries: Vec<_> = fs::read_dir(&path).map_err(|_| "READ")?
        .filter_map(|item| item.ok())
        .filter(|item| item.file_type().is_ok_and(|t| t.is_dir()) && item.file_name().to_str().is_some())
        .skip(query.offset).take(PAGE + 1).map(|item| entry(item.path())).collect();
    let more = entries.len() > PAGE;
    entries.truncate(PAGE);
    entries.sort_by_cached_key(|(_, name)| name.to_lowercase());
    Ok(FolderPage { parent: path.parent().map(Path::to_owned), current: Some(entry(path)), entries, more })
}

#[test]
fn browse_only_directories_in_bounded_pages() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join("file"), "x").unwrap();
    for i in 0..101 { fs::create_dir(dir.path().join(i.to_string())).unwrap(); }
    let page = |offset| folders(FolderQuery { path: Some(dir.path().into()), offset }).unwrap();
    assert!(page(0).more);
    assert_eq!(page(100).entries.len(), 1);
    assert!(!local(Path::new("../folder")));
    #[cfg(windows)]
    assert!(!local(Path::new(r"\\server\share")));
}
