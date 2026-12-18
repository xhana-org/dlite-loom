//! Block seeds. Headings of app-made blocks are stored as keys, never as words: `block-templates.json` holds the
//! language-free layouts and the heading keys, and `locales/<lang>.json` the words each key and auto slot shows.
use crate::model::{AutoSlot, Block};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

pub type SlotDescriptions = BTreeMap<String, String>;

/// The words seeded into documents and shown for heading keys, in one language.
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Locale {
    /// Heading key → heading text.
    pub(crate) headings: BTreeMap<String, String>,
    /// Auto slot → the lead-in written before its items.
    pub(crate) slot_descriptions: SlotDescriptions,
}

/// The words of every language a document may be written in, by language code.
pub fn locales() -> &'static BTreeMap<String, Locale> {
    static DATA: OnceLock<BTreeMap<String, Locale>> = OnceLock::new();
    DATA.get_or_init(|| {
        let read = |raw: &str| serde_json::from_str(raw).expect("locales/<lang>.json");
        BTreeMap::from([("en".to_owned(), read(include_str!("../locales/en.json"))), ("ko".to_owned(), read(include_str!("../locales/ko.json")))])
    })
}

/// The words documents bake in: English.
pub fn locale() -> &'static Locale {
    &locales()["en"]
}

/// The block's own lead-in, or the slot's default when it has none.
pub(crate) fn slot_description(slot: AutoSlot, own: &str) -> &str {
    let own = own.trim();
    if !own.is_empty() {
        return own;
    }
    locale().slot_descriptions.get(slot.as_str()).map_or("", |d| d.trim())
}

/// Default block layouts per node kind, headings as keys. The editor receives the same data.
#[derive(Deserialize, Serialize)]
pub struct Templates {
    layouts: BTreeMap<String, Vec<Block>>,
    /// Every heading key an app-made block may carry; empty is allowed too.
    pub(crate) headings: Vec<String>,
    /// Node kind (or `YamlEntry` for any YAML document) → layout name.
    kinds: BTreeMap<String, String>,
}

pub fn templates() -> &'static Templates {
    static DATA: OnceLock<Templates> = OnceLock::new();
    DATA.get_or_init(|| serde_json::from_str(include_str!("../block-templates.json")).expect("block-templates.json"))
}

/// The default blocks for a node: every YAML document takes the `YamlEntry` layout.
pub fn default_blocks(kind: &str, yaml: bool) -> Vec<Block> {
    let t = templates();
    t.kinds
        .get(if yaml { "YamlEntry" } else { kind })
        .and_then(|name| t.layouts.get(name))
        .cloned()
        .unwrap_or_default()
}

/// The words a heading key shows in the locale.
pub(crate) fn heading_text(heading: &str) -> &str {
    let heading = heading.trim();
    locale().headings.get(heading).map_or(heading, |t| t.trim())
}

/// The key a YAML auto section takes when its block has no heading: the slot's own heading.
pub(crate) fn slot_heading(slot: AutoSlot) -> &'static str {
    heading_text(slot.as_str())
}

/// Whether an app-made block's heading follows the schema: empty or one of the heading keys.
pub(crate) fn is_heading_key(heading: &str) -> bool {
    heading.is_empty() || templates().headings.iter().any(|k| k == heading)
}
