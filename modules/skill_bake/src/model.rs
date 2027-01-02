//! The preset: one shape for the editor and the bake, which its files (`files`) hold node by node. Each
//! node is named by its path: `entry`, `roles.worker`, `skills.ask`, `docs.<id>`. A list node is named by
//! its kind's word, after the role it is made for (`roles.worker.commands`), or alone (`commands`); what a
//! role reads is by its stack, never by the name. A command list picks from the app's commands
//! (`roles.worker.commands.talk`), which seats read as `commands.talk`; a plugin is read as `plugins.<name>`.
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// A place on the canvas. A node only stacked on others has none: it sits under its host.
pub type Point = [i64; 2];

/// One preferred model on a role's model node: its model key and an optional note describing when to use it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ModelPref {
    pub key: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
}

impl<'de> Deserialize<'de> for ModelPref {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Raw {
            Key(String),
            Full { key: String, #[serde(default)] note: String },
        }
        Ok(match Raw::deserialize(deserializer)? {
            Raw::Key(key) => Self { key, note: String::new() },
            Raw::Full { key, note } => Self { key, note },
        })
    }
}

/// Model preferences (`agent/model/effort`, or `agent/model`) with optional usage notes, in the user's order.
pub type Preferences = Vec<ModelPref>;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Deserialize, Serialize)]
pub enum Kind {
    Entry,
    Role,
    Skill,
    Docs,
    /// The document of a plugin on the user's computer, by its folder's name (`plugins.<name>`).
    PluginDoc,
    /// A command of a command list (`<list>.<id>`).
    CommandDoc,
    /// A list of commands.
    Command,
    /// A list of plugins, by their names.
    Plugin,
    /// A role's model preferences.
    Model,
}

/// Each section of the preset and the kind of the nodes it holds: a node's path is `<section>.<id>`.
const SECTIONS: [(&str, Kind); 3] = [("roles", Kind::Role), ("skills", Kind::Skill), ("docs", Kind::Docs)];
/// What a seat reads of a plugin or a command is under.
const PLUGIN: &str = "plugins";
const COMMAND: &str = "commands";

/// The word each kind of list is named by.
pub(crate) const LISTS: [(&str, Kind); 3] = [("commands", Kind::Command), ("plugins", Kind::Plugin), ("modelPref", Kind::Model)];

/// The kind of list `path` may name: its word, numbered when there are more, alone or after a role.
pub(crate) fn list_kind(path: &str) -> Option<Kind> {
    let word = match path.strip_prefix("roles.") {
        Some(rest) => rest.split_once('.').filter(|(id, _)| loom_contract::is_node_id(id) || id.starts_with("system_"))?.1,
        None => path,
    };
    let numbered = |rest: &str| rest.is_empty() || rest.strip_prefix('-').is_some_and(|n| n.parse::<u32>().is_ok_and(|n| n > 1 && n.to_string() == rest[1..]));
    LISTS.iter().find(|(own, _)| word.strip_prefix(own).is_some_and(numbered)).map(|(_, kind)| *kind)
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

/// What the graph fills in at the end of a document, in this order.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AutoSlot {
    Skills,
    Docs,
    Commands,
    Plugins,
    Roles,
    Communication,
    Instructions,
}

impl AutoSlot {
    pub(crate) const ALL: [Self; 7] = [Self::Skills, Self::Docs, Self::Commands, Self::Plugins, Self::Roles, Self::Communication, Self::Instructions];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Skills => "skills",
            Self::Docs => "docs",
            Self::Commands => "commands",
            Self::Plugins => "plugins",
            Self::Roles => "roles",
            Self::Communication => "communication",
            Self::Instructions => "instructions",
        }
    }
}

/// Words a user writes: `text`, the truth, in whatever language the user wrote it; `en`, an English
/// translation the user may add, which bakes in place of the text.
#[derive(Clone, Default, Deserialize, Serialize)]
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

    pub(crate) fn is_empty(&self) -> bool {
        self.text.is_empty() && self.en.is_none()
    }
}

/// Text the user writes: a title (none for a bare body) and a body, both words like any other.
#[derive(Clone, Deserialize, Serialize)]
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
    /// Optional short description of this preset, stored in `.loom`.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) description: String,
    pub(crate) entry: Entry,
    #[serde(default)]
    pub(crate) roles: IndexMap<String, Role>,
    #[serde(default)]
    pub(crate) skills: IndexMap<String, Doc>,
    #[serde(default)]
    pub(crate) docs: IndexMap<String, Doc>,
    /// The lists, each by its path.
    #[serde(default)]
    pub(crate) commands: IndexMap<String, CommandList>,
    #[serde(default)]
    pub(crate) plugins: IndexMap<String, PluginList>,
    #[serde(default)]
    pub(crate) models: IndexMap<String, ModelList>,
    /// What the approved plugins on this computer say to agents, by name: filled into the copy that bakes (`fill_plugins`).
    #[serde(skip)]
    pub(crate) guides: IndexMap<String, Doc>,
    /// The app's commands, each with all it takes to use it, by id: filled into the copy that bakes (`fill_commands`).
    #[serde(skip)]
    pub(crate) catalog: IndexMap<String, Doc>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) edges: Vec<Edge>,
}

/// The app's commands a role runs, by id, each with how it comes to the role.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct CommandList {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    /// Every command the app has is picked, those a later build adds too.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) all: bool,
    #[serde(default)]
    pub(crate) commands: IndexMap<String, Pick>,
}

/// How a picked command comes to the role.
#[derive(Clone, Copy, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Pick {
    /// Its document comes with the role's own, with no reading of its own.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) inline: bool,
}

impl CommandList {
    /// The commands it picks of `catalog`, in its order, or the catalog's when it picks them all.
    pub(crate) fn picks<'a>(&'a self, catalog: &'a IndexMap<String, Doc>) -> Vec<(&'a String, Pick)> {
        if self.all {
            catalog.keys().map(|id| (id, self.commands.get(id).copied().unwrap_or_default())).collect()
        } else {
            self.commands.iter().filter(|(id, _)| catalog.contains_key(*id)).map(|(id, pick)| (id, *pick)).collect()
        }
    }
}

/// The plugins a role uses. Where each is on and shown is the pins' to say; what it is, its folder's.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PluginList {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default)]
    pub(crate) plugins: Vec<String>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct ModelList {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default)]
    pub(crate) model_pref: Preferences,
}

/// Where the pipeline starts.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Entry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) stack: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<TextBlock>,
    #[serde(default, skip_serializing_if = "EntrySettings::is_unset")]
    pub(crate) settings: EntrySettings,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct EntrySettings {
    /// Where file-delivered messages are written; the app's folder when unset.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) message_directory: Option<PathBuf>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) thinking: String,
}

/// A role: a document its seats read, and the key they are opened by.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct Role {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub(crate) description: Words,
    /// What is stacked on it, in order, by path.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) stack: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<TextBlock>,
    #[serde(default, skip_serializing_if = "RoleSettings::is_unset")]
    pub(crate) settings: RoleSettings,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RoleSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) execution: Option<loom_contract::ExecutionTarget<String>>,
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
    /// Its seats talk with the app's extension builder.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) builder: bool,
}

/// A skill, a docs node, a command or a plugin: words, blocks, and for a skill what is stacked on it.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Doc {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) position: Option<Point>,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    pub(crate) description: Words,
    /// A docs node: where the user's own document is on this computer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) path: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) stack: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) blocks: Vec<TextBlock>,
    #[serde(default, skip_serializing_if = "DocSettings::is_unset")]
    pub(crate) settings: DocSettings,
}

#[derive(Clone, Default, PartialEq, Deserialize, Serialize)]
pub(crate) struct DocSettings {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub(crate) thinking: String,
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

/// What a node is, as the bake reads it.
#[derive(Clone, Copy)]
pub(crate) enum Of<'a> {
    Entry(&'a Entry),
    Role(&'a Role),
    Doc(&'a Doc),
    /// A command of the app's, as a list picks it.
    CommandDoc(&'a Doc, Pick),
    Commands(&'a CommandList),
    Plugins(&'a PluginList),
    Models(&'a [ModelPref]),
}

/// One node, by its path.
#[derive(Clone)]
pub(crate) struct Node<'a> {
    pub(crate) path: String,
    /// What seats read it by.
    pub(crate) name: String,
    pub(crate) kind: Kind,
    pub(crate) of: Of<'a>,
}

impl<'a> Node<'a> {
    pub(crate) fn description(&self) -> &'a Words {
        match self.of {
            Of::Role(r) => &r.description,
            Of::Doc(d) | Of::CommandDoc(d, _) => &d.description,
            _ => &NO_WORDS,
        }
    }

    pub(crate) fn blocks(&self) -> &'a [TextBlock] {
        match self.of {
            Of::Entry(e) => &e.blocks,
            Of::Role(r) => &r.blocks,
            Of::Doc(d) | Of::CommandDoc(d, _) => &d.blocks,
            _ => &[],
        }
    }

    /// Whether its document comes with the one it is listed in.
    pub(crate) fn inline(&self) -> bool {
        matches!(self.of, Of::CommandDoc(_, pick) if pick.inline)
    }

    pub(crate) fn stack(&self) -> &'a [String] {
        match self.of {
            Of::Entry(e) => &e.stack,
            Of::Role(r) => &r.stack,
            Of::Doc(d) => &d.stack,
            _ => &[],
        }
    }

    /// The language it thinks in.
    pub(crate) fn thinking(&self) -> &'a str {
        match self.of {
            Of::Entry(e) => &e.settings.thinking,
            Of::Role(r) => &r.settings.thinking,
            Of::Doc(d) | Of::CommandDoc(d, _) => &d.settings.thinking,
            _ => "",
        }
    }

    /// Every field the user writes, by where it is, so a check can name the one that breaks.
    pub(crate) fn words(&self) -> impl Iterator<Item = (String, &'a Words)> + 'a + use<'a> {
        std::iter::once(("description".to_owned(), self.description()))
            .chain(self.blocks().iter().enumerate().flat_map(|(i, b)| {
                [("title", &b.title), ("body", &b.body)].map(move |(field, w)| (format!("block {} · {field}", i + 1), w))
            }))
    }
}

impl Preset {
    fn section(&self, kind: Kind) -> Option<&IndexMap<String, Doc>> {
        match kind {
            Kind::Skill => Some(&self.skills),
            Kind::Docs => Some(&self.docs),
            _ => None,
        }
    }

    /// The node at `path`.
    pub(crate) fn node(&self, path: &str) -> Option<Node<'_>> {
        let node = |kind, of| Some(Node { path: path.to_owned(), name: path.to_owned(), kind, of });
        if path == "entry" {
            return node(Kind::Entry, Of::Entry(&self.entry));
        }
        if let Some(list) = self.commands.get(path) {
            return node(Kind::Command, Of::Commands(list));
        }
        if let Some(list) = self.plugins.get(path) {
            return node(Kind::Plugin, Of::Plugins(list));
        }
        if let Some(list) = self.models.get(path) {
            return node(Kind::Model, Of::Models(&list.model_pref));
        }
        let (host, id) = path.rsplit_once('.')?;
        if let Some(list) = self.commands.get(host) {
            let (_, pick) = list.picks(&self.catalog).into_iter().find(|(own, _)| *own == id)?;
            let of = Of::CommandDoc(self.catalog.get(id)?, pick);
            return Some(Node { path: path.to_owned(), name: format!("{COMMAND}.{id}"), kind: Kind::CommandDoc, of });
        }
        if host == PLUGIN {
            return node(Kind::PluginDoc, Of::Doc(self.guides.get(id)?));
        }
        let kind = SECTIONS.iter().find(|(s, _)| *s == host)?.1;
        if kind == Kind::Role { node(kind, Of::Role(self.roles.get(id)?)) } else { node(kind, Of::Doc(self.section(kind)?.get(id)?)) }
    }

    /// Every node: the entry, the roles, the documents, the lists with the commands they pick, then what plugins say.
    pub(crate) fn nodes(&self) -> impl Iterator<Item = Node<'_>> + '_ {
        let named = |kind: Kind, id: &String| kind.path(id);
        let roles = self.roles.keys().map(move |id| named(Kind::Role, id));
        let docs = self.skills.keys().map(move |id| named(Kind::Skill, id)).chain(self.docs.keys().map(move |id| named(Kind::Docs, id)));
        let commands = self.commands.iter().flat_map(|(path, list)| std::iter::once(path.clone()).chain(list.picks(&self.catalog).into_iter().map(move |(id, _)| format!("{path}.{id}"))));
        let lists = self.plugins.keys().chain(self.models.keys()).cloned();
        let guides = self.guides.keys().map(|name| format!("{PLUGIN}.{name}"));
        std::iter::once("entry".to_owned()).chain(roles).chain(docs).chain(commands).chain(lists).chain(guides).filter_map(move |path| self.node(&path))
    }

    /// The list of `kind` stacked on `role`.
    pub(crate) fn list_of(&self, role: &Role, kind: Kind) -> Option<Node<'_>> {
        role.stack.iter().filter_map(|path| self.node(path)).find(|node| node.kind == kind)
    }

    /// The roles, each by its path.
    pub(crate) fn roles(&self) -> impl Iterator<Item = (String, &Role)> + '_ {
        self.roles.iter().map(|(id, role)| (Kind::Role.path(id), role))
    }
}
