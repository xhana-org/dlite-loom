//! Against a toy language whose lines say `def X`, `ref X`, `impl X`, `import spec`, `take X` (a reference in an
//! import statement) or `local X`, through the
//! contracts alone: what is checked is the ranking and the index, not any real language. Its files are `.t` and
//! `.tt`, of one family, and `.u`, of another.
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
    fn navigable(&self, path: &Path) -> bool { path.extension().is_some_and(|e| e == "t" || e == "tt" || e == "u") }
    fn family(&self, path: &Path) -> Option<String> {
        self.navigable(path).then(|| if path.extension().is_some_and(|e| e == "u") { "ufo" } else { "toy" }.into())
    }
    fn symbols(&self, _: &Path, text: &str) -> Option<FileSymbols<Vec<Tag<String>>, Vec<String>>> {
        assert!(!text.contains("boom"), "an adapter that panics");
        let (mut tags, mut imports) = (Vec::new(), Vec::new());
        for (line, row) in text.lines().enumerate() {
            // Words with where they start; each `word name` pair is one tag.
            let words: Vec<(usize, &str)> = row.split(' ').scan(0, |at, w| { let start = *at; *at += w.len() + 1; Some((start, w)) })
                .filter(|(_, w)| !w.is_empty()).collect();
            for pair in words.windows(2) {
                let [(_, word), (column, name)] = [pair[0], pair[1]];
                let role = match word { "def" => TagRole::Definition, "ref" | "take" => TagRole::Reference, "impl" => TagRole::Implementation,
                    "import" => { imports.push(name.to_owned()); continue } _ => continue };
                // `def X ... end` spans to the line `end`.
                let end = text.lines().enumerate().skip(line).find(|(_, r)| r.trim() == "end").map_or(line, |(n, _)| n) as u32;
                let end = if role == TagRole::Reference { line as u32 } else { end };
                let kind = if word == "take" { "import" } else { word };
                tags.push(Tag { role, kind: kind.to_owned(), name: name.to_owned(), at: Point { line: line as u32, column: column as u32 }, end });
            }
        }
        Some(FileSymbols { tags, imports })
    }
    fn local_definition(&self, _: &Path, text: &str, at: Point) -> Option<Point> {
        let rows: Vec<&str> = text.lines().collect();
        let row = rows.get(at.line as usize)?;
        let name = row.get(at.column as usize..)?.split(' ').next()?;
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
fn a_definition_the_asking_file_imports_comes_first_and_its_own_file_hides_the_rest() {
    let dir = tree(&STORE);
    let (nav, ..) = nav();
    let root = dir.path();
    let from_main = nav.definition(root, name("Store", Some("app/main.t")), 20).unwrap();
    assert_eq!(places(&from_main), [("lib/store.t".into(), 1, Tier::Imported), ("old/store.t".into(), 1, Tier::Workspace)]);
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
    // An absolute path in the tree, and a line without a column: the name the index has on it.
    let file = dir.path().join("a.t").to_string_lossy().into_owned();
    let found = nav.definition(dir.path(), Ask::At { file, line: 2, column: None }, 20).unwrap();
    assert_eq!(found.name, "x");
}

#[test]
fn uses_in_files_importing_the_definition_come_first_then_its_own_file_then_the_rest() {
    let dir = tree(&STORE);
    let (nav, ..) = nav();
    let refs = nav.references(dir.path(), name("Store", Some("app/main.t")), 20, true).unwrap();
    assert_eq!(places(&refs), [
        ("app/main.t".into(), 2, Tier::Importer),
        ("app/user.t".into(), 2, Tier::Importer),
        ("lib/store.t".into(), 2, Tier::File),
        ("misc/other.t".into(), 1, Tier::Other),
    ]);
    let impls = nav.implementations(dir.path(), name("Store", Some("app/main.t")), 20).unwrap();
    assert_eq!(places(&impls), [("lib/memory.t".into(), 2, Tier::Importer)]);
    let cut = nav.references(dir.path(), name("Store", Some("app/main.t")), 2, true).unwrap();
    assert_eq!((cut.hits.len(), cut.total), (2, 4));
    let text = cut.for_agents("ref");
    assert!(text.starts_with("ref Store (2 of 4)\n") && text.ends_with("\n... (+2 more, pass -n)"), "{text}");
}

#[test]
fn in_a_tier_uses_come_before_the_imports_that_bring_the_name_in() {
    let dir = tree(&[("lib/store.t", "def Store\n"), ("app/main.t", "import ../lib/store\ntake Store\nref Store\nref Store\n")]);
    let (nav, ..) = nav();
    let refs = nav.references(dir.path(), name("Store", Some("app/main.t")), 20, true).unwrap();
    let kinds: Vec<(u32, &str)> = refs.hits.iter().map(|h| (h.line + 1, h.kind.as_str())).collect();
    assert_eq!(kinds, [(3, "ref"), (4, "ref"), (2, "import")], "kept, but last");
    let cut = nav.references(dir.path(), name("Store", Some("app/main.t")), 2, true).unwrap();
    assert!(cut.hits.iter().all(|h| h.kind != "import") && cut.total == 3);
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
    let refs = nav.references(dir.path(), name("x", None), 20, false).unwrap().for_agents("ref");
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
}

#[test]
fn a_file_no_adapter_reads_is_unsupported_not_empty() {
    let dir = tree(&[("notes.md", "def Store\n"), ("a.t", "def Store\n")]);
    let (nav, ..) = nav();
    let asked = nav.definition(dir.path(), Ask::At { file: "notes.md".into(), line: 0, column: Some(4) }, 20);
    assert_eq!(asked.err(), Some("UNSUPPORTED"));
    assert_eq!(nav.definition(dir.path(), name("Store", None), 20).unwrap().total, 1, "a name is still found in what is read");
}

#[test]
fn references_unlinked_to_the_definitions_are_counted_not_shown_unless_all_are_asked_for() {
    let dir = tree(&STORE);
    let (nav, ..) = nav();
    let refs = |limit, all| nav.references(dir.path(), name("Store", Some("app/main.t")), limit, all).unwrap();
    let screened = refs(20, false);
    assert_eq!(places(&screened), [
        ("app/main.t".into(), 2, Tier::Importer),
        ("app/user.t".into(), 2, Tier::Importer),
        ("lib/store.t".into(), 2, Tier::File),
    ]);
    assert_eq!((screened.total, screened.other), (3, 1));
    assert!(screened.for_agents("ref").ends_with("\n> 2 ref Store\n... (+1 other, pass --all)"), "{}", screened.for_agents("ref"));
    // `-n` only cuts what is shown: the one left out stays out.
    let cut = refs(2, false);
    assert_eq!((cut.hits.len(), cut.total, cut.other), (2, 3, 1));
    assert!(cut.for_agents("ref").ends_with("\n... (+1 more, pass -n; +1 other, pass --all)"), "{}", cut.for_agents("ref"));
    assert!(refs(100, false).hits.iter().all(|h| h.tier != Tier::Other));
    let all = refs(20, true);
    assert_eq!((all.total, all.other, all.hits[3].file.as_str()), (4, 0, "misc/other.t"));
    assert!(!all.for_agents("ref").contains("..."));
}

#[test]
fn a_name_only_another_family_uses_shows_its_uses_there() {
    let dir = tree(&[("core/f.t", "def F\n"), ("ffi/a.u", "ref F\n"), ("ffi/b.u", "ref F\n")]);
    let (nav, ..) = nav();
    let refs = nav.references(dir.path(), name("F", Some("core/f.t")), 20, false).unwrap();
    assert_eq!(places(&refs), [("ffi/a.u".into(), 1, Tier::Other), ("ffi/b.u".into(), 1, Tier::Other)]);
    assert_eq!(refs.other, 0);
    // Uses in the family come before: the others are left out.
    let dir = tree(&[("core/f.t", "def F\n"), ("core/g.tt", "ref F\n"), ("ffi/a.u", "ref F\n")]);
    let refs = nav.references(dir.path(), name("F", Some("core/f.t")), 20, false).unwrap();
    assert_eq!((places(&refs), refs.other), (vec![("core/g.tt".into(), 1, Tier::Other)], 1));
}

#[test]
fn a_definition_of_another_family_neither_answers_nor_ranks_the_references() {
    let dir = tree(&[
        ("app/main.t", "import ../lib/store\nref Store\n"),
        ("lib/store.t", "def Store\n"),
        ("web/store.u", "def Store\n"),
        ("web/view.u", "import ./store\nref Store\n"),
    ]);
    let (nav, ..) = nav();
    let defs = nav.definition(dir.path(), name("Store", Some("app/main.t")), 20).unwrap();
    assert_eq!(places(&defs), [("lib/store.t".into(), 1, Tier::Imported)]);
    // web/view.u imports web/store.u, a definition app/main.t does not reach: it is no importer of this Store.
    let refs = nav.references(dir.path(), name("Store", Some("app/main.t")), 20, true).unwrap();
    assert_eq!(places(&refs), [("app/main.t".into(), 2, Tier::Importer), ("web/view.u".into(), 2, Tier::Other)]);
    // Asked from nowhere, every definition counts.
    let anywhere = nav.references(dir.path(), name("Store", None), 20, true).unwrap();
    assert!(anywhere.hits.iter().all(|h| h.tier == Tier::Importer), "{:?}", places(&anywhere));
}

#[test]
fn an_import_read_by_its_name_does_not_hide_the_definition_elsewhere() {
    // `import tests` names the test file beside it; the definition meant may be the one in the rest of the tree.
    let dir = tree(&[("src/lib.t", "import tests\nref Run\n"), ("src/tests.t", "def Run\n"), ("core/run.t", "def Run\n"), ("web/run.u", "def Run\n")]);
    let (nav, ..) = nav();
    let defs = nav.definition(dir.path(), name("Run", Some("src/lib.t")), 20).unwrap();
    assert_eq!(places(&defs), [("src/tests.t".into(), 1, Tier::Imported), ("core/run.t".into(), 1, Tier::Workspace)]);
}

#[test]
fn a_place_is_the_name_the_index_has_there_and_never_a_nearby_one() {
    let dir = tree(&[("a.t", "def Store\nimpl Store\n  ref Rows impl Store\nnothing here\n"), ("b.t", "def Rows\n")]);
    let (nav, ..) = nav();
    let at = |line, column| nav.definition(dir.path(), Ask::At { file: "a.t".into(), line, column }, 20).map(|f| f.name);
    // A line alone: its definition before anything, never the word before it.
    assert_eq!(at(0, None), Ok("Store".into()));
    assert_eq!(at(1, None), Ok("Store".into()));
    assert_eq!(at(2, None), Ok("Store".into()), "an implementation before a reference before it");
    assert_eq!(at(3, None), Err("NO_SYMBOL"), "no name the index has");
    // A column: the name under it, or one ending just before it.
    assert_eq!(at(0, Some(4)), Ok("Store".into()));
    assert_eq!(at(0, Some(9)), Ok("Store".into()), "a cursor at its end");
    assert_eq!(at(2, Some(16)), Ok("Store".into()));
    assert_eq!(at(0, Some(1)), Err("NO_SYMBOL"), "the language's word");
    assert_eq!(at(0, Some(10)), Err("NO_SYMBOL"), "past the end by more than one");
    assert_eq!(at(2, Some(6)), Ok("Rows".into()));
    assert_eq!(at(2, Some(11)), Err("NO_SYMBOL"), "between names: none is snapped to");
    assert_eq!(nav.hint(dir.path(), "a.t", 2).as_deref(), Some("hint: names on line 3: Rows, Store"));
    assert_eq!(nav.hint(dir.path(), "a.t", 3), None);
}

#[test]
fn an_outline_lists_what_a_file_defines_in_order_held_by_what_holds_it() {
    let dir = tree(&[("a.t", "def Store\n  def get\n  end\nimpl Rows\nend\ndef Free\n"), ("refs.t", "ref Store\n"), ("notes.md", "def Store\n"), ("flat.t", "def A\ndef B\n")]);
    let (nav, ..) = nav();
    let outline = |file: &str, limit| nav.outline(dir.path(), file, limit).map(|o| o.for_agents());
    assert_eq!(outline("a.t", 100).unwrap(), "outline a.t (4)\n1-3 def def Store\n  2-3 def def get\n4-5 impl impl Rows\n6 def def Free");
    assert_eq!(outline("a.t", 4).unwrap(), outline("a.t", 100).unwrap(), "as many as the limit: all, nested");
    assert_eq!(outline("a.t", 3).unwrap(), "outline a.t (3 top-level of 4)\n1-3 def def Store (+1)\n4-5 impl impl Rows\n6 def def Free\n... (nested items collapsed; pass -n 4 for full)");
    assert_eq!(outline("a.t", 2).unwrap(), "outline a.t (2 of 3 top-level, 4 in all)\n1-3 def def Store (+1)\n4-5 impl impl Rows\n... (+1 more top-level; nested items collapsed; pass -n 4 for full)");
    assert_eq!(outline("flat.t", 1).unwrap(), "outline flat.t (1 of 2)\n1 def def A\n... (+1 more, pass -n)", "nothing nested to collapse");
    assert_eq!(outline("refs.t", 100).unwrap(), "outline refs.t: none");
    assert_eq!(outline("missing.t", 100), Err("NO_FILE"));
    assert_eq!(outline("notes.md", 100), Err("UNSUPPORTED"));
}
