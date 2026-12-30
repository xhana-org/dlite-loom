//! The source files of a folder tree for reading symbols: what its ignore files leave, as text.
use loom_contract::SourceFiles;
use std::path::Path;

/// Files a tree gives at most.
const MOST: usize = 100_000;

pub struct SourceTree;

impl SourceFiles<Path> for SourceTree {
    type Text = String;
    type Paths = Vec<String>;

    fn list(&self, root: &Path) -> Vec<String> {
        crate::search::build_walker(root, true).build().flatten()
            .filter(|entry| entry.file_type().is_some_and(|kind| kind.is_file()))
            .filter_map(|entry| entry.path().strip_prefix(root).ok().map(|rel| rel.to_string_lossy().replace('\\', "/")))
            .take(MOST)
            .collect()
    }

    fn read(&self, path: &Path) -> Option<String> {
        crate::search::read_text_file(path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_tree_gives_what_its_ignore_files_leave_relative_with_slashes() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join("src/deep")).unwrap();
        std::fs::create_dir_all(root.join("target")).unwrap();
        std::fs::write(root.join(".gitignore"), "target/\n").unwrap();
        std::fs::write(root.join("src/deep/a.rs"), "fn a() {}").unwrap();
        std::fs::write(root.join("target/b.rs"), "fn b() {}").unwrap();
        std::fs::write(root.join("bin.dat"), [0u8, 1, 2]).unwrap();
        let mut files = SourceTree.list(root);
        files.sort();
        assert_eq!(files, [".gitignore", "bin.dat", "src/deep/a.rs"]);
        assert_eq!(SourceTree.read(&root.join("src/deep/a.rs")).as_deref(), Some("fn a() {}"));
        assert_eq!(SourceTree.read(&root.join("bin.dat")), None, "binary");
    }
}
