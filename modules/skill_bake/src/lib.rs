//! Bakes a pipeline graph into the documents seats read, and keeps the graph's file and rules.
//!
//! Baking one node: `slots` gathers what its auto blocks list (connections, what it reads as its own,
//! its own settings), then `render` writes the entries and the blocks as Markdown.
/// The files of a preset in a folder of this module's, compiled in.
macro_rules! shipped {
    ($folder:literal: $($file:literal),* $(,)?) => { &[$(($file, include_str!(concat!("../", $folder, "/", $file)))),*] };
}

mod communication;
mod english;
mod files;
mod graph;
mod model;
mod output;
mod phrases;
mod plugins;
mod project_file;
mod render;
mod seed;
mod serve;
mod slots;
mod system_preset;
mod wiring;

pub use english::{Matched, Stale};
pub use files::{Loom, Loose, NodeFile};
pub use graph::{GraphRules, graph_rules};
pub use model::{AutoSlot, Kind, Preset};
pub use output::{Output, SlotItem};
pub use plugins::{Guide, Listed, Offer, Placed, Standing};
pub use project_file::Invalid;
pub use serve::{PresetFiles, Refused, SHIPPED, ServedPresets};
pub use system_preset::{SECURITY_REVIEW, SECURITY_REVIEW_ROLE, SHIPPED_COMMANDS};
pub use seed::{Templates, default_blocks, templates};

/// A preset's files as the app ships them: each one's place in the preset's folder, and its text.
pub type Shipped = &'static [(&'static str, &'static str)];

/// The presets the app ships, by the language their text is written in: `system_context/default_preset.<lang>/`. They are
/// compiled in and never written: what a user edits is a copy of one, in the app's data.
const PRESETS: &[(&str, Shipped)] = &[("ko", shipped!["system_context/default_preset.ko":
    "pipeline.loom",
    "entry.toml",
    "roles/orchestrator.toml",
    "roles/worker.toml",
    "roles/reviewer.toml",
    "roles/harnesser.toml",
    "roles/architect.toml",
    "roles/builder.toml",
    "skills/delegate.toml",
    "skills/manage.toml",
    "skills/report.toml",
    "skills/plugin-authoring.toml",
    "skills/skill-authoring.toml",
    "docs/user-pref.toml",
    "roles/orchestrator.commands.toml",
    "roles/worker.commands.toml",
    "roles/builder.commands.toml",
    "commands.toml",
    "roles/orchestrator.plugins.toml",
    "roles/worker.modelPref.toml",
])];

/// The pipeline a new user starts from: the preset written in their language, else the first one shipped.
pub fn default_preset(lang: &str) -> Shipped {
    PRESETS.iter().find(|(l, _)| *l == lang).unwrap_or(&PRESETS[0]).1
}

/// The document of node `path` and those that come with it, with the items each auto slot holds, the issues found
/// on the way and the command seats read it by, when some role's seats read it.
pub(crate) fn bake(preset: &Preset, path: &str) -> Output {
    let mut out = Output { read: serve::read_command(preset, path), ..bake_node(preset, path) };
    for doc in preset.node(path).into_iter().flat_map(|node| slots::included(preset, &node)) {
        out.text.push('\n');
        out.text.push_str(&bake_node(preset, &doc.path).text);
    }
    out
}

/// The document of node `path` alone.
pub(crate) fn bake_node(preset: &Preset, path: &str) -> Output {
    let mut out = Output::default();
    let Some(node) = preset.node(path) else {
        out.issue("NODE", path, 1, 1);
        return out;
    };
    let slots = render::slot_items(slots::collect(preset, &node, &mut out));
    out.text = render::document(&node, &slots);
    out.slots = slots;
    out
}

#[cfg(test)]
mod tests;
