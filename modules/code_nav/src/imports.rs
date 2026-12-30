//! Which files an import names, by one rule for every language. A relative path (`./`, `../`) is read from the
//! importing file's folder. Anything else is cut into names (at `/` when it has one, else at `::` and `.`), and
//! the longest run of them that ends a file's path wins: the specifier's tail may be symbols, not files, and its
//! head a package outside the tree. A folder is a file when the adapter names the files that stand for it.

use std::collections::{HashMap, HashSet};

/// One name matching files in more folders than this, nearest first, says nothing.
const AMBIGUOUS: usize = 3;
/// Files one import names at most.
const MOST: usize = 8;

/// The tree's files, found by their names.
#[derive(Default)]
pub(crate) struct Paths {
    /// File name without extension → files.
    by_stem: HashMap<String, Vec<String>>,
    /// Whole file name → files.
    by_name: HashMap<String, Vec<String>>,
    /// Name of the folder a file is in → files.
    by_folder: HashMap<String, Vec<String>>,
}

pub(crate) fn folder(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(dir, _)| dir)
}

fn file_name(path: &str) -> &str {
    path.rsplit_once('/').map_or(path, |(_, name)| name)
}

fn stem(name: &str) -> &str {
    name.rsplit_once('.').filter(|(s, _)| !s.is_empty()).map_or(name, |(s, _)| s)
}

/// How many folders two paths share from the top.
pub(crate) fn nearness(a: &str, b: &str) -> usize {
    folder(a).split('/').zip(folder(b).split('/')).take_while(|(x, y)| x == y && !x.is_empty()).count()
}

impl Paths {
    pub(crate) fn new<'a>(files: impl IntoIterator<Item = &'a String>) -> Self {
        let mut paths = Self::default();
        for file in files {
            let name = file_name(file);
            paths.by_stem.entry(stem(name).to_owned()).or_default().push(file.clone());
            paths.by_name.entry(name.to_owned()).or_default().push(file.clone());
            let dir = folder(file);
            paths.by_folder.entry(file_name(dir).to_owned()).or_default().push(file.clone());
        }
        paths
    }

    /// Files whose path ends in `names`: the last as a file (by name or stem) or as a folder holding an index file.
    fn ending(&self, names: &[&str], index_names: &[String]) -> Vec<String> {
        let Some((last, before)) = names.split_last() else { return Vec::new() };
        let folders_end = |dir: &str, wanted: &[&str]| {
            let parts: Vec<&str> = dir.split('/').filter(|p| !p.is_empty()).collect();
            parts.len() >= wanted.len() && parts[parts.len() - wanted.len()..] == *wanted
        };
        let mut found: Vec<String> = Vec::new();
        for file in self.by_name.get(*last).into_iter().chain(self.by_stem.get(*last)).flatten() {
            if folders_end(folder(file), before) && !found.contains(file) { found.push(file.clone()); }
        }
        let stands = |file: &str| index_names.iter().any(|n| n == "*" || n == stem(file_name(file)));
        for file in self.by_folder.get(*last).into_iter().flatten() {
            if stands(file) && folders_end(folder(file), names) && !found.contains(file) { found.push(file.clone()); }
        }
        found
    }

    /// The files `spec`, written in `importer`, names. `same` says whether a file is in the importer's language.
    pub(crate) fn resolve(&self, importer: &str, spec: &str, index_names: &[String], same: &dyn Fn(&str) -> bool) -> Vec<String> {
        let mut found = if spec.starts_with("./") || spec.starts_with("../") {
            self.relative(importer, spec, index_names)
        } else {
            self.by_suffix(importer, spec, index_names, same)
        };
        found.retain(|f| f != importer);
        found.sort_by_key(|f| (std::cmp::Reverse(nearness(importer, f)), f.clone()));
        found.truncate(MOST);
        found
    }

    fn relative(&self, importer: &str, spec: &str, index_names: &[String]) -> Vec<String> {
        let mut parts: Vec<&str> = folder(importer).split('/').filter(|p| !p.is_empty()).collect();
        for part in spec.split('/') {
            match part {
                "" | "." => {}
                ".." => if parts.pop().is_none() { return Vec::new() },
                name => parts.push(name),
            }
        }
        let target = parts.join("/");
        let (dir, name) = (folder(&target), file_name(&target));
        let mut found: Vec<String> = self.by_name.get(name).into_iter().chain(self.by_stem.get(name)).flatten()
            .filter(|f| folder(f) == dir).cloned().collect();
        let stands = |file: &str| index_names.iter().any(|n| n == "*" || n == stem(file_name(file)));
        found.extend(self.by_folder.get(name).into_iter().flatten().filter(|f| folder(f) == target && stands(f)).cloned());
        found.dedup();
        found
    }

    fn by_suffix(&self, importer: &str, spec: &str, index_names: &[String], same: &dyn Fn(&str) -> bool) -> Vec<String> {
        let names: Vec<&str> = if spec.contains('/') { spec.split('/').collect() } else { spec.split([':', '.']).collect() };
        let names: Vec<&str> = names.into_iter().filter(|n| !n.is_empty() && *n != "." && *n != "..").collect();
        for end in (1..=names.len()).rev() {
            for start in 0..end {
                let mut found = self.ending(&names[start..end], index_names);
                if found.is_empty() { continue; }
                if end - start == 1 {
                    // One name alone: only the importer's language, and only when the nearest are few.
                    found.retain(|f| same(f));
                    let best = found.iter().map(|f| nearness(importer, f)).max().unwrap_or(0);
                    found.retain(|f| nearness(importer, f) == best);
                    let folders: HashSet<&str> = found.iter().map(|f| folder(f)).collect();
                    if found.is_empty() || folders.len() > AMBIGUOUS { continue; }
                }
                return found;
            }
        }
        Vec::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn paths(files: &[&str]) -> (Paths, Vec<String>) {
        let files: Vec<String> = files.iter().map(|f| (*f).to_owned()).collect();
        (Paths::new(&files), files)
    }

    #[test]
    fn a_relative_import_is_read_from_the_importer_s_folder() {
        let (p, _) = paths(&["src/a/b.ts", "src/a/c.ts", "src/util/index.ts", "src/util/x.ts", "src/d.ts"]);
        let index = vec!["index".to_owned()];
        let any = |_: &str| true;
        assert_eq!(p.resolve("src/a/b.ts", "./c", &index, &any), ["src/a/c.ts"]);
        assert_eq!(p.resolve("src/a/b.ts", "../util", &index, &any), ["src/util/index.ts"]);
        assert_eq!(p.resolve("src/a/b.ts", "../d.ts", &index, &any), ["src/d.ts"]);
        assert!(p.resolve("src/a/b.ts", "../../../x", &index, &any).is_empty(), "above the tree");
    }

    #[test]
    fn a_module_path_is_matched_by_the_longest_run_of_names_ending_a_file() {
        let (p, _) = paths(&["src/index/store.rs", "src/index/mod.rs", "src/other/store.rs", "src/lib.rs",
            "app/src/main/java/com/acme/Store.java", "pkg/util/a.go", "pkg/util/b.go", "a/b/__init__.py", "x/y/store.py"]);
        let rs = |f: &str| f.ends_with(".rs");
        let none: Vec<String> = Vec::new();
        assert_eq!(p.resolve("src/lib.rs", "crate::index::store::Store", &["mod".into()], &rs), ["src/index/store.rs"]);
        assert_eq!(p.resolve("src/lib.rs", "crate::index", &["mod".into()], &rs), ["src/index/mod.rs"]);
        assert_eq!(p.resolve("src/x.java", "com.acme.Store", &none, &|f| f.ends_with(".java")), ["app/src/main/java/com/acme/Store.java"]);
        assert_eq!(p.resolve("cmd/main.go", "github.com/u/p/pkg/util", &["*".into()], &|f| f.ends_with(".go")), ["pkg/util/a.go", "pkg/util/b.go"]);
        assert_eq!(p.resolve("main.py", "a.b", &["__init__".into()], &|f| f.ends_with(".py")), ["a/b/__init__.py"]);
        // One name alone: the nearest of the importer's language.
        assert_eq!(p.resolve("src/index/mod.rs", "store", &none, &rs), ["src/index/store.rs"]);
        assert!(p.resolve("main.py", "os.path", &none, &|f| f.ends_with(".py")).is_empty(), "outside the tree");
    }

    #[test]
    fn a_name_with_dots_is_the_file_without_its_last_extension() {
        let (p, _) = paths(&["ui/Foo.tsx", "ui/Foo.css.ts", "ui/Foo.types.ts", "ui/Foo.test.mjs"]);
        let any = |_: &str| true;
        assert_eq!(p.resolve("ui/Bar.tsx", "./Foo.css", &[], &any), ["ui/Foo.css.ts"]);
        assert_eq!(p.resolve("ui/Bar.tsx", "./Foo.types", &[], &any), ["ui/Foo.types.ts"]);
        assert_eq!(p.resolve("ui/Bar.tsx", "./Foo", &[], &any), ["ui/Foo.tsx"]);
        assert_eq!(p.resolve("ui/Bar.tsx", "./Foo.test.mjs", &[], &any), ["ui/Foo.test.mjs"], "written whole");
    }

    #[test]
    fn one_name_in_many_folders_names_nothing() {
        let (p, _) = paths(&["a/util.rs", "b/util.rs", "c/util.rs", "d/util.rs", "e/x/main.rs"]);
        assert!(p.resolve("e/x/main.rs", "util", &[], &|_| true).is_empty());
    }
}
