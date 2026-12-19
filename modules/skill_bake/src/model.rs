//! The pipeline graph as the editor sends it: nodes, edges and scripts, and the lookups every part
//! of baking shares.
use loom_contract::RoleModel;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AutoSlot {
    Roles,
    References,
    Communication,
    Models,
    Instructions,
}

impl AutoSlot {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Roles => "roles",
            Self::References => "references",
            Self::Communication => "communication",
            Self::Models => "models",
            Self::Instructions => "instructions",
        }
    }
}

/// The format a document is written in.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    #[default]
    Markdown,
    Yaml,
    Txt,
}

impl Format {
    pub(crate) fn extension(self) -> &'static str {
        match self {
            Self::Markdown => "md",
            Self::Yaml => "yaml",
            Self::Txt => "txt",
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

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Block {
    Text {
        id: String,
        #[serde(default)]
        heading: String,
        #[serde(default, skip_serializing_if = "Words::is_empty")]
        body: Words,
        /// Editor-only muted note beside the heading; never baked into the document.
        #[serde(default, skip_serializing_if = "String::is_empty")]
        note: String,
        /// Added by the user, so its heading (words, not a key) and note are theirs to edit.
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        custom: bool,
    },
    Auto {
        id: String,
        slot: AutoSlot,
        #[serde(default)]
        heading: String,
        /// Lead-in written before the injected items; empty means the slot's description from the locale.
        #[serde(default, skip_serializing_if = "Words::is_empty")]
        description: Words,
    },
}

impl Block {
    pub fn id(&self) -> &str {
        match self {
            Self::Text { id, .. } | Self::Auto { id, .. } => id,
        }
    }
}

/// The project as the editor and the host pass it. Names, paths, stacks, edges and scripts are always sent,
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
}

impl Project {
    pub(crate) fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    /// The nodes of `kind` docked under `host`, in display order.
    pub(crate) fn children<'a>(&'a self, host: &'a Node, kind: &'static str) -> impl Iterator<Item = &'a Node> + 'a {
        host.docked.iter().filter_map(move |id| self.node(id).filter(|n| n.kind == kind))
    }

    /// The project as the bake reads it: each document of the shared skill node stands as a node of its own,
    /// stacked where a host picked it in the shared skill's place, and every node has the path the graph
    /// rules write it at when it stands free (empty for one that writes no file of its own).
    pub(crate) fn expanded(&self) -> Project {
        let rules = crate::graph_rules();
        let mut p = self.clone();
        if let Some(shared) = self.nodes.iter().find(|n| n.kind == "SharedSkill") {
            p.nodes.retain(|n| n.id != shared.id);
            for host in &mut p.nodes {
                host.docked = std::mem::take(&mut host.docked)
                    .into_iter()
                    .flat_map(|id| if id == shared.id { std::mem::take(&mut host.picks) } else { vec![id] })
                    .collect();
            }
            p.nodes.extend(shared.docs.iter().cloned());
        }
        for n in &mut p.nodes {
            n.path = rules.file(n, None).unwrap_or_default();
        }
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
/// these too, split between its definition and its body (`LoomFile`).
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Node {
    pub(crate) id: String,
    pub(crate) kind: String,
    #[serde(default)]
    pub(crate) name: Words,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) key: String,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub(crate) description: Words,
    /// Where the bake writes it standing free; never stored, set by `Project::expanded` from the graph rules.
    #[serde(skip)]
    pub(crate) path: PathBuf,
    /// The format it is written in, where its kind lets it pick one; Markdown when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) format: Option<Format>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<Block>,
    #[serde(default)]
    pub(crate) stack: Vec<Item>,
    /// Child node IDs in display order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) docked: Vec<String>,
    /// Shared skill only: its documents, each a `SharedSkill` node of its own with no path, stack or children.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) docs: Vec<Node>,
    /// A host of the shared skill: the ids of its documents this host reads, in order.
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

impl Node {
    /// The key a role is addressed by, everywhere it is: its own key, else its name as it bakes.
    pub fn role_key(&self) -> &str {
        let key = self.key.trim();
        if key.is_empty() { self.name.baked().trim() } else { key }
    }

    /// The node as the user names it in messages: its name in their language, else its id.
    pub(crate) fn label(&self) -> String {
        let name = self.name.text.trim();
        if name.is_empty() { self.id.clone() } else { name.to_owned() }
    }

    /// The node's name as it bakes, trimmed.
    pub(crate) fn title(&self) -> &str {
        self.name.baked().trim()
    }

    /// Every field the user writes, by where it is, so a check can name the one that breaks.
    pub(crate) fn words(&self) -> impl Iterator<Item = (&str, &Words)> {
        [("name", &self.name), ("description", &self.description)]
            .into_iter()
            .chain(self.blocks.iter().map(|b| match b {
                Block::Text { id, body, .. } => (id.as_str(), body),
                Block::Auto { id, description, .. } => (id.as_str(), description),
            }))
            .chain(self.models.iter().map(|m| (m.key.as_str(), &m.when)))
    }

    /// Whether the node bakes as YAML.
    pub(crate) fn is_yaml(&self) -> bool {
        crate::graph_rules().format(self) == Format::Yaml
    }
}

pub(crate) fn is_skill(kind: &str) -> bool {
    matches!(kind, "Skill" | "SharedSkill")
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Item {
    pub(crate) id: String,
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

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Script {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) actions: Vec<ScriptAction>,
    #[serde(default)]
    pub(crate) reference: bool,
    pub(crate) id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) body: Option<String>,
    pub(crate) path: PathBuf,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Edge {
    pub(crate) id: String,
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
