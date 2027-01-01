//! Documents shipped with the app outside any preset's graph:
//! - `system_context/default_preset.ko/commands.toml`: the single canonical definition of all shipped `xhana` commands.
//! - `embedded/security-review.toml`: the standalone read-only security-review role document.
use crate::files::{NodeFile, Placed};
use crate::model::{Doc, Preset};
use indexmap::IndexMap;
use serde_json::json;

/// The single canonical shipped commands document, living in the default preset so users can also override it.
pub const SHIPPED_COMMANDS: &str = include_str!("../system_context/default_preset.ko/commands.toml");
/// The standalone embedded security-review role document.
pub const SECURITY_REVIEW: &str = include_str!("../embedded/security-review.toml");
/// The builtin role path for security review.
pub const SECURITY_REVIEW_ROLE: &str = "roles.system_security-review";

/// Whether `path` names an app-only builtin node. No id of a user's preset holds a `_`, so none can pass for one.
pub(crate) fn is_system(path: &str) -> bool {
    path.split_once('.').is_some_and(|(_, id)| id.starts_with("system_"))
}

/// Assembles the two standalone embedded documents (commands + security review) into an internal `Preset`.
pub(crate) fn embedded(commands: NodeFile, security_review: NodeFile) -> Result<Preset, &'static str> {
    let mut preset = Preset::default();
    preset.put("commands", commands, Placed::default())?;
    preset.put(SECURITY_REVIEW_ROLE, security_review, Placed::default())?;
    Ok(preset)
}

impl Preset {
    /// Every command the app comes with and all it takes to use each, told in [`SHIPPED_COMMANDS`] alone.
    pub(crate) fn told_commands(&self) -> &IndexMap<String, Doc> {
        static NONE: std::sync::LazyLock<IndexMap<String, Doc>> = std::sync::LazyLock::new(IndexMap::new);
        self.commands.get("commands").map_or(&NONE, |list| &list.commands)
    }

    /// Gives each command its lists name the words the app tells it in, where the list has none of its own.
    /// Lists with `all = true` automatically include every shipped command (non-inline unless overridden).
    pub(crate) fn fill_commands(&mut self, told: &IndexMap<String, Doc>) {
        for list in self.commands.values_mut().filter(|list| list.all) {
            let mut merged = IndexMap::new();
            for (id, doc) in told {
                let entry = list.commands.shift_remove(id).unwrap_or_else(|| Doc { inline: false, ..doc.clone() });
                merged.insert(id.clone(), entry);
            }
            merged.extend(list.commands.drain(..));
            list.commands = merged;
        }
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
        for list in self.commands.values_mut().filter(|list| list.all) {
            list.commands.retain(|id, doc| {
                !told.contains_key(id) || doc.inline || !doc.description.is_empty() || !doc.blocks.is_empty() || !doc.settings.is_unset()
            });
        }
    }

    fn listed_commands<'a>(&'a mut self, told: &'a IndexMap<String, Doc>) -> impl Iterator<Item = (&'a mut Doc, &'a Doc)> {
        self.commands.values_mut().flat_map(|list| list.commands.iter_mut()).filter_map(|(id, doc)| Some((doc, told.get(id)?)))
    }
}
