//! The system preset: app-only roles (such as security review) and the shipped command texts, compiled in
//! from `embedded/system_preset/` and never shown in the graph editor.
use crate::model::{Doc, Preset};
use crate::Shipped;
use indexmap::IndexMap;
use serde_json::json;

/// Its files.
pub const SYSTEM_PRESET: Shipped = shipped!["embedded/system_preset":
    "pipeline.loom",
    "entry.toml",
    "commands.toml",
    "roles/system_security-review.toml",
];

/// Whether `path` names one of its nodes. No id of a user's preset holds a `_`, so none can pass for one.
pub(crate) fn is_system(path: &str) -> bool {
    path.split_once('.').is_some_and(|(_, id)| id.starts_with("system_"))
}

impl Preset {
    /// Of the system preset: every command the app comes with and all it takes to use each, told here alone.
    pub(crate) fn told_commands(&self) -> &IndexMap<String, Doc> {
        static NONE: std::sync::LazyLock<IndexMap<String, Doc>> = std::sync::LazyLock::new(IndexMap::new);
        self.commands.get("commands").map_or(&NONE, |list| &list.commands)
    }

    /// Gives each command its lists name the words the app tells it in, where the list has none of its own.
    pub(crate) fn fill_commands(&mut self, told: &IndexMap<String, Doc>) {
        for (doc, told) in self.listed_commands(told) {
            if doc.description.is_empty() { doc.description = told.description.clone(); }
            if doc.blocks.is_empty() { doc.blocks = told.blocks.clone(); }
        }
    }

    /// Takes off each command the words that are the app's: a list's file holds only what it says otherwise.
    pub(crate) fn drop_told(&mut self, told: &IndexMap<String, Doc>) {
        for (doc, told) in self.listed_commands(told) {
            if json!(doc.description) == json!(told.description) { doc.description = Default::default(); }
            if json!(doc.blocks) == json!(told.blocks) { doc.blocks.clear(); }
        }
    }

    fn listed_commands<'a>(&'a mut self, told: &'a IndexMap<String, Doc>) -> impl Iterator<Item = (&'a mut Doc, &'a Doc)> {
        self.commands.values_mut().flat_map(|list| list.commands.iter_mut()).filter_map(|(id, doc)| Some((doc, told.get(id)?)))
    }
}
