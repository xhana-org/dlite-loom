//! Bakes a pipeline graph into the documents agents read, and keeps the graph's file, rules and export.
//!
//! Baking one node: `slots` gathers what its auto blocks list (connections, docked skills, its own
//! instructions), then `render` writes the entries and the blocks as Markdown or YAML.
mod bundle;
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
mod slots;
mod wiring;

pub use bundle::{ExportPlan, Manifest, export_bundle, plan_export, publish_entries, publish_manifest};
pub use external::{External, inspect_files, run_local};
pub use graph::{GraphRules, graph_rules};
pub use model::{AutoSlot, Block, Project};
pub use output::{Output, SlotItem};
pub use loom_sections::LoomFile;
pub use project_file::{Document, Invalid, Layout, Layouts, VERSION};
pub use seed::{Locale, SlotDescriptions, Templates, default_blocks, locale, locales, templates};

/// The presets the app ships, by the language their text is written in: `default.<lang>.loom`.
const PRESETS: &[(&str, &str)] = &[("ko", include_str!("../default.ko.loom"))];

/// The pipeline a new user starts from: the preset written in their language, else the first one shipped.
pub fn default_preset(lang: &str) -> &'static str {
    PRESETS.iter().find(|(l, _)| *l == lang).unwrap_or(&PRESETS[0]).1
}

/// The document of node `id` for a user who works in `lang`, with the items each auto slot holds and the issues found on the way.
pub fn bake(project: &Project, lang: &str, id: &str) -> Output {
    let mut out = Output::default();
    let Some(node) = project.node(id) else {
        out.issue("NODE", id, 1, 1);
        return out;
    };
    // Words still waiting for their English bake as their own text; the user sees which field before it publishes.
    for (field, words) in node.words() {
        if words.untranslated(lang == "en") {
            out.issue("EN", field, 1, 1);
        }
    }
    let yaml = node.is_yaml();
    let defaults;
    let blocks = if node.blocks.is_empty() {
        defaults = default_blocks(&node.kind, yaml);
        &defaults
    } else {
        &node.blocks
    };
    let slots = render::slot_items(slots::collect(project, node, &mut out), yaml);
    out.text = render::document(node, blocks, &slots, yaml);
    out.slots = slots;
    out
}

#[cfg(test)]
mod tests;
