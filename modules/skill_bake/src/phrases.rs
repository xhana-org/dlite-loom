//! The English sentences skill_bake writes into documents, with `{name}` slots. The content is
//! `instruction-phrases.json`; they are instructions to agents, so they do not follow the UI locale.
use serde::Deserialize;
use std::collections::BTreeMap;
use std::sync::OnceLock;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Phrases {
    /// The entry's rule for input outside the pipeline, ahead of its other instructions.
    pub(crate) entry_rule: String,
    pub(crate) reference: String,
    pub(crate) script: String,
    pub(crate) script_action: String,
    pub(crate) thinking: String,
    /// How a node delivers what it sends to other agents: a file of `{format}` in `{directory}`, or inline.
    pub(crate) format_file: String,
    pub(crate) format_inline: String,
    /// How a role's seat reaches its peers: the `xhana` commands, ahead of the peers it lists.
    pub(crate) xhana: String,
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
