//! The pipeline graph as the editor sends it: nodes, edges and scripts, and the lookups every part
//! of baking shares.
use loom_contract::RoleModel;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AutoSlot {
    Roles,
    References,
    Commands,
    Scripts,
    Communication,
    Models,
    Instructions,
}

impl AutoSlot {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Roles => "roles",
            Self::References => "references",
            Self::Commands => "commands",
            Self::Scripts => "scripts",
            Self::Communication => "communication",
            Self::Models => "models",
            Self::Instructions => "instructions",
        }
    }
}

/// Words a user writes: `text`, the truth, in whatever language the user wrote it; `en`, an English
/// translation the user may add, which bakes in place of the text.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Words {
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub en: Option<String>,
}

impl Words {
    /// What bakes: the English translation where there is one, else the text itself.
    pub fn baked(&self) -> &str {
        self.en.as_deref().filter(|en| !en.trim().is_empty()).unwrap_or(&self.text)
    }

    /// What the user reads: the text as they wrote it.
    pub(crate) fn written(&self) -> &str {
        &self.text
    }

    pub(crate) fn is_empty(&self) -> bool {
        self.text.is_empty() && self.en.is_none()
    }
}

/// A block of a document: one the graph fills in (`slot`), or text the user writes. A node holds one block
/// per slot; text blocks are known by their place.
#[derive(Clone, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Block {
    Auto(AutoBlock),
    Text(TextBlock),
}

/// Items the graph fills in, under a title.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct AutoBlock {
    pub slot: AutoSlot,
    /// Its title; empty means the slot's own from the locale.
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub title: Words,
    /// Lead-in written before the injected items; empty means the slot's description from the locale.
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub description: Words,
}

/// Text the user writes: a title (none for a bare body) and a body, both words like any other.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct TextBlock {
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub title: Words,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub body: Words,
    /// Editor-only muted note beside the title; never baked into the document.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
}

/// The project as the editor and the host pass it. Names, stacks, edges and scripts are always sent,
/// so the editor reads them with no defaults of its own; the `.loom` file leaves empty ones out (`LoomFile`).
#[derive(Clone, Deserialize, Serialize)]
pub struct Project {
    /// Where file-delivered messages are written.
    #[serde(default, rename = "messageDirectory", skip_serializing_if = "Option::is_none")]
    pub(crate) message_directory: Option<PathBuf>,
    pub(crate) nodes: Vec<Node>,
    #[serde(default)]
    pub(crate) edges: Vec<Edge>,
    #[serde(default)]
    pub(crate) scripts: Vec<Script>,
    /// The command documents, each a `Command` node of its own with only its words; a command node
    /// reads the ones it picks.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) commands: Vec<Node>,
}

impl Project {
    pub(crate) fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    /// The nodes of `kind` docked under `host`, in display order.
    pub(crate) fn children<'a>(&'a self, host: &'a Node, kind: &'static str) -> impl Iterator<Item = &'a Node> + 'a {
        host.docked.iter().filter_map(move |id| self.node(id).filter(|n| n.kind == kind))
    }

    /// The project as the bake reads it: each command node gives way to the documents it picks, each a
    /// node of its own stacked in its place.
    pub(crate) fn expanded(&self) -> Project {
        let mut p = self.clone();
        let picks: std::collections::HashMap<&str, &[String]> =
            self.nodes.iter().filter(|n| n.kind == "Command").map(|n| (n.id.as_str(), n.picks.as_slice())).collect();
        p.nodes.retain(|n| n.kind != "Command");
        for host in &mut p.nodes {
            host.docked = std::mem::take(&mut host.docked)
                .into_iter()
                .flat_map(|id| match picks.get(id.as_str()) {
                    Some(docs) => docs.to_vec(),
                    None => vec![id],
                })
                .collect();
        }
        p.nodes.append(&mut p.commands);
        p
    }

    /// The model nodes docked under a role; other kinds hold none.
    pub(crate) fn docked_models<'a>(&'a self, role: &'a Node) -> impl Iterator<Item = &'a Node> + 'a {
        self.children(role, "Model").filter(move |_| role.kind == "Role")
    }

    /// The models checked for a role, each with its memo as `face` reads it: the user's text where the
    /// user reads it, `Words::baked` in the documents an agent reads.
    pub(crate) fn checked(&self, role: &Node, face: fn(&Words) -> &str) -> Vec<RoleModel<String>> {
        self.docked_models(role)
            .flat_map(|n| &n.models)
            .map(|m| RoleModel {
                key: m.key.trim().to_owned(),
                when: Some(face(&m.when).trim()).filter(|w| !w.is_empty()).map(str::to_owned),
            })
            .collect()
    }
}

/// A model checked for a role: its key, the path the model dialog shows (`agent/model/effort`, or
/// `agent/model`), and the user's memo on when that role uses it.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ModelEntry {
    pub(crate) key: String,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub(crate) when: Words,
}

/// A node as the editor and the host pass it, and the one list of its fields: the `.loom` file writes
/// these too, split between its definition and its body (`LoomFile`). Its id is its name: what the
/// editor shows, what a document is read by (`xhana read <id>`) and, for a role, the key it is addressed by.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Node {
    pub(crate) id: String,
    pub(crate) kind: String,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub(crate) description: Words,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<Block>,
    #[serde(default)]
    pub(crate) stack: Vec<Item>,
    /// Child node IDs in display order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) docked: Vec<String>,
    /// Command only: the ids of the command documents it reads, in order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) picks: Vec<String>,
    /// Model only: the models checked for the role it is stacked on.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) models: Vec<ModelEntry>,
    /// Role only: turnarounds two worker seats of this role get (`ROUND_TRIPS` when unset).
    #[serde(rename = "peerRoundTrips", default, skip_serializing_if = "Option::is_none")]
    pub(crate) peer_round_trips: Option<u8>,
    /// Role only: its seats notify the user when a turn ends.
    #[serde(rename = "notifyDone", default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) notify_done: bool,
}

/// Whether `id` may name a node: lowercase letters, digits and `-`, starting with a letter, up to 64,
/// then an optional `_<n>` that a copy takes (`model`, `model_1`).
pub(crate) fn is_node_id(id: &str) -> bool {
    let (base, copy) = id.rsplit_once('_').map_or((id, None), |(base, n)| (base, Some(n)));
    base.len() <= 64
        && base.starts_with(|c: char| c.is_ascii_lowercase())
        && base.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        && copy.map_or(true, |n| !n.is_empty() && !n.starts_with('0') && n.bytes().all(|b| b.is_ascii_digit()))
}

impl Node {
    /// Every field the user writes, by where it is, so a check can name the one that breaks.
    pub(crate) fn words(&self) -> impl Iterator<Item = (String, &Words)> {
        std::iter::once(("description".to_owned(), &self.description))
            .chain(self.blocks.iter().enumerate().flat_map(|(i, b)| {
                let at = |field: &str| format!("block {} · {field}", i + 1);
                match b {
                    Block::Text(t) => vec![(at("title"), &t.title), (at("body"), &t.body)],
                    Block::Auto(a) => vec![(at("title"), &a.title), (at("description"), &a.description)],
                }
            }))
            .chain(self.models.iter().map(|m| (m.key.clone(), &m.when)))
    }
}

#[derive(Clone, Deserialize, Serialize)]
/// One entry of a node's stack, known by its place in it.
pub(crate) struct Item {
    #[serde(flatten)]
    pub(crate) feature: Feature,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) action: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "kind", content = "value")]
pub(crate) enum Feature {
    Thinking(String),
    /// The language the node writes in to every other agent.
    MessageLang(String),
    /// How the node delivers what it sends to other agents (`md`, `inline`, …).
    MessageFormat(String),
    Rule(String),
    Script(String),
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct ScriptAction {
    pub(crate) id: String,
    pub(crate) name: String,
    #[serde(default)]
    pub(crate) command: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) notes: String,
    pub(crate) flags: String,
    pub(crate) args: String,
}

/// A script on disk the agents are told to run or read. Only its path is held, never its content: a field
/// it doesn't have is dropped on reading, so a written `.loom` never carries code.
#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Script {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) actions: Vec<ScriptAction>,
    #[serde(default)]
    pub(crate) reference: bool,
    pub(crate) id: String,
    pub(crate) path: PathBuf,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
/// An edge is known by its two ends: one edge a way, and one a pair for roles.
pub(crate) struct Edge {
    pub(crate) from: String,
    pub(crate) to: String,
    /// Where the edge leaves and meets a card: a port counted around it from the top left.
    #[serde(rename = "sourcePort", default, skip_serializing_if = "Option::is_none")]
    pub(crate) source_port: Option<u8>,
    #[serde(rename = "targetPort", default, skip_serializing_if = "Option::is_none")]
    pub(crate) target_port: Option<u8>,
    /// Role to role only: turnarounds two worker seats of these roles get (`ROUND_TRIPS` when unset).
    #[serde(rename = "roundTrips", default, skip_serializing_if = "Option::is_none")]
    pub(crate) round_trips: Option<u8>,
}
