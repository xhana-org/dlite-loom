//! The preset: one shape for the `.toml` file, the editor and the bake. Each node lives in the section
//! of its kind and is named by its path there (`entry`, `roles.worker`, `skills.ask`, `commands.open`,
//! `docs.<id>`, `plugins.<id>`); the lists a role holds of its own (`OWN`) are
//! read as `roles.<id>.<word>`.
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
    /// The document of a plugin on the user's computer, by its folder's name (`plugins.<name>`).
    PluginDoc,
    /// A command document (`commands.<id>`).
    CommandDoc,
    /// A role's list of command documents (`roles.<id>.commands`).
    Command,
    /// A role's model preferences (`roles.<id>.modelPreferences`).
    Model,
}

/// Each section of the preset and the kind of the nodes it holds: a node's path is `<section>.<id>`.
const SECTIONS: [(&str, Kind); 5] =
    [("roles", Kind::Role), ("skills", Kind::Skill), ("commands", Kind::CommandDoc), ("docs", Kind::Docs), ("plugins", Kind::PluginDoc)];

/// The stack word for a role's own model preferences.
pub(crate) const MODELS: &str = "modelPreferences";
/// The lists a role holds of its own, one of each: the word for it in the role's stack, which is also its
/// field, and its kind.
pub(crate) const OWN: [(&str, Kind); 2] = [("commands", Kind::Command), (MODELS, Kind::Model)];

/// The kind of list a stack's word stands for; `None` for a path.
pub(crate) fn own_kind(word: &str) -> Option<Kind> {
    OWN.iter().find(|(w, _)| *w == word).map(|(_, kind)| *kind)
}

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
    Plugins,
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
            Self::Plugins => "plugins",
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

/// A block of a document: one the graph fills in (`slot`), or text the user writes. A node holds one block per slot; the others are known by their place.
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
}

/// The preset. Every section is written even when empty, so the editor reads it with no defaults of its own.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Preset {
    /// What the user calls it, a name no other preset has. Others point at a preset by its key, so it may change.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) name: String,
    pub(crate) entry: Entry,
    #[serde(default)]
    pub(crate) roles: IndexMap<String, Role>,
    #[serde(default)]
    pub(crate) skills: IndexMap<String, Doc>,
    #[serde(default)]
    pub(crate) commands: IndexMap<String, Doc>,
    #[serde(default)]
    pub(crate) docs: IndexMap<String, Doc>,
    /// The plugins placed where a seat is, which its role reads: only in the copy that bakes (`fill_plugins`).
    #[serde(skip)]
    pub(crate) plugins: IndexMap<String, Doc>,
    /// Lists stacked on no role: kept with their place, read by no seat.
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
    /// What is stacked on it, in order: node paths, and the words of its own lists (`OWN`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) stack: Vec<String>,
    /// The command documents it reads, in order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) commands: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) inline_commands: Vec<String>,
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

/// A skill, a command document, a docs node or a plugin: words, blocks, and for a skill what is stacked on it.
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

/// A list off any role: exactly one of them, where the user left it.
#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Loose {
    pub(crate) position: Point,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) commands: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) inline_commands: Vec<String>,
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
    ($($t:ty),*) => {$(impl $t { pub(crate) fn is_unset(&self) -> bool { *self == Self::default() } })*};
}
unset!(EntrySettings, RoleSettings, DocSettings);

macro_rules! own {
    ($($t:ty),*) => {$(impl $t {
        /// Its own list of `kind`, when it holds one.
        pub(crate) fn own(&self, kind: Kind) -> Option<Of<'_>> {
            match kind {
                Kind::Command => self.commands.as_deref().map(|ids| Of::Commands(ids, &self.inline_commands)),
                Kind::Model => self.model_preferences.as_ref().map(Of::Models),
                _ => None,
            }
        }
    })*};
}
own!(Role, Loose);

/// What a node is, as the bake reads it.
#[derive(Clone, Copy)]
pub(crate) enum Of<'a> {
    Entry(&'a Entry),
    Role(&'a Role),
    Doc(&'a Doc),
    /// A role's list of command documents, by their ids.
    Commands(&'a [String], &'a [String]),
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
                b.words().into_iter().map(move |(field, w)| (format!("block {} · {field}", i + 1), w))
            }))
            .chain(models.into_iter().flatten().map(|(key, when)| (key.clone(), when)))
    }
}

impl Block {
    /// The words a block holds, by field.
    pub(crate) fn words(&self) -> Vec<(&'static str, &Words)> {
        match self {
            Block::Text(t) => vec![("title", &t.title), ("body", &t.body)],
            Block::Auto(a) => vec![("title", &a.title), ("description", &a.description)],
        }
    }
}

impl Preset {
    /// The section of documents of `kind`, for the kinds that have one.
    pub(crate) fn section(&self, kind: Kind) -> Option<&IndexMap<String, Doc>> {
        match kind {
            Kind::Skill => Some(&self.skills),
            Kind::CommandDoc => Some(&self.commands),
            Kind::Docs => Some(&self.docs),
            Kind::PluginDoc => Some(&self.plugins),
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
            Some(word) => own_kind(word).and_then(|kind| node(kind, role.own(kind)?)),
        }
    }

    /// Every node in file order: the entry, each role with its own lists,
    /// then each section's documents.
    pub(crate) fn nodes(&self) -> impl Iterator<Item = Node<'_>> + '_ {
        let roles = self.roles.keys().flat_map(move |id| {
            let path = Kind::Role.path(id);
            std::iter::once(path.clone()).chain(OWN.map(|(word, _)| format!("{path}.{word}")))
        });
        let docs = [Kind::Skill, Kind::CommandDoc, Kind::Docs, Kind::PluginDoc]
            .into_iter()
            .flat_map(move |kind| self.section(kind).into_iter().flat_map(|s| s.keys()).map(move |id| kind.path(id)));
        std::iter::once("entry".to_owned()).chain(roles).chain(docs).filter_map(move |path| self.node(&path))
    }

    /// The roles, each by its path.
    pub(crate) fn roles(&self) -> impl Iterator<Item = (String, &Role)> + '_ {
        self.roles.iter().map(|(id, role)| (Kind::Role.path(id), role))
    }

    /// Whether the two are written the same.
    pub(crate) fn same_as(&self, other: &Preset) -> bool {
        serde_json::to_value(self).ok() == serde_json::to_value(other).ok()
    }
}
