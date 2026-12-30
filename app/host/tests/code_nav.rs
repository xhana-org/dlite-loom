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

#[test]
fn a_tsx_component_reaches_what_it_imports_by_property_element_and_handed_name() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    for (path, text) in FILES {
        fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
        fs::write(root.join(path), text).unwrap();
    }
    let adapters = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../infra/languages/adapters");
    let nav = CodeNav::new(Arc::new(loom_tree_sitter::Languages::new(&[adapters])), local_files::SourceTree, file_watch::NativeWatch);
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
