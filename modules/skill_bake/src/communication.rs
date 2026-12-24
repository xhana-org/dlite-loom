//! What a node writes in to every agent it talks to: its own language and format, the same for each peer.
use crate::model::{Preset, Node, Of};
use crate::phrases::{fill, phrases};

/// The language a node writes in to other agents; empty when unset.
pub(crate) fn message_language<'a>(node: &Node<'a>) -> &'a str {
    match node.of {
        Of::Role(r) => r.settings.message_lang.trim(),
        _ => "",
    }
}

/// How a node delivers everything it sends to other agents, from its message format setting (`md` when unset).
pub(crate) fn message_format(p: &Preset, node: &Node) -> String {
    let kind = match node.of {
        Of::Role(r) if !r.settings.message_format.trim().is_empty() => r.settings.message_format.trim(),
        _ => "md",
    };
    let words = phrases();
    if kind == "inline" {
        return words.format_inline.clone();
    }
    let directory = p.entry.settings.message_directory.clone().unwrap_or_else(loom_storage_io::default_message_directory);
    let extension = words.formats.get(kind).map_or(kind, String::as_str);
    let path = directory.join(format!("*.{extension}"));
    fill(&words.format_file, &[("path", &path.display().to_string())])
}
