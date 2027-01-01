//! A preset as its files: one `.toml` for each node, holding its words and how it is set, and the `.loom`, which
//! says where each node is, what is stacked on it, and which are joined. A node's file is named by its path:
//! `roles/worker.toml`, `roles/worker.commands.toml`, `skills/delegate.toml`, `commands.toml`. A file the
//! `.loom` does not name is a node with no relation. A field the app does not know is read past, so a node made
//! with another build opens.
use crate::model::{CommandList, Doc, Edge, Kind, ModelList, PluginList, Point, Preferences, Preset, TextBlock, Words, list_kind};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

#[derive(Default, Deserialize, Serialize)]
pub struct Loom {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    description: String,
    /// What is joined, one a line.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    edges: Vec<Line>,
    #[serde(default)]
    nodes: IndexMap<String, Placed>,
}

/// Two nodes joined, neither before the other: `["entry:7", "roles.worker:1"]`, each with the port it is joined at
/// when one is set, and for two roles with a limit of their own, their turnarounds last.
#[derive(Deserialize, Serialize)]
#[serde(try_from = "Vec<Value>", into = "Vec<Value>")]
struct Line(Edge);

impl Clone for Line {
    fn clone(&self) -> Self {
        Self(self.0.clone())
    }
}

impl TryFrom<Vec<Value>> for Line {
    type Error = &'static str;

    fn try_from(line: Vec<Value>) -> Result<Self> {
        let end = |value: &Value| -> Result<(String, Option<u8>)> {
            let end = value.as_str().ok_or("FORMAT")?;
            Ok(match end.split_once(':') {
                Some((path, port)) => (path.to_owned(), Some(port.parse().map_err(|_| "FORMAT")?)),
                None => (end.to_owned(), None),
            })
        };
        let (a, b, turns) = match &line[..] {
            [a, b] => (a, b, None),
            [a, b, turns] => (a, b, Some(turns.as_u64().and_then(|n| n.try_into().ok()).ok_or("FORMAT")?)),
            _ => return Err("FORMAT"),
        };
        let ((from, source_port), (to, target_port)) = (end(a)?, end(b)?);
        Ok(Self(Edge { from, to, source_port, target_port, round_trips: turns }))
    }
}

impl From<Line> for Vec<Value> {
    fn from(Line(edge): Line) -> Self {
        let end = |path: String, port: Option<u8>| json!(port.map_or(path.clone(), |port| format!("{path}:{port}")));
        [end(edge.from, edge.source_port), end(edge.to, edge.target_port)].into_iter().chain(edge.round_trips.map(|turns| json!(turns))).collect()
    }
}

/// What the `.loom` says of one node. One that stands has a position; one stacked is named by the node it is on, in its
/// order there, and is here only when nodes are stacked on it in turn.
#[derive(Default, Deserialize, Serialize)]
pub(crate) struct Placed {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    position: Option<Point>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    stack: Vec<String>,
}

/// One node's file.
#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeFile {
    kind: Kind,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    description: Words,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    settings: Value,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    blocks: Vec<TextBlock>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    plugins: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    model_pref: Option<Preferences>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    all: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    commands: Option<Vec<Command>>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Command {
    id: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    inline: bool,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    description: Words,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    settings: Value,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    blocks: Vec<TextBlock>,
}

/// A node on its own, as the editor takes it in: its kind, a name for it and what the preset would hold.
#[derive(Serialize)]
pub struct Loose {
    kind: Kind,
    id: String,
    node: Value,
}

type Result<T> = std::result::Result<T, &'static str>;

fn kind_of(path: &str) -> Option<Kind> {
    if path == "entry" {
        return Some(Kind::Entry);
    }
    list_kind(path).or_else(|| match path.split_once('.')? {
        ("roles", _) => Some(Kind::Role),
        ("skills", _) => Some(Kind::Skill),
        ("docs", _) => Some(Kind::Docs),
        _ => None,
    })
}

/// The file of the node at `path`, without its extension.
fn file_of(path: &str) -> String {
    path.replacen('.', "/", 1)
}

fn set(settings: &impl Serialize) -> Value {
    Some(json!(settings)).filter(|v| v.as_object().is_some_and(|o| !o.is_empty())).unwrap_or_default()
}

fn unset<T: Default + for<'a> Deserialize<'a>>(settings: Value) -> Result<T> {
    if settings.is_null() { Ok(T::default()) } else { serde_json::from_value(settings).map_err(|_| "FORMAT") }
}

impl NodeFile {
    fn of(kind: Kind) -> Self {
        Self { kind, description: Words::default(), path: None, settings: Value::Null, blocks: Vec::new(), plugins: None, model_pref: None, all: false, commands: None }
    }

    fn words(kind: Kind, description: &Words, settings: Value, blocks: &[TextBlock]) -> Self {
        Self { settings, description: description.clone(), blocks: blocks.to_vec(), ..Self::of(kind) }
    }

    /// Whether it holds only what a node of its kind does.
    fn holds(&self) -> bool {
        let lists = [self.commands.is_some(), self.plugins.is_some(), self.model_pref.is_some()];
        if self.path.is_some() && self.kind != Kind::Docs {
            return false;
        }
        if self.all && self.kind != Kind::Command {
            return false;
        }
        let wordless = self.description.is_empty() && self.blocks.is_empty() && self.settings.is_null();
        match self.kind {
            Kind::Entry => self.description.is_empty() && lists == [false; 3],
            Kind::Role | Kind::Skill | Kind::Docs => lists == [false; 3],
            Kind::Command => wordless && (self.all || self.commands.is_some()) && self.plugins.is_none() && self.model_pref.is_none(),
            Kind::Plugin => wordless && lists == [false, true, false],
            Kind::Model => wordless && lists == [false, false, true],
            Kind::CommandDoc | Kind::PluginDoc => false,
        }
    }
}

impl Preset {
    /// Puts the node at `path`, as its file and the `.loom` have it.
    pub(crate) fn put(&mut self, path: &str, file: NodeFile, at: Placed) -> Result<()> {
        let NodeFile { description, path: document, settings, blocks, plugins, model_pref, all, commands, kind } = file;
        let Placed { position, stack } = at;
        let id = path.split_once('.').map_or(path, |(_, id)| id).to_owned();
        if !matches!(kind, Kind::Entry | Kind::Role | Kind::Skill) && !stack.is_empty() {
            return Err("REFERENCE");
        }
        match kind {
            Kind::Entry => self.entry = crate::model::Entry { position, stack, blocks, settings: unset(settings)? },
            Kind::Role => { self.roles.insert(id, crate::model::Role { position, description, stack, blocks, settings: unset(settings)? }); }
            Kind::Skill | Kind::Docs => {
                let doc = Doc { position, description, path: document, stack, blocks, settings: unset(settings)?, inline: false };
                if kind == Kind::Skill { &mut self.skills } else { &mut self.docs }.insert(id, doc);
            }
            Kind::Command => {
                let mut held = IndexMap::new();
                for Command { id, inline, description, settings, blocks } in commands.unwrap_or_default() {
                    if held.insert(id, Doc { inline, description, blocks, settings: unset(settings)?, ..Doc::default() }).is_some() {
                        return Err("FORMAT");
                    }
                }
                self.commands.insert(path.to_owned(), CommandList { position, all, commands: held });
            }
            Kind::Plugin => { self.plugins.insert(path.to_owned(), PluginList { position, plugins: plugins.unwrap_or_default() }); }
            Kind::Model => { self.models.insert(path.to_owned(), ModelList { position, model_pref: model_pref.unwrap_or_default() }); }
            Kind::CommandDoc | Kind::PluginDoc => return Err("FORMAT"),
        }
        Ok(())
    }

    /// The preset its files hold, once it holds to the schema; a bare code when not.
    pub fn open_files(loom: Loom, files: Vec<(String, NodeFile)>) -> Result<Self> {
        Self::gather(loom, files)?.open()
    }

    fn gather(loom: Loom, files: Vec<(String, NodeFile)>) -> Result<Self> {
        let Loom { name, description, nodes, edges } = loom;
        let mut held: IndexMap<String, NodeFile> = IndexMap::new();
        for (name, file) in files {
            let path = name.replacen('/', ".", 1);
            if kind_of(&path) != Some(file.kind) || file_of(&path) != name || !file.holds() {
                return Err("FORMAT");
            }
            held.insert(path, file);
        }
        let mut preset = Preset { name, description, ..Preset::default() };
        for (path, placed) in nodes {
            preset.put(&path, held.shift_remove(&path).ok_or("REFERENCE")?, placed)?;
        }
        for (path, file) in held {
            preset.put(&path, file, Placed::default())?;
        }
        // Which of the two reads or enters the other, their kinds say.
        let rules = crate::graph_rules();
        preset.edges = edges.into_iter().map(|Line(edge)| {
            let flipped = Edge { from: edge.to.clone(), to: edge.from.clone(), source_port: edge.target_port, target_port: edge.source_port, round_trips: edge.round_trips };
            if rules.directed_link_of(&preset, &edge).is_none() && rules.directed_link_of(&preset, &flipped).is_some() { flipped } else { edge }
        }).collect();
        Ok(preset)
    }

    /// The preset as its files.
    pub fn files(&self) -> (Loom, Vec<(String, NodeFile)>) {
        let mut loom = Loom { name: self.name.clone(), description: self.description.clone(), nodes: IndexMap::new(), edges: self.edges.iter().cloned().map(Line).collect() };
        let mut files = Vec::new();
        let stacked: std::collections::HashSet<&String> = self.entry.stack.iter()
            .chain(self.roles.values().flat_map(|r| &r.stack))
            .chain(self.skills.values().flat_map(|s| &s.stack))
            .collect();
        for node in self.nodes().filter(|n| !matches!(n.kind, Kind::CommandDoc | Kind::PluginDoc)) {
            let mut placed = self.placed(&node.path);
            files.extend(self.file(&node.path).map(|file| (file_of(&node.path), file)));
            if stacked.contains(&node.path) {
                placed.position = None;
                if placed.stack.is_empty() { continue; }
            }
            loom.nodes.insert(node.path, placed);
        }
        (loom, files)
    }

    fn placed(&self, path: &str) -> Placed {
        use crate::model::Of;
        match self.node(path).map(|n| n.of) {
            Some(Of::Entry(e)) => Placed { position: e.position, stack: e.stack.clone() },
            Some(Of::Role(r)) => Placed { position: r.position, stack: r.stack.clone() },
            Some(Of::Doc(d)) => Placed { position: d.position, stack: d.stack.clone() },
            Some(Of::Commands(list)) => Placed { position: list.position, ..Placed::default() },
            Some(Of::Plugins(list)) => Placed { position: list.position, ..Placed::default() },
            Some(Of::Models(_)) => Placed { position: self.models[path].position, ..Placed::default() },
            _ => Placed::default(),
        }
    }

    /// The file of the node at `path`.
    fn file(&self, path: &str) -> Option<NodeFile> {
        use crate::model::Of;
        let node = self.node(path)?;
        Some(match node.of {
            Of::Commands(list) => {
                let commands: Vec<Command> = list.commands.iter().map(|(id, doc)| Command {
                    id: id.clone(), inline: doc.inline, description: doc.description.clone(), settings: set(&doc.settings), blocks: doc.blocks.clone(),
                }).collect();
                NodeFile {
                    all: list.all,
                    commands: (!list.all || !commands.is_empty()).then_some(commands),
                    ..NodeFile::of(node.kind)
                }
            }
            Of::Plugins(list) => NodeFile { plugins: Some(list.plugins.clone()), ..NodeFile::of(node.kind) },
            Of::Models(keys) => NodeFile { model_pref: Some(keys.to_vec()), ..NodeFile::of(node.kind) },
            Of::Entry(e) => NodeFile::words(node.kind, node.description(), set(&e.settings), node.blocks()),
            Of::Role(r) => NodeFile::words(node.kind, node.description(), set(&r.settings), node.blocks()),
            Of::Doc(d) => NodeFile { path: d.path.clone(), ..NodeFile::words(node.kind, node.description(), set(&d.settings), node.blocks()) },
        })
    }

    /// The node at `path` as a file of its own to hand on, with a name for it.
    pub(crate) fn node_file(self, path: &str) -> Result<(String, NodeFile)> {
        let file = self.shared().file(path).filter(NodeFile::holds).ok_or("REFERENCE")?;
        Ok((path.split_once('.').map_or(path, |(_, name)| name).to_owned(), file))
    }

    /// The preset without what holds on this computer alone: where its roles run, its messages are written
    /// and the user's documents are.
    pub(crate) fn shared(mut self) -> Self {
        self.entry.settings.message_directory = None;
        for role in self.roles.values_mut() {
            role.settings.execution = None;
        }
        for doc in self.docs.values_mut() {
            doc.path = None;
        }
        self
    }
}

/// A node's file from elsewhere, named `name`, as a node on its own, its commands in the words of `told` where it has none.
pub(crate) fn open_node(name: &str, file: NodeFile, told: &IndexMap<String, Doc>) -> Result<Loose> {
    let kind = file.kind;
    if kind == Kind::Entry || !file.holds() {
        return Err("FORMAT");
    }
    let word = crate::model::LISTS.iter().find(|(_, list)| *list == kind).map(|(word, _)| *word);
    let id = if loom_contract::is_node_id(name) { name.to_owned() } else { format!("{kind:?}").to_lowercase() };
    let path = word.map_or_else(|| kind.path(&id), str::to_owned);
    let mut preset = Preset::default();
    preset.put(&path, file, Placed::default())?;
    preset.check()?;
    preset.fill_commands(told);
    let node = match preset.node(&path).ok_or("FORMAT")?.of {
        crate::model::Of::Role(role) => json!(role),
        crate::model::Of::Doc(doc) => json!(doc),
        crate::model::Of::Commands(list) => json!(list),
        crate::model::Of::Plugins(list) => json!(list),
        _ => json!(preset.models[&path]),
    };
    Ok(Loose { kind, id, node })
}
