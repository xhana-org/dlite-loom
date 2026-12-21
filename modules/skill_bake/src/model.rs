//! The loom: one shape for the `.loom` file, the editor and the bake. Each node lives in the section
//! of its kind and is named by its path there (`entry`, `roles.worker`, `skills.ask`, `commands.open`,
//! `docs.<id>`, `scripts.<id>`); a role's command list and model preferences are read as
//! `roles.<id>.commands` and `roles.<id>.modelPreferences`.
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// A place on the canvas. A node only stacked on others has none: it sits under its host.
pub type Point = [i64; 2];

/// Model key (`agent/model/effort`, or `agent/model`) → the user's memo on when the role uses it, in the
/// order the user wrote them.
pub type Preferences = IndexMap<String, Words>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Deserialize, Serialize)]
pub enum Kind {
    Entry,
    Role,
    Skill,
    Docs,
    Script,
    /// A command document (`commands.<id>`).
    CommandDoc,
    /// A role's list of command documents (`roles.<id>.commands`).
    Command,
    /// A role's model preferences (`roles.<id>.modelPreferences`).
    Model,
}

/// Each section of the loom and the kind of the nodes it holds: a node's path is `<section>.<id>`.
const SECTIONS: [(&str, Kind); 5] =
    [("roles", Kind::Role), ("skills", Kind::Skill), ("commands", Kind::CommandDoc), ("docs", Kind::Docs), ("scripts", Kind::Script)];

impl Kind {
    /// The section its nodes are written in; none for the kinds that live inside a role.
    pub(crate) fn section(self) -> Option<&'static str> {
        SECTIONS.iter().find(|(_, k)| *k == self).map(|(s, _)| *s)
    }

    /// The path of node `id` of this kind.
    pub(crate) fn path(self, id: &str) -> String {
        format!("{}.{id}", self.section().unwrap_or_default())
    }
}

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

pub(crate) static NO_WORDS: Words = Words { text: String::new(), en: None };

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

/// A block of a document: one the graph fills in (`slot`), a script's file or one of its actions, or
/// text the user writes. A node holds one block per slot; the others are known by their place.
#[derive(Clone, Deserialize, Serialize)]
#[serde(untagged)]
pub enum Block {
    Auto(AutoBlock),
    Path(PathBlock),
    Action(ActionBlock),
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

/// Script only: the file on disk agents run, or read when it is a `reference`. Only its path is held,
/// never its content.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PathBlock {
    pub path: PathBuf,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub reference: bool,
}

/// Script only: one way to run its file, named `action`.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ActionBlock {
    pub action: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub command: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub flags: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub args: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub notes: String,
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

/// The loom. Every section is written even when empty, so the editor reads it with no defaults of its own.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Loom {
    pub(crate) entry: Entry,
    #[serde(default)]
    pub(crate) roles: IndexMap<String, Role>,
    #[serde(default)]
    pub(crate) skills: IndexMap<String, Doc>,
    #[serde(default)]
    pub(crate) commands: IndexMap<String, Doc>,
    #[serde(default)]
    pub(crate) docs: IndexMap<String, Doc>,
    #[serde(default)]
    pub(crate) scripts: IndexMap<String, Doc>,
    /// Command lists and model preferences stacked on no role: kept with their place, read by no seat.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) island: Vec<Loose>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) edges: Vec<Edge>,
}

/// Where the pipeline starts. It holds no stack: what it reads is joined to it by edges.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Entry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<Block>,
    #[serde(default, skip_serializing_if = "EntrySettings::is_unset")]
    pub(crate) settings: EntrySettings,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct EntrySettings {
    /// Where file-delivered messages are written; the app's folder when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) message_directory: Option<PathBuf>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) thinking: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) rules: Vec<String>,
}

/// A role: a document its seats read, and the key they are opened by.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Role {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub(crate) description: Words,
    /// What is stacked on it, in order: node paths, and `commands` / `modelPreferences` for its own.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) stack: Vec<String>,
    /// The command documents it reads, in order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) commands: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<Block>,
    #[serde(default, skip_serializing_if = "RoleSettings::is_unset")]
    pub(crate) settings: RoleSettings,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) model_preferences: Option<Preferences>,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct RoleSettings {
    /// The language it writes in to every other agent.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) message_lang: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) thinking: String,
    /// How it delivers what it sends to other agents (`md`, `inline`, …).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) message_format: String,
    /// Its seats notify the user when a turn ends.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) notify_done: bool,
    /// Turnarounds two worker seats of this role get (`ROUND_TRIPS` when unset).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) peer_round_trips: Option<u8>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) rules: Vec<String>,
}

/// A skill, a command document, a docs node or a script: words, blocks, and for a skill what is stacked on it.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Doc {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub(crate) description: Words,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) stack: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<Block>,
    #[serde(default, skip_serializing_if = "DocSettings::is_unset")]
    pub(crate) settings: DocSettings,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct DocSettings {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) thinking: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) rules: Vec<String>,
}

/// A command list or model preferences off any role: exactly one of the two, where the user left it.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Loose {
    pub(crate) position: Point,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) commands: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) model_preferences: Option<Preferences>,
}

/// An edge is known by its two ends: one edge a way, and one a pair for roles.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Edge {
    pub(crate) from: String,
    pub(crate) to: String,
    /// Where the edge leaves and meets a card: a port counted around it from the top left.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) source_port: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) target_port: Option<u8>,
    /// Role to role only: turnarounds two worker seats of these roles get (`ROUND_TRIPS` when unset).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) round_trips: Option<u8>,
}

macro_rules! unset {
    ($($t:ty),*) => {$(impl $t { fn is_unset(&self) -> bool { *self == Self::default() } })*};
}
unset!(EntrySettings, RoleSettings, DocSettings);

/// What a node is, as the bake reads it.
#[derive(Clone, Copy)]
pub(crate) enum Of<'a> {
    Entry(&'a Entry),
    Role(&'a Role),
    Doc(&'a Doc),
    /// A role's command list.
    Commands(&'a [String]),
    /// A role's model preferences.
    Models(&'a Preferences),
}

/// One node, by its path.
#[derive(Clone)]
pub(crate) struct Node<'a> {
    pub(crate) path: String,
    pub(crate) kind: Kind,
    pub(crate) of: Of<'a>,
}

impl<'a> Node<'a> {
    pub(crate) fn description(&self) -> &'a Words {
        match self.of {
            Of::Role(r) => &r.description,
            Of::Doc(d) => &d.description,
            _ => &NO_WORDS,
        }
    }

    pub(crate) fn blocks(&self) -> &'a [Block] {
        match self.of {
            Of::Entry(e) => &e.blocks,
            Of::Role(r) => &r.blocks,
            Of::Doc(d) => &d.blocks,
            _ => &[],
        }
    }

    pub(crate) fn stack(&self) -> &'a [String] {
        match self.of {
            Of::Role(r) => &r.stack,
            Of::Doc(d) => &d.stack,
            _ => &[],
        }
    }

    /// The language it thinks in, and the rules it keeps.
    pub(crate) fn instructions(&self) -> (&'a str, &'a [String]) {
        match self.of {
            Of::Entry(e) => (&e.settings.thinking, &e.settings.rules),
            Of::Role(r) => (&r.settings.thinking, &r.settings.rules),
            Of::Doc(d) => (&d.settings.thinking, &d.settings.rules),
            _ => ("", &[]),
        }
    }

    /// Every field the user writes, by where it is, so a check can name the one that breaks.
    pub(crate) fn words(&self) -> impl Iterator<Item = (String, &'a Words)> + 'a {
        let models = match self.of {
            Of::Models(p) => Some(p),
            _ => None,
        };
        std::iter::once(("description".to_owned(), self.description()))
            .chain(self.blocks().iter().enumerate().flat_map(|(i, b)| {
                let at = |field: &str| format!("block {} · {field}", i + 1);
                match b {
                    Block::Text(t) => vec![(at("title"), &t.title), (at("body"), &t.body)],
                    Block::Auto(a) => vec![(at("title"), &a.title), (at("description"), &a.description)],
                    Block::Path(_) | Block::Action(_) => vec![],
                }
            }))
            .chain(models.into_iter().flatten().map(|(key, when)| (key.clone(), when)))
    }
}

/// Whether `id` may name a node in its section: lowercase letters, digits and `-`, starting with a letter, up to 64.
pub(crate) fn is_node_id(id: &str) -> bool {
    id.len() <= 64 && id.starts_with(|c: char| c.is_ascii_lowercase()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// The stack word for a role's own command list.
pub(crate) const COMMANDS: &str = "commands";
/// The stack word for a role's own model preferences.
pub(crate) const MODELS: &str = "modelPreferences";

impl Loom {
    /// The section of documents of `kind`, for the kinds that have one.
    pub(crate) fn section(&self, kind: Kind) -> Option<&IndexMap<String, Doc>> {
        match kind {
            Kind::Skill => Some(&self.skills),
            Kind::CommandDoc => Some(&self.commands),
            Kind::Docs => Some(&self.docs),
            Kind::Script => Some(&self.scripts),
            _ => None,
        }
    }

    /// The node at `path`.
    pub(crate) fn node(&self, path: &str) -> Option<Node<'_>> {
        let node = |kind, of| Some(Node { path: path.to_owned(), kind, of });
        if path == "entry" {
            return node(Kind::Entry, Of::Entry(&self.entry));
        }
        let (section, rest) = path.split_once('.')?;
        let kind = SECTIONS.iter().find(|(s, _)| *s == section)?.1;
        if kind != Kind::Role {
            return node(kind, Of::Doc(self.section(kind)?.get(rest)?));
        }
        let (id, own) = rest.split_once('.').map_or((rest, None), |(id, own)| (id, Some(own)));
        let role = self.roles.get(id)?;
        match own {
            None => node(Kind::Role, Of::Role(role)),
            Some(COMMANDS) => node(Kind::Command, Of::Commands(role.commands.as_deref()?)),
            Some(MODELS) => node(Kind::Model, Of::Models(role.model_preferences.as_ref()?)),
            Some(_) => None,
        }
    }

    /// Every node in file order: the entry, each role with its command list and model preferences,
    /// then each section's documents.
    pub(crate) fn nodes(&self) -> impl Iterator<Item = Node<'_>> + '_ {
        let roles = self.roles.keys().flat_map(move |id| {
            let path = Kind::Role.path(id);
            [path.clone(), format!("{path}.{COMMANDS}"), format!("{path}.{MODELS}")]
        });
        let docs = [Kind::Skill, Kind::CommandDoc, Kind::Docs, Kind::Script]
            .into_iter()
            .flat_map(move |kind| self.section(kind).into_iter().flat_map(|s| s.keys()).map(move |id| kind.path(id)));
        std::iter::once("entry".to_owned()).chain(roles).chain(docs).filter_map(move |path| self.node(&path))
    }

    /// The roles, each by its path.
    pub(crate) fn roles(&self) -> impl Iterator<Item = (String, &Role)> + '_ {
        self.roles.iter().map(|(id, role)| (Kind::Role.path(id), role))
    }
}
