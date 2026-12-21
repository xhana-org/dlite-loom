//! Bakes a pipeline graph into the documents seats read, and keeps the graph's file and rules.
//!
//! Baking one node: `slots` gathers what its auto blocks list (connections, what it reads as its own,
//! its own settings), then `render` writes the entries and the blocks as Markdown.
mod communication;
mod english;
mod external;
mod graph;
mod model;
mod output;
mod phrases;
mod project_file;
mod render;
mod seed;
mod serve;
mod slots;
mod wiring;

pub use english::Matched;
pub use external::{External, inspect_files, run_local};
pub use graph::{GraphRules, graph_rules};
pub use model::{AutoSlot, Block, Kind, Loom};
pub use output::{Output, SlotItem};
pub use project_file::{Invalid, Layout, Layouts, VERSION};
pub use serve::{LoomFiles, Refused, ServedLooms};
pub use seed::{Templates, default_blocks, templates};

/// The presets the app ships, by the language their text is written in: `default.<lang>.loom`.
const PRESETS: &[(&str, &str)] = &[("ko", include_str!("../default.ko.loom"))];

/// The pipeline a new user starts from: the preset written in their language, else the first one shipped.
pub fn default_preset(lang: &str) -> &'static str {
    PRESETS.iter().find(|(l, _)| *l == lang).unwrap_or(&PRESETS[0]).1
}

/// The document of node `path`, with the items each auto slot holds, the issues found on the way and
/// the command seats read it by, when some role's seats read it.
pub(crate) fn bake(loom: &Loom, path: &str) -> Output {
    Output { read: serve::read_command(loom, path), ..bake_node(loom, path) }
}

pub(crate) fn bake_node(loom: &Loom, path: &str) -> Output {
    let mut out = Output::default();
    let Some(node) = loom.node(path) else {
        out.issue("NODE", path, 1, 1);
        return out;
    };
    let defaults;
    let blocks = if node.blocks().is_empty() {
        defaults = default_blocks(node.kind);
        &defaults
    } else {
        node.blocks()
    };
    // A script's actions run its file, so they need one.
    let file = blocks.iter().find_map(|b| if let Block::Path(p) = b { Some(p) } else { None });
    let acts = blocks.iter().any(|b| matches!(b, Block::Action(_)));
    if file.is_some_and(|f| f.path.as_os_str().is_empty()) || (acts && file.is_none()) {
        out.issue("SCRIPT_PATH", path, 1, 1);
    }
    let slots = render::slot_items(slots::collect(loom, &node, &mut out));
    out.text = render::document(&node, blocks, &slots);
    let shown = blocks.iter().filter_map(|b| if let Block::Auto(a) = b { slots.get(a.slot.as_str()) } else { None });
    out.names = shown.flatten().filter_map(|item| item.target.clone()).collect();
    out.slots = slots;
    out
}

#[cfg(test)]
mod tests;
