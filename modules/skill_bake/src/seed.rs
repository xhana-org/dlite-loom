//! Block seeds: `block-templates.json` holds each node kind's default blocks and each auto slot's own
//! title and lead-in, in the words documents bake in (English).
use crate::model::{AutoSlot, Block, Kind};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// Default block layouts per node kind, and what an auto block with no title or lead-in of its own
/// shows. The editor receives the same data.
#[derive(Deserialize, Serialize)]
pub struct Templates {
    #[serde(rename = "inlineCommands")]
    inline_commands: Vec<String>,
    layouts: BTreeMap<String, Vec<Block>>,
    /// Auto slot → its own title and lead-in.
    slots: BTreeMap<AutoSlot, SlotWords>,
    /// Node kind → layout name.
    kinds: BTreeMap<Kind, String>,
}

/// An auto slot's own words: the title it shows and the lead-in written before its items.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SlotWords {
    pub(crate) title: String,
    pub(crate) description: String,
}

pub fn templates() -> &'static Templates {
    static DATA: OnceLock<Templates> = OnceLock::new();
    DATA.get_or_init(|| serde_json::from_str(include_str!("../block-templates.json")).expect("block-templates.json"))
}

/// The words slot `slot` shows when its block has none of its own.
pub(crate) fn slot_words(slot: AutoSlot) -> Option<&'static SlotWords> {
    templates().slots.get(&slot)
}

/// The block's own title, or the slot's when it has none.
pub(crate) fn slot_title(slot: AutoSlot, own: &str) -> &str {
    match own.trim() {
        "" => slot_words(slot).map_or("", |w| w.title.trim()),
        own => own,
    }
}

/// The block's own lead-in, or the slot's when it has none.
pub(crate) fn slot_description(slot: AutoSlot, own: &str) -> &str {
    match own.trim() {
        "" => slot_words(slot).map_or("", |w| w.description.trim()),
        own => own,
    }
}

/// The default blocks for a node of `kind`.
pub fn default_blocks(kind: Kind) -> Vec<Block> {
    let t = templates();
    t.kinds.get(&kind).and_then(|name| t.layouts.get(name)).cloned().unwrap_or_default()
}
