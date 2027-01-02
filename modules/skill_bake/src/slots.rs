//! What a node's auto blocks list, gathered as entries from its edges, what it reads as its own and
//! its own settings. Nothing here decides how an entry is written; `render` does.
use crate::communication::{message_format, message_language};
use crate::graph::Link;
use crate::model::{Kind, ModelPref, Preset, Node, Of};
use crate::output::Output;
use crate::phrases::{fill, phrases};
use crate::system_preset::is_system;
use crate::graph_rules;
use loom_contract::PLUGINS;

/// Every entry names a node by what seats read it by.
pub(crate) enum Entry {
    /// A document to read when needed, by the path `xhana read` takes.
    Document { path: String, description: String },
    /// A document that comes with this one.
    Included { path: String, description: String },
    /// A peer this node talks to and may open, with the models the user picked for it.
    Peer { path: String, description: String, models: Vec<ModelPref> },
    Instruction(String),
}

/// An entry with the node it opens and the kind the editor labels it by.
pub(crate) struct Listed {
    pub(crate) entry: Entry,
    pub(crate) target: Option<String>,
    pub(crate) kind: Option<String>,
}

impl Listed {
    fn of(entry: Entry, node: &Node) -> Self {
        Self { entry, target: Some(node.path.clone()), kind: None }
    }

    fn bare(entry: Entry, kind: Option<&str>) -> Self {
        Self { entry, target: None, kind: kind.map(str::to_owned) }
    }
}

#[derive(Default)]
pub(crate) struct Slots {
    pub(crate) skills: Vec<Listed>,
    pub(crate) docs: Vec<Listed>,
    pub(crate) commands: Vec<Listed>,
    pub(crate) plugins: Vec<Listed>,
    pub(crate) roles: Vec<Listed>,
    pub(crate) communication: Vec<Listed>,
    pub(crate) instructions: Vec<Listed>,
}

/// The documents `n` reads as its own, each once and in order: what is stacked on it, then what its
/// edges attach. A list stands for what it holds: its commands, or those of its plugins that are on; a role's
/// model preferences are for the model dialog and the roles that open it.
pub(crate) fn attached<'a>(p: &'a Preset, n: &Node<'a>) -> Vec<Node<'a>> {
    let rules = graph_rules();
    let mut hosts: Vec<Node<'a>> = n.stack().iter().filter_map(|path| p.node(path)).collect();
    if matches!(n.of, Of::Commands(_) | Of::Plugins(_)) {
        hosts.push(n.clone());
    }
    hosts.extend(p.edges.iter().filter(|e| e.from == n.path && rules.link_of(p, e) == Some(Link::Attach)).filter_map(|e| p.node(&e.to)));
    let mut paths: Vec<String> = hosts.into_iter().flat_map(|host| match host.of {
        Of::Commands(list) => list.picks(&p.catalog).into_iter().map(|(id, _)| format!("{}.{id}", host.path)).collect(),
        Of::Plugins(list) => list.plugins.iter().map(|name| format!("{PLUGINS}{name}")).collect(),
        Of::Models(_) => Vec::new(),
        _ => vec![host.path],
    }).collect();
    // What a system role reads is the app's alone.
    if n.kind == Kind::Role && !is_system(&n.path) {
        if let Some(entry) = p.node("entry") {
            paths.extend(attached(p, &entry).into_iter().map(|node| node.path));
        }
    }
    let mut list: Vec<Node<'a>> = Vec::new();
    for node in paths.iter().filter_map(|path| p.node(path)) {
        if !list.iter().any(|n| n.path == node.path) {
            list.push(node);
        }
    }
    list
}

/// The documents that come with node `n`'s own, in order.
pub(crate) fn included<'a>(p: &'a Preset, n: &Node<'a>) -> Vec<Node<'a>> {
    attached(p, n).into_iter().filter(Node::inline).collect()
}

pub(crate) fn collect(p: &Preset, node: &Node, out: &mut Output) -> Slots {
    let rules = graph_rules();
    let mut slots = Slots::default();
    for (i, e) in p.edges.iter().enumerate() {
        let peer_path = if e.from == node.path { &e.to } else if e.to == node.path { &e.from } else { continue };
        let Some(peer) = p.node(peer_path) else {
            out.issue("EDGE", peer_path, i + 1, 1);
            continue;
        };
        if rules.link_of(p, e) == Some(Link::Talk) {
            slots.roles.push(Listed::of(talk(p, &peer), &peer));
        }
    }
    // How this node writes to every peer: one language and one format, said once.
    if !slots.roles.is_empty() {
        let lang = message_language(node);
        if !lang.is_empty() {
            slots.communication.push(Listed::bare(Entry::Instruction(format!("lang: {lang}")), None));
        }
        slots.communication.push(Listed::bare(Entry::Instruction(format!("format: {}", message_format(p, node))), None));
    }
    for (i, item) in node.stack().iter().enumerate() {
        if p.node(item).is_none() {
            out.issue("DOCK", item, i + 1, 1);
        }
    }
    for doc in attached(p, node) {
        let (path, description) = (doc.name.clone(), doc.description().baked().to_owned());
        let listed = Listed::of(if doc.inline() { Entry::Included { path, description } } else { Entry::Document { path, description } }, &doc);
        match doc.kind {
            Kind::Skill => slots.skills.push(listed),
            Kind::Docs => slots.docs.push(listed),
            Kind::PluginDoc => slots.plugins.push(listed),
            Kind::CommandDoc => slots.commands.push(listed),
            Kind::Entry | Kind::Role | Kind::Command | Kind::Plugin | Kind::Model => {}
        }
    }
    let thinking = node.thinking();
    if !thinking.trim().is_empty() {
        slots.instructions.push(Listed::bare(Entry::Instruction(fill(&phrases().thinking, &[("lang", thinking.trim())])), Some("Thinking")));
    }
    slots
}

fn talk(p: &Preset, peer: &Node) -> Entry {
    Entry::Peer {
        path: peer.path.clone(),
        description: peer.description().baked().trim().to_owned(),
        models: models(p, peer),
    }
}

/// The models the user picked for role `node`, in their order.
pub(crate) fn models(p: &Preset, node: &Node) -> Vec<ModelPref> {
    let Of::Role(role) = node.of else { return Vec::new() };
    match p.list_of(role, Kind::Model).map(|list| list.of) {
        Some(Of::Models(prefs)) => prefs.iter().map(|pref| ModelPref { key: pref.key.trim().to_owned(), note: pref.note.trim().to_owned() }).collect(),
        _ => Vec::new(),
    }
}
