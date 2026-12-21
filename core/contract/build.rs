//! Turns `brief-and-refusals.toml` into constants, so the words cost nothing at run time and a
//! malformed edit fails the build.
use std::{env, fs, path::Path};

const SOURCE: &str = "brief-and-refusals.toml";

fn main() {
    println!("cargo:rerun-if-changed={SOURCE}");
    let doc: toml_edit::DocumentMut = fs::read_to_string(SOURCE).expect(SOURCE).parse().expect(SOURCE);
    let text = |key: &str| doc[key].as_str().unwrap_or_else(|| panic!("{SOURCE}: `{key}` is not text"));
    let refusals = doc["refusals"].as_table().unwrap_or_else(|| panic!("{SOURCE}: no [refusals] table"));
    let rows: String = refusals
        .iter()
        .map(|(code, line)| format!("    ({code:?}, {:?}),\n", line.as_str().unwrap_or_else(|| panic!("{SOURCE}: refusal `{code}` is not text"))))
        .collect();
    let out = format!(
        "/// The brief a seat's first prompt in each agent session starts with, after its entry document; `{{role}}` and `{{address}}` are the seat's.\n\
         pub const BRIEF: &str = {:?};\n\
         /// What heads the first prompt of a new agent session that goes on with another session's conversation, before its last turns.\n\
         pub const HANDOFF: &str = {:?};\n\
         /// What an `xhana` command's refusal says, by its code (see `{SOURCE}`).\n\
         pub const XHANA_ERRORS: &[(&str, &str)] = &[\n{rows}];\n\
         /// What a refusal whose code `XHANA_ERRORS` does not list says.\n\
         pub const XHANA_UNLISTED: &str = {:?};\n",
        text("brief"),
        text("handoff"),
        text("unlisted"),
    );
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("brief_and_refusals.rs"), out).unwrap();
}
