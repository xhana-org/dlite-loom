//! Against a toy language whose lines say `def X`, `ref X`, `impl X`, `import spec` or `local X`, through the
//! contracts alone: what is checked is the ranking and the index, not any real language.
use super::*;
use loom_contract::FileSymbols;
use std::{fs, sync::atomic::{AtomicU64, Ordering}};

#[derive(Default)]
struct Toy {
    generation: AtomicU64,
}

impl CodeSyntax<Path> for Toy {
    type Text = String;
    type Tags = Vec<Tag<String>>;
    type Imports = Vec<String>;
    type Names = Vec<String>;
    fn navigable(&self, path: &Path) -> bool { path.extension().is_some_and(|e| e == "t") }
    fn language(&self, path: &Path) -> Option<String> { self.navigable(path).then(|| "toy".into()) }
    fn symbols(&self, _: &Path, text: &str) -> Option<FileSymbols<Vec<Tag<String>>, Vec<String>>> {
        assert!(!text.contains("boom"), "an adapter that panics");
        let (mut tags, mut imports) = (Vec::new(), Vec::new());
        for (line, row) in text.lines().enumerate() {
            let Some((word, name)) = row.trim().split_once(' ') else { continue };
            let role = match word { "def" => TagRole::Definition, "ref" => TagRole::Reference, "impl" => TagRole::Implementation,
                "import" => { imports.push(name.to_owned()); continue } _ => continue };
            let column = row.find(name).unwrap() as u32;
            // `def X ... end` spans to the line `end`.
            let end = text.lines().enumerate().skip(line).find(|(_, r)| r.trim() == "end").map_or(line, |(n, _)| n) as u32;
            let end = if role == TagRole::Reference { line as u32 } else { end };
            tags.push(Tag { role, kind: word.to_owned(), name: name.to_owned(), at: Point { line: line as u32, column }, end });
        }
        Some(FileSymbols { tags, imports })
    }
    fn local_definition(&self, _: &Path, text: &str, at: Point) -> Option<Point> {
        let rows: Vec<&str> = text.lines().collect();
        let (name, _) = answer::word_at(rows.get(at.line as usize)?, at.column)?;
        (0..at.line as usize).rev().find(|&l| rows[l].trim() == format!("local {name}"))
            .map(|l| Point { line: l as u32, column: rows[l].find(&name).unwrap() as u32 })
    }
    fn index_names(&self, _: &Path) -> Vec<String> { vec!["index".into()] }
    fn generation(&self) -> u64 { self.generation.load(Ordering::Relaxed) }
}

struct Disk;

impl SourceFiles<Path> for Disk {
    type Text = String;
    type Paths = Vec<String>;
    fn list(&self, root: &Path) -> Vec<String> {
        fn walk(dir: &Path, root: &Path, out: &mut Vec<String>) {
            for entry in fs::read_dir(dir).unwrap().flatten() {
                let path = entry.path();
                if path.is_dir() { walk(&path, root, out) }
                else { out.push(path.strip_prefix(root).unwrap().to_string_lossy().replace('\\', "/")) }
            }
        }
        let mut out = Vec::new();
        walk(root, root, &mut out);
        out
    }
    fn read(&self, path: &Path) -> Option<String> { fs::read_to_string(path).ok() }
}

/// A watch the test speaks for.
#[derive(Clone, Default)]
struct Ears(Arc<Mutex<Vec<Box<dyn Fn(Option<&Path>) + Send>>>>);

impl FileWatch<Path> for Ears {
    type Guard = ();
    type Error = ();
    fn watch(&self, _: &Path, _: WatchScope, emit: impl Fn(Option<&Path>) + Send + 'static) -> std::result::Result<(), ()> {
        lock(&self.0).push(Box::new(emit));
        Ok(())
    }
}

impl Ears {
    fn hear(&self, path: &str) {
        for emit in lock(&self.0).iter() { emit(Some(Path::new(path))); }
    }
}

fn tree(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, text) in files {
        let path = dir.path().join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    dir
}

fn nav() -> (CodeNav<Toy, Disk, Ears>, Ears, Arc<Toy>) {
    let (toy, ears) = (Arc::new(Toy::default()), Ears::default());
    (CodeNav::new(toy.clone(), Disk, ears.clone()), ears, toy)
}

fn places(found: &Found) -> Vec<(String, u32, Tier)> {
    found.hits.iter().map(|h| (h.file.clone(), h.line + 1, h.tier)).collect()
}

fn name(name: &str, from: Option<&str>) -> Ask {
    Ask::Name { name: name.into(), from: from.map(Into::into) }
}

const STORE: [(&str, &str); 6] = [
    ("app/main.t", "import ../lib/store\nref Store\n"),
    ("lib/store.t", "def Store\nref Store\n"),
    ("old/store.t", "def Store\n"),
    ("app/user.t", "import lib.store\nref Store\n"),
    ("misc/other.t", "ref Store\n"),
    ("lib/memory.t", "import ./store\nimpl Store\n"),
];

#[test]
fn a_definition_the_asking_file_reaches_hides_others_of_the_name() {
    let dir = tree(&STORE);
    let (nav, ..) = nav();
    let root = dir.path();
    let from_main = nav.definition(root, name("Store", Some("app/main.t")), 20).unwrap();
    assert_eq!(places(&from_main), [("lib/store.t".into(), 1, Tier::Imported)], "old/store.t is noise");
    let anywhere = nav.definition(root, name("Store", None), 20).unwrap();
    assert_eq!(places(&anywhere).len(), 2);
    assert!(anywhere.hits.iter().all(|h| h.tier == Tier::Workspace));
    let from_old = nav.definition(root, name("Store", Some("old/store.t")), 20).unwrap();
    assert_eq!(places(&from_old), [("old/store.t".into(), 1, Tier::File)]);
    assert!(nav.definition(root, name("Nothing", None), 20).unwrap().for_agents("def").ends_with("Nothing: none"));
}

#[test]
fn a_local_in_scope_comes_before_anything_by_name() {
    let dir = tree(&[("a.t", "def x\nlocal x\nref x\n  x + 1\n"), ("b.t", "def x\n")]);
    let (nav, ..) = nav();
    let found = nav.definition(dir.path(), Ask::At { file: "a.t".into(), line: 2, column: Some(4) }, 20).unwrap();
    assert_eq!(places(&found), [("a.t".into(), 2, Tier::Local), ("a.t".into(), 1, Tier::File)]);
    // An absolute path in the tree, and a line without a column: the first name on it.
    let file = dir.path().join("a.t").to_string_lossy().into_owned();
    let found = nav.definition(dir.path(), Ask::At { file, line: 3, column: None }, 20).unwrap();
    assert_eq!(found.name, "x");
}

#[test]
fn uses_in_files_importing_the_definition_come_first_then_its_own_file_then_the_rest() {
    let dir = tree(&STORE);
    let (nav, ..) = nav();
    let refs = nav.references(dir.path(), name("Store", Some("app/main.t")), 20).unwrap();
    assert_eq!(places(&refs), [
        ("app/main.t".into(), 2, Tier::Importer),
        ("app/user.t".into(), 2, Tier::Importer),
        ("lib/store.t".into(), 2, Tier::File),
        ("misc/other.t".into(), 1, Tier::Other),
    ]);
    let impls = nav.implementations(dir.path(), name("Store", Some("app/main.t")), 20).unwrap();
    assert_eq!(places(&impls), [("lib/memory.t".into(), 2, Tier::Importer)]);
    let cut = nav.references(dir.path(), name("Store", Some("app/main.t")), 2).unwrap();
    assert_eq!((cut.hits.len(), cut.total), (2, 4));
    let text = cut.for_agents("ref");
    assert!(text.starts_with("ref Store (2 of 4)\n") && text.ends_with("\n... (+2 more, pass -n)"), "{text}");
}

#[test]
fn a_declaration_shows_whole_when_short_and_by_its_head_and_range_when_long() {
    let dir = tree(&[("lib/store.t", "def Short\n  a\nend\ndef Long\n  1\n  2\n  3\n  4\n  5\nend\n// rows\ndef Store\nref x\n")]);
    let (nav, ..) = nav();
    let def = |name: &str| nav.definition(dir.path(), self::name(name, None), 20).unwrap().for_agents("def");
    // One line: the place by line and column, the line alone.
    assert_eq!(def("Store"), "def Store (1)\nlib/store.t:12:5 def workspace\n> 12 def Store");
    // Up to six lines: by its range, all of it.
    assert_eq!(def("Short"), "def Short (1)\nlib/store.t:1-3 def workspace\n> 1 def Short\n  2   a\n  3 end");
    // Longer: by its range, its first four lines.
    assert_eq!(def("Long"), "def Long (1)\nlib/store.t:4-10 def workspace\n> 4 def Long\n  5   1\n  6   2\n  7   3");
    // A reference as before: its line with one around it.
    let refs = nav.references(dir.path(), name("x", None), 20).unwrap().for_agents("ref");
    assert_eq!(refs, "ref x (1)\nlib/store.t:13:5 ref other\n  12 def Store\n> 13 ref x");
}

#[test]
fn what_the_watch_hears_is_read_again_at_the_next_question() {
    let dir = tree(&STORE);
    let (nav, ears, _) = nav();
    let root = dir.path();
    assert_eq!(nav.definition(root, name("Store", Some("app/main.t")), 20).unwrap().hits[0].line, 0);
    fs::write(root.join("lib/store.t"), "\n\ndef Store\n").unwrap();
    ears.hear("lib/store.t");
    assert_eq!(nav.definition(root, name("Store", Some("app/main.t")), 20).unwrap().hits[0].line, 2);
    fs::remove_file(root.join("lib/store.t")).unwrap();
    ears.hear("lib/store.t");
    let after = nav.definition(root, name("Store", Some("app/main.t")), 20).unwrap();
    assert_eq!(places(&after), [("old/store.t".into(), 1, Tier::Workspace)], "gone, and its imports with it");
    // A new file is found by listing again, at most every RELIST.
    std::thread::sleep(RELIST);
    fs::write(root.join("lib/store.t"), "def Store\n").unwrap();
    ears.hear("lib/store.t");
    assert_eq!(places(&nav.definition(root, name("Store", Some("app/main.t")), 20).unwrap())[0].0, "lib/store.t");
}

#[test]
fn a_file_its_adapter_fails_on_leaves_the_rest_of_the_tree_indexed() {
    let dir = tree(&[("bad.t", "boom\ndef Store\n"), ("good.t", "def Store\n")]);
    let (nav, ..) = nav();
    let found = nav.definition(dir.path(), name("Store", None), 20).unwrap();
    assert_eq!(places(&found), [("good.t".into(), 1, Tier::Workspace)]);
}

#[test]
fn other_adapters_make_the_index_be_read_again() {
    let dir = tree(&[("a.t", "def A\n")]);
    let (nav, _, toy) = nav();
    assert_eq!(nav.definition(dir.path(), name("B", None), 20).unwrap().total, 0);
    fs::write(dir.path().join("b.t"), "def B\n").unwrap();
    toy.generation.fetch_add(1, Ordering::Relaxed);
    assert_eq!(nav.definition(dir.path(), name("B", None), 20).unwrap().total, 1, "unheard, but read anew");
}

#[test]
fn a_folder_inside_a_repository_is_indexed_as_the_repository() {
    let dir = tree(&[(".git/HEAD", "ref: x\n"), ("app/src/a.t", "def A\n")]);
    let root = dir.path();
    assert_eq!(tree_root(&root.join("app/src")), root);
    let bare = tree(&[("a.t", "")]);
    assert_eq!(tree_root(bare.path()), bare.path(), "no repository: the folder itself");
}

#[test]
fn an_agent_s_target_is_a_place_when_its_file_is_in_the_tree() {
    let dir = tree(&[("src/a.t", "def A\n")]);
    let root = dir.path();
    assert!(matches!(Ask::read(root, "src/a.t:3:7", None), Ask::At { line: 2, column: Some(6), .. }));
    assert!(matches!(Ask::read(root, "src/a.t:3", None), Ask::At { line: 2, column: None, .. }));
    assert!(matches!(Ask::read(root, "Store", Some("src/a.t")), Ask::Name { from: Some(_), .. }));
    assert!(matches!(Ask::read(root, "missing.t:3", None), Ask::Name { .. }));
    assert_eq!(answer::word_at("  let café_1 = x;", 7), Some(("café_1".into(), 6)));
    assert_eq!(answer::word_at("foo(", 3), Some(("foo".into(), 0)), "just after a name");
}

#[test]
fn a_file_no_adapter_reads_is_unsupported_not_empty() {
    let dir = tree(&[("notes.md", "def Store\n"), ("a.t", "def Store\n")]);
    let (nav, ..) = nav();
    let asked = nav.definition(dir.path(), Ask::At { file: "notes.md".into(), line: 0, column: Some(4) }, 20);
    assert_eq!(asked.err(), Some("UNSUPPORTED"));
    assert_eq!(nav.definition(dir.path(), name("Store", None), 20).unwrap().total, 1, "a name is still found in what is read");
}
