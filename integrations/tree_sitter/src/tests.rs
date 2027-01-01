use super::*;
use std::path::Path;

fn shipped() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../infra/languages/adapters")
}

/// `[start, end, kind]` triples as `(text, kind)`, for reading.
fn named<'a>(line: &'a str, flat: &[u32]) -> Vec<(String, Kind)> {
    let units: Vec<u16> = line.encode_utf16().collect();
    flat.chunks(3).map(|t| (String::from_utf16(&units[t[0] as usize..t[1] as usize]).unwrap(), Kind::ALL[t[2] as usize])).collect()
}

#[test]
fn kinds_are_in_the_order_the_ui_lists_them() {
    let ui = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../../ui/shared/syntaxKinds.ts")).unwrap();
    let list = ui.split("SYNTAX_KINDS = [").nth(1).unwrap().split(']').next().unwrap();
    let names: Vec<String> = list.split(',').map(|s| s.trim().trim_matches('"').to_owned()).filter(|s| !s.is_empty()).collect();
    let ours: Vec<String> = Kind::ALL.iter().map(|k| format!("{k:?}").to_lowercase()).collect();
    assert_eq!(names, ours);
}

#[test]
fn every_shipped_adapter_loads_with_queries_its_grammar_takes() {
    let languages = Languages::new(&[shipped()]);
    assert!(languages.adapters.len() >= 27, "{} adapters", languages.adapters.len());
    for adapter in &languages.adapters {
        let name = &adapter.manifest.name;
        let grammar = languages.grammar(adapter).unwrap_or_else(|| panic!("{name} does not load"));
        let mut parser = Parser::new();
        parser.set_language(&grammar.language).unwrap_or_else(|e| panic!("{name}: {e}"));
        assert!(parser.parse("hello\n", None).is_some(), "{name} failed to parse");
        assert!(grammar.highlights.pattern_count() > 0, "{name} has no highlights");
        for kind in ["tags", "locals", "imports"] {
            if let Ok(text) = fs::read_to_string(adapter.dir.join(format!("{kind}.scm"))) {
                Query::new(&grammar.language, &text).unwrap_or_else(|e| panic!("{name} {kind}: {e}"));
            }
        }
    }
}

#[test]
fn lines_get_their_kinds_in_utf16_units_and_only_the_lines_asked_for() {
    let languages = Languages::new(&[shipped()]);
    let text = "fn main() {\r\n    // 한글 🙂 주석\n    let s = \"x\";\n}";
    let lines = languages.highlight("src/main.rs", text, 0..9).unwrap().unwrap();
    assert_eq!(lines.len(), 4);
    let all: Vec<_> = text.split('\n').zip(&lines).map(|(line, flat)| named(line, flat)).collect();
    assert!(all[0].contains(&("fn".into(), Kind::Keyword)) && all[0].contains(&("main".into(), Kind::Function)), "{:?}", all[0]);
    assert_eq!(all[1], [("// 한글 🙂 주석".into(), Kind::Comment)]);
    assert!(all[2].contains(&("\"x\"".into(), Kind::String)), "{:?}", all[2]);

    let part = languages.highlight("rust", text, 1..2).unwrap().unwrap();
    assert_eq!(part, lines[1..2]);
}

#[test]
fn a_language_is_found_by_name_alias_file_name_or_extension_and_a_later_folder_wins() {
    let languages = Languages::new(&[shipped()]);
    let name = |key: &str| languages.find(key).map(|a| a.manifest.name.as_str());
    assert_eq!(
        ["sh", "C:\\x\\Makefile", "a/CMakeLists.txt", "x.TSX", "ts", "c#", ".env", "notes"].map(name),
        [Some("bash"), Some("make"), Some("cmake"), Some("tsx"), Some("typescript"), Some("csharp"), None, None],
    );
    assert_eq!(languages.highlight("x.unknown", "a", 0..1), Ok(None));
    assert_eq!(languages.highlight("rust", &"a".repeat(LIMIT + 1), 0..1), Err("large"));

    let mine = tempfile_dir();
    let json = mine.join("json");
    fs::create_dir_all(&json).unwrap();
    fs::write(json.join("language.toml"), "name = \"json\"\nsymbol_name = \"unknown\"\nextensions = [\"mine\"]\nfuture = 1\n").unwrap();
    let languages = Languages::new(&[shipped(), mine.clone()]);
    assert_eq!(languages.find("a.mine").map(|a| a.dir.clone()), Some(json));
    assert_eq!(languages.highlight("a.mine", "{}", 0..1), Ok(None), "a grammar that does not load leaves the text plain");
    fs::remove_dir_all(mine).unwrap();
}

#[test]
fn callers_parse_at_once_on_parsers_of_their_own() {
    let languages = Arc::new(Languages::new(&[shipped()]));
    let threads: Vec<_> = [("a.py", "def f(): pass"), ("a.go", "func f() {}"), ("a.py", "x = 1"), ("a.go", "var x = 1")]
        .into_iter().map(|(path, text)| {
            let languages = languages.clone();
            std::thread::spawn(move || languages.highlight(path, text, 0..1).unwrap().unwrap())
        }).collect();
    for thread in threads { assert_eq!(thread.join().unwrap().len(), 1); }
    assert!(lock(&languages.idle).len() >= 1);
}

fn tempfile_dir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("loom-tree-sitter-{}", std::process::id()));
    fs::create_dir_all(&dir).unwrap();
    dir
}

#[test]
fn a_later_pattern_on_a_node_wins_but_never_takes_a_color_away() {
    let languages = Languages::new(&[shipped()]);
    let kinds = |lang: &str, text: &str| named(text, &languages.highlight(lang, text, 0..1).unwrap().unwrap()[0]);
    // `(identifier) @variable` comes first in these queries; the definition's own pattern after it.
    assert!(kinds("python", "def f(a): pass").contains(&("f".into(), Kind::Function)));
    // TypeScript's own `@variable.parameter` comes before the JavaScript queries it takes, whose plain `@variable` follows.
    let ts = kinds("ts", "function f(x: number) {}");
    assert!(ts.contains(&("f".into(), Kind::Function)) && ts.contains(&("x".into(), Kind::Parameter)), "{ts:?}");
}

mod symbols {
    use super::*;
    use loom_contract::{CodeSyntax, Point, TagRole};

    fn languages() -> Languages {
        Languages::new(&[shipped()])
    }

    #[test]
    fn a_method_tagged_as_a_function_too_is_one_definition() {
        let text = "struct Point;\ntrait Area { fn area(&self); }\nimpl Area for Point {\n    fn area(&self) {}\n}\nfn main() { Point.area(); }\n";
        let found = languages().symbols(Path::new("a.rs"), text).unwrap();
        let area: Vec<_> = found.tags.iter().filter(|t| t.name == "area" && t.role == TagRole::Definition).collect();
        // The trait's signature is one, the impl's method (a function too) another.
        let at: Vec<Point> = area.iter().map(|t| t.at).collect();
        assert_eq!(at, [Point { line: 1, column: 16 }, Point { line: 3, column: 7 }], "{area:?}");
        let implemented: Vec<_> = found.tags.iter().filter(|t| t.role == TagRole::Implementation).map(|t| t.name.as_str()).collect();
        assert_eq!(implemented, ["Area"]);
        assert!(found.tags.iter().any(|t| t.role == TagRole::Reference && t.name == "area" && t.at.line == 5));
    }

    #[test]
    fn imports_come_as_written_by_each_language_s_own_query() {
        let languages = languages();
        let imports = |path: &str, text: &str| languages.symbols(Path::new(path), text).unwrap().imports;
        assert_eq!(imports("a.rs", "use crate::index::store::Store;\nuse super::{a, b};\nmod lines;\nmod inline { }\n"),
            ["crate::index::store::Store", "super", "lines"]);
        assert_eq!(imports("a.ts", "import { a } from './a';\nexport * from \"../b\";\nconst c = require('c');\n"), ["./a", "../b", "c"]);
        assert_eq!(imports("a.py", "import os.path\nfrom .store import Store\nfrom a.b import c as d\n"), ["os.path", ".store", "a.b"]);
        assert_eq!(imports("a.go", "package a\nimport (\n  \"fmt\"\n  x \"github.com/u/p/pkg\"\n)\n"), ["fmt", "github.com/u/p/pkg"]);
        assert_eq!(imports("a.c", "#include <stdio.h>\n#include \"util/str.h\"\n"), ["stdio.h", "util/str.h"]);
        assert_eq!(imports("A.java", "import com.acme.Store;\nimport java.util.*;\nclass A {}\n"), ["com.acme.Store", "java.util"]);
        assert_eq!(imports("a.rb", "require 'json'\nrequire_relative \"store\"\n"), ["json", "store"]);
        assert!(languages.symbols(Path::new("a.json"), "{}").is_none(), "a language without tags reads no symbols");
    }

    #[test]
    fn a_name_in_an_import_statement_is_of_kind_import_and_one_used_elsewhere_is_not() {
        let languages = languages();
        let kinds = |path: &str, text: &str, name: &str| -> Vec<(u32, String)> {
            let found = languages.symbols(Path::new(path), text).unwrap();
            found.tags.into_iter().filter(|t| t.role == TagRole::Reference && t.name == name).map(|t| (t.at.line, t.kind)).collect()
        };
        let ts = "import { Foo } from \"./foo\";\nfunction f() {\n  Foo();\n  const x = require(\"./foo\");\n  x.bar();\n}\n";
        let foo = kinds("a.ts", ts, "Foo");
        assert_eq!(foo[0], (0, "import".into()), "{foo:?}");
        assert!(foo[1..].iter().all(|(line, kind)| *line == 2 && kind != "import"), "{foo:?}");
        for name in ["require", "bar", "x"] {
            assert!(kinds("a.ts", ts, name).iter().all(|(_, kind)| kind != "import"), "{name} in an expression");
        }
        let rs = "use a::Foo;\nuse b::{c::Bar, Baz as Q};\nfn f() { Foo::new(); }\n";
        assert_eq!(kinds("a.rs", rs, "Foo").first(), Some(&(0, "import".into())));
        assert!(kinds("a.rs", rs, "Foo")[1..].iter().all(|(_, kind)| kind != "import"));
        for name in ["a", "Bar", "Baz", "c"] { assert!(kinds("a.rs", rs, name).iter().all(|(_, kind)| kind == "import"), "{name}"); }
        let py = "from a.b import Store\nStore()\n";
        assert_eq!(kinds("a.py", py, "Store").iter().map(|(_, k)| k.as_str()).collect::<Vec<_>>()[0], "import");
    }

    #[test]
    fn a_local_is_found_in_the_narrowest_scope_that_reaches_it() {
        let text = "let x = 1;\nfunction f(x) {\n  return x;\n}\nx;\n";
        let languages = languages();
        let at = |line, column| languages.local_definition(Path::new("a.js"), text, Point { line, column });
        assert_eq!(at(2, 9), Some(Point { line: 1, column: 11 }), "the parameter, not the outer x");
        assert_eq!(at(4, 0), Some(Point { line: 0, column: 4 }));
        assert_eq!(languages.local_definition(Path::new("a.rs"), "fn f() {}", Point { line: 0, column: 3 }), None, "no locals.scm");
    }

    #[test]
    fn what_reads_symbols_and_what_folders_stand_for_come_from_the_adapter() {
        let languages = languages();
        assert!(languages.navigable(Path::new("src/a.rs")) && languages.navigable(Path::new("a.dart")));
        assert!(!languages.navigable(Path::new("a.json")) && !languages.navigable(Path::new("Makefile")));
        assert_eq!(languages.index_names(Path::new("a/b.py")), ["__init__"]);
        assert!(languages.index_names(Path::new("a.java")).is_empty());
        let family = |path: &str| languages.family(Path::new(path));
        assert_eq!([family("a.ts"), family("a.tsx"), family("a.mjs")], [Some("javascript".into()), Some("javascript".into()), Some("javascript".into())]);
        assert_eq!((family("a.h"), family("a.cpp"), family("a.rs")), (Some("c".into()), Some("c".into()), Some("rust".into())), "else its own name");
        assert_ne!(languages.generation(), Languages::new(&[shipped()]).generation(), "another set is another generation");
    }
}

mod tsx {
    use super::*;
    use loom_contract::{CodeSyntax, TagRole};

    const COMPONENT: &str = r#"import * as css from "./Foo.css";
export type Mode = "a" | "b";
enum Side { Left }
export function Foo() {
  const local = 1;
  function switchTo(branch: string) {}
  return <header class={css.header}><CompactDropdown pick={switchTo} /></header>;
}
"#;

    #[test]
    fn a_module_s_own_names_are_definitions_and_a_function_s_locals_are_not() {
        let found = Languages::new(&[shipped()]).symbols(Path::new("Foo.tsx"), COMPONENT).unwrap();
        let defs: Vec<&str> = found.tags.iter().filter(|t| t.role == TagRole::Definition).map(|t| t.name.as_str()).collect();
        for name in ["Mode", "Side", "Foo", "switchTo"] { assert!(defs.contains(&name), "{name} in {defs:?}"); }
        assert!(!defs.contains(&"local"), "{defs:?}");
        let styles = Languages::new(&[shipped()]).symbols(Path::new("Foo.css.ts"), "export const header = style({});\n").unwrap();
        assert!(styles.tags.iter().any(|t| t.role == TagRole::Definition && t.name == "header"));
    }

    #[test]
    fn a_property_read_a_jsx_element_and_a_handed_name_are_references() {
        let found = Languages::new(&[shipped()]).symbols(Path::new("Foo.tsx"), COMPONENT).unwrap();
        let used = |name: &str| found.tags.iter().any(|t| t.role == TagRole::Reference && t.name == name);
        assert!(used("header") && used("CompactDropdown") && used("switchTo") && used("css"), "{:?}", found.tags);
        // Nothing in a string or a comment, and no word of the language.
        assert!(!used("a") && !used("b"), "the type's string literals");
    }
}

mod beyond_typescript {
    use super::*;
    use loom_contract::{CodeSyntax, TagRole};

    /// The names a file defines and the names it uses, by its adapter and its tree.
    fn read(path: &str, text: &str) -> (Vec<String>, Vec<String>) {
        let found = Languages::new(&[shipped()]).symbols(Path::new(path), text).unwrap();
        let of = |role| found.tags.iter().filter(|t| t.role == role).map(|t| t.name.clone()).collect();
        (of(TagRole::Definition), of(TagRole::Reference))
    }

    #[track_caller]
    fn check(path: &str, text: &str, defined: &[&str], not_defined: &[&str], used: &[&str], not_used: &[&str]) {
        let (defs, refs) = read(path, text);
        for name in defined { assert!(defs.iter().any(|d| d == name), "{path}: {name} not defined in {defs:?}"); }
        for name in not_defined { assert!(!defs.iter().any(|d| d == name), "{path}: {name} defined in {defs:?}"); }
        for name in used { assert!(refs.iter().any(|r| r == name), "{path}: {name} not used in {refs:?}"); }
        for name in not_used { assert!(!refs.iter().any(|r| r == name), "{path}: {name} used in {refs:?}"); }
    }

    #[test]
    fn each_language_s_top_level_values_are_defined_and_its_properties_and_values_are_used() {
        check("a.rs", "const MAX: u32 = 1;\nstatic NAME: &str = \"quoted\";\nfn f(cfg: Cfg) -> u32 {\n    const LOCAL: u32 = 2; // noted\n    self.go(cfg.limit, MAX)\n}\n",
            &["MAX", "NAME", "f"], &["LOCAL"], &["limit", "MAX", "cfg", "Cfg", "go"], &["quoted", "noted", "self", "NAME"]);
        check("a.py", "LIMIT = 3\ntype Alias = int\ndef f(cfg):\n    local = 1\n    return cfg.limit + LIMIT  # noted\n",
            &["LIMIT", "Alias", "f"], &["local"], &["limit", "LIMIT", "cfg"], &["noted"]);
        check("a.go", "package a\nconst Max = 1\nvar Name = \"quoted\"\ntype ID = int\nfunc f() { x := cfg.Limit; _ = Max; _ = x }\n",
            &["Max", "Name", "ID", "f"], &["x"], &["Limit", "Max", "cfg"], &["quoted"]);
        check("a.kt", "val limit = 1\nfun f(c: Config) = c.size + limit\n", &["limit", "f"], &[], &["size", "limit", "Config"], &[]);
        check("a.swift", "typealias ID = Int\nlet limit = 1\nfunc f(c: Config) -> Int { return c.size + limit }\n",
            &["ID", "limit", "f"], &[], &["size", "limit", "Config"], &[]);
    }

    #[test]
    fn what_a_string_interpolates_is_used_and_its_text_and_comments_are_not() {
        check("a.ts", "const s = `${user.name} plain words ${count}`; // noted\nconst t = \"quoted text\";\n",
            &[], &[], &["user", "name", "count"], &["plain", "words", "noted", "quoted", "text"]);
        check("a.tsx", "const s = <a title={`${label} words`} />;\n", &[], &[], &["label"], &["words"]);
        check("a.py", "def f(count):\n    return f\"{count} plain {cfg.limit!r:>10}\" + 'quoted'  # noted\n",
            &[], &[], &["count", "cfg", "limit"], &["plain", "quoted", "noted"]);
        check("a.rb", "def f(total)\n  \"#{total} plain\" + 'quoted' # noted\nend\n", &[], &[], &["total"], &["plain", "quoted", "noted"]);
        check("a.kt", "fun f(size: Int, c: Config) = \"$size plain ${c.limit}\" // noted\n", &[], &[], &["size", "c", "limit"], &["plain", "noted"]);
        check("a.swift", "func f(total: Int) -> String { return \"\\(total) plain\" }\n", &[], &[], &["total"], &["plain"]);
        check("a.cs", "class A { string F(int total) => $\"{total} plain\" + \"quoted\"; }\n", &[], &[], &["total"], &["plain", "quoted"]);
        check("a.php", "<?php\nfunction f($total) { return \"{$total->count} plain\" . 'quoted'; } // noted\n", &[], &[], &["total", "count"], &["plain", "quoted", "noted"]);
    }

    #[test]
    fn a_trait_s_bodyless_methods_and_types_are_definitions() {
        check("a.rs", "trait Files {\n    type Paths;\n    fn list(&self) -> Self::Paths;\n    fn read(&self) {}\n}\nfn f(x: impl Files) { x.list(); }\n",
            &["Files", "Paths", "list", "read"], &[], &["list"], &[]);
    }

    #[test]
    fn a_module_s_destructured_names_are_definitions_and_a_function_s_are_not() {
        let text = "const { color, font: face } = vars;\nexport const [first, second] = arr;\nlet { size } = s;\nfunction f() { const { inner } = o; const [x] = l; return inner + x; }\n";
        for path in ["a.js", "a.ts", "a.tsx"] {
            check(path, text, &["color", "face", "first", "second", "size", "f"], &["font", "inner", "x", "vars"], &["vars", "arr", "inner"], &["color", "face"]);
        }
    }

    #[test]
    fn a_literal_that_holds_code_has_its_names_used() {
        // A Go composite literal and function literal: their types, keys' values and bodies are code.
        check("a.go", "package a\nfunc f() { p := Point{X: start}; g := func() { run(p) }; _ = g }\n",
            &[], &[], &["Point", "start", "run"], &[]);
    }
}

mod ends {
    use super::*;
    use loom_contract::{CodeSyntax, TagRole};

    /// The last line (from 1) of what `name` is tagged `role` for.
    fn end(path: &str, text: &str, role: TagRole, name: &str) -> Option<u32> {
        let found = Languages::new(&[shipped()]).symbols(Path::new(path), text).unwrap();
        found.tags.iter().find(|t| t.role == role && t.name == name).map(|t| t.end + 1)
    }

    #[test]
    fn a_definition_or_implementation_ends_where_its_declaration_does() {
        use TagRole::{Definition as Def, Implementation as Impl};
        let ts = "export const pdfFrame = style({\n  flex: 1,\n});\nclass Store implements Rows<Row> {\n  get() {}\n}\n";
        assert_eq!(end("a.ts", ts, Def, "pdfFrame"), Some(3));
        assert_eq!(end("a.ts", ts, Impl, "Rows"), Some(6), "the class, not its implements clause");
        let rs = "const MAX: u32 = 1;\nimpl CodeSyntax<Path> for Languages {\n    fn go(&self) {\n    }\n}\n";
        assert_eq!(end("a.rs", rs, Def, "MAX"), Some(1));
        assert_eq!(end("a.rs", rs, Impl, "CodeSyntax"), Some(5));
        assert_eq!(end("a.rs", rs, Def, "go"), Some(4));
        assert_eq!(end("a.cs", "class Store : IRows\n{\n}\n", Impl, "IRows"), Some(3));
        assert_eq!(end("a.kt", "class Store : Rows {\n  val a = 1\n}\n", Impl, "Rows"), Some(3));
        assert_eq!(end("a.swift", "class Store: Rows {\n  let a = 1\n}\n", Impl, "Rows"), Some(3));
        assert_eq!(end("a.dart", "class Store implements Rows {\n  int a = 1;\n}\n", Impl, "Rows"), Some(3));
        assert_eq!(end("a.py", "class Store(Rows):\n    a = 1\n", Impl, "Rows"), Some(2));
        // A reference is its own line.
        assert_eq!(end("a.ts", ts, TagRole::Reference, "style"), Some(1));
    }
}
