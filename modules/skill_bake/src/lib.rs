//! Bakes a pipeline graph into the documents seats read, and keeps the graph's file and rules.
//!
//! Baking one node: `slots` gathers what its auto blocks list (connections, what it reads as its own,
//! its own settings), then `render` writes the entries and the blocks as Markdown.
mod builtin;
mod communication;
mod english;
mod graph;
mod model;
mod output;
mod phrases;
mod plugins;
mod project_file;
mod records;
mod render;
mod seed;
mod serve;
mod slots;
mod extension_builder;
mod wiring;

pub use english::{Matched, Stale};
pub use graph::{GraphRules, graph_rules};
pub use model::{AutoSlot, Block, Kind, Preset};
pub use output::{Output, SlotItem};
pub use plugins::{GUIDE_VERSION, Guide, Listed, Offer, Standing, Values};
pub use project_file::{Invalid, Layout, Layouts, VERSION};
pub use serve::{Draft, PresetFiles, Refused, SHIPPED, ServedPresets};
pub use extension_builder::{Joined, EXTENSION_BUILDER};
pub use seed::{Templates, default_blocks, templates};

/// The presets the app ships, by the language their text is written in: `default_preset.<lang>.toml`.
const PRESETS: &[(&str, &str)] = &[("ko", include_str!("../default_preset.ko.toml"))];

/// The pipeline a new user starts from: the preset written in their language, else the first one shipped.
pub fn default_preset(lang: &str) -> &'static str {
    PRESETS.iter().find(|(l, _)| *l == lang).unwrap_or(&PRESETS[0]).1
}

/// The document of node `path`, with the items each auto slot holds, the issues found on the way and
/// the command seats read it by, when some role's seats read it.
pub(crate) fn bake(preset: &Preset, path: &str) -> Output {
    Output { read: serve::read_command(preset, path), ..bake_node(preset, path) }
}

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
