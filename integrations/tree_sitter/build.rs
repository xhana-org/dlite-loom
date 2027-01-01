use serde::Deserialize;
use std::{collections::BTreeMap, env, fs, io::Read, path::{Component, Path, PathBuf}};

#[derive(Deserialize)]
struct Pins {
    languages: Vec<Pin>,
}

#[derive(Deserialize)]
struct Pin {
    name: String,
    symbol: String,
    r#ref: String,
    #[serde(default)]
    dir: String,
}

#[derive(Deserialize)]
struct Sources {
    r#ref: String,
    files: BTreeMap<PathBuf, String>,
}

fn compile(pin: &Pin, source: &Path, out: &Path) {
    let archive = source.join(format!("{}.json.zst", pin.name));
    println!("cargo:rerun-if-changed={}", archive.display());
    let input = fs::File::open(&archive).unwrap_or_else(|e| panic!("{}: {e}", archive.display()));
    let mut json = Vec::new();
    ruzstd::decoding::StreamingDecoder::new(input).unwrap().read_to_end(&mut json).unwrap();
    let bundle: Sources = serde_json::from_slice(&json).unwrap();
    assert_eq!(bundle.r#ref, pin.r#ref, "refresh {} with infra/languages/build.mjs", pin.name);
    let root = out.join(&pin.name).join(&pin.r#ref);
    for (path, text) in bundle.files {
        assert!(path.components().all(|part| matches!(part, Component::Normal(_))));
        let file = root.join(path);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, text).unwrap();
    }
    // Each grammar ships its own parser.h and may share relative includes with a scanner.
    let src = root.join(&pin.dir).join("src");
    let mut c = cc::Build::new();
    c.warnings(false).include(&src).file(src.join("parser.c"));
    if src.join("scanner.c").is_file() {
        c.file(src.join("scanner.c"));
    }
    if c.get_compiler().is_like_msvc() {
        c.std("c11").flag("/utf-8").flag("/bigobj");
    } else {
        c.std("gnu11");
    }
    c.compile(&format!("grammar_{}", pin.symbol));
}

fn main() {
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let languages = Path::new("../../infra/languages");
    let pins = languages.join("pins.json");
    println!("cargo:rerun-if-changed={}", pins.display());
    let pins: Pins = serde_json::from_slice(&fs::read(pins).unwrap()).unwrap();
    let mut arms = String::new();
    for pin in pins.languages {
        compile(&pin, &languages.join("sources"), &out);
        let symbol = pin.symbol;
        arms.push_str(&format!(r#"
            "{symbol}" => {{
                unsafe extern "C" {{ fn tree_sitter_{symbol}() -> *const (); }}
                tree_sitter_{symbol}
            }},
        "#));
    }
    fs::write(out.join("grammars.rs"), format!("match symbol {{ {arms} _ => return None }}")).unwrap();
}
