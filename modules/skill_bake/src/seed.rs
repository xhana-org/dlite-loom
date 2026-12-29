//! The app's own words around a user's: `block-templates.json` holds each node kind's default blocks,
//! `inject.json` the title and lead-in of each auto slot, the same in every document of every preset.
use crate::model::{AutoSlot, Kind, TextBlock};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

/// Default blocks per node kind, and each auto slot's title and lead-in. The editor receives the same data.
#[derive(Deserialize, Serialize)]
pub struct Templates {
    layouts: BTreeMap<String, Vec<TextBlock>>,
    /// Auto slot → its title and lead-in, from `inject.json`.
    #[serde(skip_deserializing)]
    pub(crate) slots: BTreeMap<AutoSlot, SlotWords>,
    /// Node kind → layout name.
    kinds: BTreeMap<Kind, String>,
}

/// An auto slot's words: the title it shows and the lead-in written before its items.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SlotWords {
    pub(crate) title: String,
    pub(crate) description: String,
}

pub fn templates() -> &'static Templates {
    static DATA: OnceLock<Templates> = OnceLock::new();
    DATA.get_or_init(|| Templates {
        slots: serde_json::from_str(include_str!("../embedded/inject.json")).expect("inject.json"),
        ..serde_json::from_str(include_str!("../embedded/block-templates.json")).expect("block-templates.json")
    })
}

/// The default blocks for a node of `kind`.
pub fn default_blocks(kind: Kind) -> Vec<TextBlock> {
    let t = templates();
    t.kinds.get(&kind).and_then(|name| t.layouts.get(name)).cloned().unwrap_or_default()
}
