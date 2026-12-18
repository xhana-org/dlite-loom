//! The pipeline graph as the editor sends it: nodes, edges, scripts and the model catalog, and the
//! lookups every part of baking shares.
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
#[derive(Deserialize, Serialize)]
pub struct Project {
    /// Where file-delivered messages are written.
    #[serde(default, rename = "messageDirectory", skip_serializing_if = "Option::is_none")]
    pub(crate) message_directory: Option<PathBuf>,
    pub(crate) nodes: Vec<Node>,
    #[serde(default)]
    pub(crate) edges: Vec<Edge>,
    #[serde(default)]
    pub(crate) scripts: Vec<Script>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) catalog: Vec<Provider>,
}

impl Project {
    pub(crate) fn node(&self, id: &str) -> Option<&Node> {
        self.nodes.iter().find(|n| n.id == id)
    }

    /// The nodes of `kind` docked under `host`, in display order.
    pub(crate) fn children<'a>(&'a self, host: &'a Node, kind: &'static str) -> impl Iterator<Item = &'a Node> + 'a {
        host.docked.iter().filter_map(move |id| self.node(id).filter(|n| n.kind == kind))
    }

    /// The model nodes docked under a role; other kinds hold none.
    pub(crate) fn docked_models<'a>(&'a self, role: &'a Node) -> impl Iterator<Item = &'a Node> + 'a {
        self.children(role, "Model").filter(move |_| role.kind == "Role")
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Provider {
    name: String,
    models: Vec<CatalogModel>,
}

#[derive(Clone, Deserialize, Serialize)]
struct CatalogModel {
    name: String,
    #[serde(default)]
    efforts: Vec<Effort>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    when: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Effort {
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    when: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Choice {
    provider: String,
    model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    effort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    when: Option<String>,
    /// Unchecked: the note is kept but the model is not offered.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) off: bool,
}

impl Choice {
    /// The model a new chat may start with: checked, and naming both its agent and its model.
    pub(crate) fn offered(&self) -> Option<crate::chat::RoleModel> {
        (!self.off && !self.provider.is_empty() && !self.model.is_empty()).then(|| crate::chat::RoleModel {
            provider: self.provider.clone(),
            model: self.model.clone(),
            effort: self.effort.clone().unwrap_or_default(),
            when: self.when.clone(),
        })
    }

    pub(crate) fn name(&self) -> String {
        [Some(&self.provider), Some(&self.model), self.effort.as_ref()]
            .into_iter()
            .flatten()
            .filter(|s| !s.is_empty())
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join("/")
    }

    /// A note written on the choice wins; otherwise the catalog's note for that effort or model.
    pub(crate) fn when<'a>(&'a self, catalog: &'a [Provider]) -> Option<&'a str> {
        let note = |s: &'a Option<String>| s.as_deref().map(str::trim).filter(|s| !s.is_empty());
        note(&self.when).or_else(|| {
            let model = catalog
                .iter()
                .find(|p| p.name == self.provider)?
                .models
                .iter()
                .find(|m| m.name == self.model)?;
            let effort = self.effort.as_ref().and_then(|e| model.efforts.iter().find(|x| &x.name == e));
            effort.and_then(|e| note(&e.when)).or_else(|| note(&model.when))
        })
    }
}

/// A node as the editor and the host pass it, and the one list of its fields: the `.loom` file writes
/// these too, split between its definition and its body (`LoomFile`).
#[derive(Deserialize, Serialize)]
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
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) yaml: bool,
    #[serde(default)]
    pub(crate) path: PathBuf,
    #[serde(default)]
    pub(crate) model: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<Block>,
    #[serde(default)]
    pub(crate) stack: Vec<Item>,
    /// Child node IDs in display order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) docked: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) choices: Vec<Choice>,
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
        [("name", &self.name), ("description", &self.description)].into_iter().chain(self.blocks.iter().map(|b| match b {
            Block::Text { id, body, .. } => (id.as_str(), body),
            Block::Auto { id, description, .. } => (id.as_str(), description),
        }))
    }

    /// Whether the node bakes as YAML: marked so, or its path says so.
    pub(crate) fn is_yaml(&self) -> bool {
        self.yaml
            || self
                .path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("yaml") || ext.eq_ignore_ascii_case("yml"))
    }

    /// Where a skill docked under this node is installed: `<role key>-skills/<file>`, `entry-skills` for a non-role.
    pub(crate) fn skill_path(&self, skill: &Node) -> PathBuf {
        let raw = if self.kind == "Role" { self.role_key() } else { "entry" };
        let slug: String = raw
            .trim()
            .chars()
            .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
            .collect();
        let folder = if slug.is_empty() { "role".to_owned() } else { slug };
        let file = skill.path.file_name().map(PathBuf::from).unwrap_or_else(|| skill.path.clone());
        PathBuf::from(format!("{folder}-skills")).join(file)
    }
}

pub(crate) fn is_skill(kind: &str) -> bool {
    matches!(kind, "Shared" | "Skill" | "SharedSkill")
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
