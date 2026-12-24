//! The English sentences skill_bake writes into documents, with `{name}` slots. The content is
//! `instruction-phrases.json`; they are instructions to agents, so they do not follow the UI locale.
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::OnceLock;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Phrases {
    pub(crate) inline_commands: String,
    pub(crate) linked_commands: String,
    pub(crate) thinking: String,
    /// How a node delivers what it sends to other agents: files at `{path}` (the folder and the
    /// format's extension, which says all), or inline.
    pub(crate) format_file: String,
    pub(crate) format_inline: String,
    /// A plugin's values: their title, how a seat writes its own in `{form}` and to which file, and
    /// where it reads those a program writes.
    pub(crate) plugin_values: String,
    pub(crate) plugin_write: String,
    pub(crate) plugin_file: String,
    pub(crate) plugin_read: String,
    /// Where a docs node's records are kept, in `{path}`: the title and the line of its last block.
    pub(crate) record: String,
    pub(crate) record_file: String,
    /// The file extension of each message format.
    pub(crate) formats: BTreeMap<String, String>,
}

pub(crate) fn phrases() -> &'static Phrases {
    static DATA: OnceLock<Phrases> = OnceLock::new();
    DATA.get_or_init(|| serde_json::from_str(include_str!("../instruction-phrases.json")).expect("instruction-phrases.json"))
}

/// Fills a phrase's `{name}` slots.
pub(crate) fn fill(phrase: &str, values: &[(&str, &str)]) -> String {
    values.iter().fold(phrase.to_owned(), |text, (name, value)| text.replace(&format!("{{{name}}}"), value))
}
