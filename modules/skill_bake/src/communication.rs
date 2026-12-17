//! What a node writes in to every agent it talks to: its own language and format, the same for each peer.
use crate::model::{Feature, Node, Project};
use crate::phrases::{fill, phrases};

/// The language a node writes in to other agents; empty when unset.
pub(crate) fn message_language(node: &Node) -> &str {
    node.stack
        .iter()
        .find_map(|item| match &item.feature {
            Feature::MessageLang(value) => Some(value.trim()),
            _ => None,
        })
        .unwrap_or_default()
}

/// How a node delivers everything it sends to other agents, from its message format setting (`md` when unset).
pub(crate) fn message_format(p: &Project, node: &Node) -> String {
    let kind = node
        .stack
        .iter()
        .find_map(|item| match &item.feature {
            Feature::MessageFormat(value) if !value.trim().is_empty() => Some(value.trim()),
            _ => None,
        })
        .unwrap_or("md");
    let words = phrases();
    if kind == "inline" {
        return words.format_inline.clone();
    }
    let directory = p.message_directory.clone().unwrap_or_else(loom_storage_io::default_message_directory);
    let extension = words.formats.get(kind).map_or(kind, String::as_str);
    let path = directory.join(format!("*.{extension}"));
    fill(&words.format_file, &[("path", &path.display().to_string())])
}
