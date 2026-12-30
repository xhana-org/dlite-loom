//! Code navigation with the shipped adapters, the real file listing and watch: a TSX component and the files it imports.
use std::{fs, path::Path, sync::Arc};

use loom_code_nav::{Ask, CodeNav, Tier};

const FILES: [(&str, &str); 7] = [
    ("ui/Foo.tsx", r#"import * as css from "./Foo.css";
import type { Mode } from "./Foo.types";
import { CompactDropdown } from "./CompactDropdown";

export function Foo(props: { mode: Mode }) {
  function switchTo(branch: string) {}
  return <header class={css.header}><CompactDropdown pick={switchTo} /></header>;
}

function inner() {
  const header = 1;
  return header;
}
"#),
    ("ui/Foo.css.ts", "export const header = style({});\n"),
    ("ui/Other.css.ts", "export const header = style({});\n"),
    ("ui/Foo.types.ts", "export type Mode = \"a\" | \"b\";\n"),
    ("ui/CompactDropdown.tsx", "export function CompactDropdown(props: {}) { return null; }\n"),
    ("ui/Mode.ts", "export const Mode = 1;\n"),
    ("src/lib.rs", "pub fn header() -> u32 {\n    return limit;\n}\n"),
];

fn at(text: &str, line_with: &str, word: &str) -> Ask {
    let (line, row) = text.lines().enumerate().find(|(_, l)| l.contains(line_with)).unwrap();
    let column = row.find(line_with).unwrap() + line_with.find(word).unwrap();
    Ask::At { file: "ui/Foo.tsx".into(), line: line as u32, column: Some(column as u32) }
}

fn written(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, text) in files {
        fs::create_dir_all(dir.path().join(path).parent().unwrap()).unwrap();
        fs::write(dir.path().join(path), text).unwrap();
    }
    dir
}

fn shipped() -> CodeNav<loom_tree_sitter::Languages, local_files::SourceTree, file_watch::NativeWatch> {
    let adapters = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../infra/languages/adapters");
    CodeNav::new(Arc::new(loom_tree_sitter::Languages::new(&[adapters])), local_files::SourceTree, file_watch::NativeWatch)
}

const RUST: [(&str, &str); 2] = [
    ("src/files.rs", "pub trait Files {\n    fn list(&self) -> Vec<String>;\n}\n\npub struct Disk;\n\nimpl Files for Disk {\n    fn list(&self) -> Vec<String> {\n        Vec::new()\n    }\n}\n"),
    ("src/main.rs", "use crate::files::Files;\nfn run(d: impl Files) { d.list(); }\n"),
];

#[test]
fn a_trait_s_method_without_a_body_is_where_its_callers_find_it() {
    let dir = written(&RUST);
    let nav = shipped();
    let found = nav.definition(dir.path(), Ask::At { file: "src/main.rs".into(), line: 1, column: Some(27) }, 20).unwrap();
    let places: Vec<_> = found.hits.iter().map(|h| (h.file.as_str(), h.line + 1, h.kind.as_str(), h.tier)).collect();
    assert_eq!(found.name, "list");
    assert_eq!(places, [("src/files.rs", 2, "method", Tier::Imported), ("src/files.rs", 8, "method", Tier::Imported)]);
}

#[test]
fn an_outline_nests_methods_in_their_impl_and_functions_in_their_component() {
    let rust = written(&RUST);
    let nav = shipped();
    assert_eq!(nav.outline(rust.path(), "src/files.rs", 100).unwrap().for_agents(), "outline src/files.rs (5)
1-3 interface pub trait Files {
  2 method fn list(&self) -> Vec<String>;
5 class pub struct Disk;
7-11 implementation impl Files for Disk {
  8-10 method fn list(&self) -> Vec<String> {");
    let tsx = written(&FILES);
    assert_eq!(nav.outline(tsx.path(), "ui/Foo.tsx", 100).unwrap().for_agents(), "outline ui/Foo.tsx (3)
5-8 function export function Foo(props: { mode: Mode }) {
  6 function function switchTo(branch: string) {}
10-13 function function inner() {");
}

#[test]
fn a_tsx_component_reaches_what_it_imports_by_property_element_and_handed_name() {
    let dir = written(&FILES);
    let root = dir.path();
    let nav = shipped();
    let text = FILES[0].1;
    let places = |ask| nav.definition(root, ask, 20).unwrap().hits.into_iter().map(|h| (h.file, h.tier)).collect::<Vec<_>>();

    // `./Foo.css` is Foo.css.ts, not Foo.tsx; the other style file's `header` comes after it, the local one and the
    // Rust one stay out.
    assert_eq!(places(at(text, "css.header", "header")), [("ui/Foo.css.ts".to_owned(), Tier::Imported), ("ui/Other.css.ts".to_owned(), Tier::Folder)]);
    assert_eq!(places(at(text, "<CompactDropdown", "CompactDropdown")), [("ui/CompactDropdown.tsx".to_owned(), Tier::Imported)]);
    assert_eq!(places(at(text, "pick={switchTo}", "switchTo")), [("ui/Foo.tsx".to_owned(), Tier::File)]);
    // `./Foo.types` is Foo.types.ts, so the type is found there first, the constant of the same name after.
    assert_eq!(places(at(text, "mode: Mode", "Mode")), [("ui/Foo.types.ts".to_owned(), Tier::Imported), ("ui/Mode.ts".to_owned(), Tier::Folder)]);

    let refs = nav.references(root, Ask::Name { name: "header".into(), from: Some("ui/Foo.css.ts".into()) }, 20, false).unwrap();
    assert_eq!(refs.hits.first().map(|h| (h.file.as_str(), h.tier)), Some(("ui/Foo.tsx", Tier::Importer)));

    // A line alone is the name the index has on it, never the language's word before it.
    let line = |file: &str, line| nav.definition(root, Ask::At { file: file.into(), line, column: None }, 20).map(|f| f.name);
    assert_eq!(line("ui/Foo.tsx", 4), Ok("Foo".into()), "not `export`");
    assert_eq!(line("ui/Foo.tsx", 11), Ok("header".into()), "not `return`");
    assert_eq!(line("src/lib.rs", 0), Ok("header".into()), "not `pub`");
    assert_eq!(line("src/lib.rs", 1), Ok("limit".into()));
    // A column on no name is none, and the names there are hinted.
    let column = |line, column| nav.definition(root, Ask::At { file: "src/lib.rs".into(), line, column: Some(column) }, 20).map(|f| f.name);
    assert_eq!(column(1, 5), Err("NO_SYMBOL"), "`return`");
    assert_eq!(column(1, 16), Ok("limit".into()), "a cursor at its end");
    assert_eq!(nav.hint(root, "src/lib.rs", 1).as_deref(), Some("hint: names on line 2: limit"));
}

#[test]
fn a_name_a_module_destructures_is_found_in_its_own_file() {
    let dir = written(&[("ui/theme.ts", "const { color, font: face } = vars;\nexport const look = color + face;\n"), ("ui/other.ts", "export const color = 1;\n")]);
    let nav = shipped();
    let found = nav.definition(dir.path(), Ask::At { file: "ui/theme.ts".into(), line: 1, column: Some(20) }, 20).unwrap();
    let places: Vec<_> = found.hits.iter().map(|h| (h.file.as_str(), h.line + 1, h.tier)).collect();
    assert_eq!((found.name.as_str(), places), ("color", vec![("ui/theme.ts", 1, Tier::File)]), "not ui/other.ts's");
}

#[test]
fn a_file_s_use_of_a_name_comes_before_the_line_that_imports_it() {
    let dir = written(&RUST);
    let nav = shipped();
    let refs = nav.references(dir.path(), Ask::Name { name: "Files".into(), from: Some("src/files.rs".into()) }, 20, false).unwrap();
    let main: Vec<_> = refs.hits.iter().filter(|h| h.file == "src/main.rs").map(|h| (h.line + 1, h.kind.as_str())).collect();
    assert_eq!(main, [(2, "name"), (1, "import")]);
}

#[test]
fn a_large_outline_collapses_to_its_top_level_with_what_each_holds() {
    let dir = written(&RUST);
    let nav = shipped();
    assert_eq!(nav.outline(dir.path(), "src/files.rs", 4).unwrap().for_agents(), "outline src/files.rs (3 top-level of 5)
1-3 interface pub trait Files { (+1)
5 class pub struct Disk;
7-11 implementation impl Files for Disk { (+1)
... (nested items collapsed; pass -n 5 for full)");
    assert_eq!(nav.outline(dir.path(), "src/files.rs", 5).unwrap().total, 5);
    assert!(!nav.outline(dir.path(), "src/files.rs", 5).unwrap().collapsed);
}
