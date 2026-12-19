//! Bakes a pipeline graph into the documents seats read, and keeps the graph's file and rules.
//!
//! Baking one node: `slots` gathers what its auto blocks list (connections, docked skills, its own
//! instructions), then `render` writes the entries and the blocks as Markdown.
mod communication;
mod external;
mod graph;
mod instructions;
mod loom_sections;
mod model;
mod output;
mod phrases;
mod project_file;
mod render;
mod seed;
mod serve;
mod slots;
mod wiring;

pub use external::{External, inspect_files, run_local};
pub use graph::{GraphRules, graph_rules};
pub use model::{AutoSlot, Block, Project};
pub use output::{Output, SlotItem};
pub use loom_sections::LoomFile;
pub use project_file::{Document, Invalid, Layout, Layouts, VERSION};
pub use serve::{LoomFiles, Refused, ServedLooms};
pub use seed::{Locale, SlotDescriptions, Templates, default_blocks, locale, locales, templates};

/// The presets the app ships, by the language their text is written in: `default.<lang>.loom`.
const PRESETS: &[(&str, &str)] = &[("ko", include_str!("../default.ko.loom"))];

/// The pipeline a new user starts from: the preset written in their language, else the first one shipped.
pub fn default_preset(lang: &str) -> &'static str {
    PRESETS.iter().find(|(l, _)| *l == lang).unwrap_or(&PRESETS[0]).1
}

/// The document of node `id`, with the items each auto slot holds, the issues found on the way and
/// the command seats read it by, when some role's seats read it.
pub fn bake(project: &Project, id: &str) -> Output {
    let project = project.expanded();
    Output { read: serve::read_command(&project, id), ..bake_node(&project, id) }
}

/// [`bake`] on a project already [`Project::expanded`].
pub(crate) fn bake_node(project: &Project, id: &str) -> Output {
    let mut out = Output::default();
    let Some(node) = project.node(id) else {
        out.issue("NODE", id, 1, 1);
        return out;
    };
    let defaults;
    let blocks = if node.blocks.is_empty() {
        defaults = default_blocks(&node.kind);
        &defaults
    } else {
        &node.blocks
    };
    let slots = render::slot_items(slots::collect(project, node, &mut out));
    out.text = render::document(node, blocks, &slots);
    out.slots = slots;
    out
}

#[cfg(test)]
mod tests;
