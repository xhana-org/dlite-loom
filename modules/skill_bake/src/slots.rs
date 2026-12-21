//! What a node's auto blocks list, gathered as entries from its edges, what it reads as its own and
//! its own settings. Nothing here decides how an entry is written; `render` does.
use crate::communication::{message_format, message_language};
use crate::graph::Link;
use crate::model::{COMMANDS, Kind, Loom, MODELS, Node, Of};
use crate::output::Output;
use crate::phrases::{fill, phrases};
use crate::{graph_rules, wiring};

/// Every entry names a node by its path.
pub(crate) enum Entry {
    /// A role this node can hand work to.
    Role { path: String, description: String },
    /// A document to read when needed, by the path `xhana read` takes.
    Document { path: String, description: String },
    /// A peer this node talks to, with the language and format it writes to that peer in.
    Peer { path: String, description: String, lang: String, format: String },
    /// A model the role may open on, and when it suits.
    Model { key: String, when: String },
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
    pub(crate) roles: Vec<Listed>,
    pub(crate) references: Vec<Listed>,
    pub(crate) commands: Vec<Listed>,
    pub(crate) scripts: Vec<Listed>,
    pub(crate) communication: Vec<Listed>,
    pub(crate) models: Vec<Listed>,
    pub(crate) instructions: Vec<Listed>,
}

/// The documents `n` reads as its own, each once and in order: what is stacked on it, then what its
/// edges attach; a command list, its command documents, and a role its own list's documents in its
/// place; a role, the model preferences of each role it can open.
pub(crate) fn attached<'a>(p: &'a Loom, n: &Node<'a>) -> Vec<Node<'a>> {
    let rules = graph_rules();
    let mut paths: Vec<String> = Vec::new();
    for item in n.stack() {
        match item.as_str() {
            COMMANDS => paths.extend(p.node(&format!("{}.{COMMANDS}", n.path)).into_iter().flat_map(|list| command_docs(&list))),
            // A role's own preferences are listed with every role it can open, itself first.
            MODELS => {}
            path => paths.push(path.to_owned()),
        }
    }
    paths.extend(p.edges.iter().filter(|e| e.from == n.path && rules.link_of(p, e) == Some(Link::Attach)).map(|e| e.to.clone()));
    match n.of {
        Of::Commands(_) => paths.extend(command_docs(n)),
        Of::Role(_) => paths.extend(wiring::openable(p, &n.path).into_iter().map(|role| format!("{role}.{MODELS}"))),
        _ => {}
    }
    let mut list: Vec<Node<'a>> = Vec::new();
    for node in paths.iter().filter_map(|path| p.node(path)) {
        let empty = matches!(node.of, Of::Models(m) if m.is_empty());
        if !empty && !list.iter().any(|n| n.path == node.path) {
            list.push(node);
        }
    }
    list
}

/// The command documents a command list names.
fn command_docs(list: &Node) -> Vec<String> {
    match list.of {
        Of::Commands(ids) => ids.iter().map(|id| Kind::CommandDoc.path(id)).collect(),
        _ => Vec::new(),
    }
}

/// What a document listed for reading holds, in a line: its description, or for model preferences
/// whose role they are.
fn summary(doc: &Node) -> String {
    match doc.of {
        Of::Models(_) => fill(&phrases().models, &[("role", doc.path.strip_suffix(&format!(".{MODELS}")).unwrap_or(&doc.path))]),
        _ => doc.description().baked().to_owned(),
    }
}

pub(crate) fn collect(p: &Loom, node: &Node, out: &mut Output) -> Slots {
    let rules = graph_rules();
    let mut slots = Slots::default();
    for (i, e) in p.edges.iter().enumerate() {
        let outgoing = e.from == node.path;
        if !outgoing && e.to != node.path {
            continue;
        }
        let peer_path = if outgoing { &e.to } else { &e.from };
        let Some(peer) = p.node(peer_path) else {
            out.issue("EDGE", peer_path, i + 1, 1);
            continue;
        };
        match rules.link_of(p, e) {
            // The entry lists the roles it enters.
            Some(Link::Enter) if outgoing => {
                let role = Entry::Role { path: peer.path.clone(), description: peer.description().baked().to_owned() };
                slots.roles.push(Listed::of(role, &peer));
            }
            Some(Link::Talk) => slots.communication.push(Listed::of(talk(p, node, &peer, outgoing), &peer)),
            _ => {}
        }
    }
    for (i, item) in node.stack().iter().enumerate() {
        if item != COMMANDS && item != MODELS && p.node(item).is_none() {
            out.issue("DOCK", item, i + 1, 1);
        }
    }
    for doc in attached(p, node) {
        let listed = Listed::of(Entry::Document { path: doc.path.clone(), description: summary(&doc) }, &doc);
        match doc.kind {
            Kind::Skill | Kind::Docs => slots.references.push(listed),
            Kind::Script => slots.scripts.push(listed),
            Kind::Command | Kind::CommandDoc => slots.commands.push(listed),
            Kind::Model => slots.models.push(listed),
            Kind::Entry | Kind::Role => {}
        }
    }
    if let Of::Models(models) = node.of {
        for (key, when) in models {
            slots.models.push(Listed::bare(Entry::Model { key: key.trim().to_owned(), when: when.baked().trim().to_owned() }, None));
        }
    }
    // Whatever does not follow a form the skill documents specify is answered where it was asked.
    if node.kind == Kind::Entry {
        slots.instructions.push(Listed::bare(Entry::Instruction(phrases().entry_rule.clone()), Some("EntryRule")));
    }
    let (thinking, rules) = node.instructions();
    if !thinking.trim().is_empty() {
        slots.instructions.push(Listed::bare(Entry::Instruction(fill(&phrases().thinking, &[("lang", thinking.trim())])), Some("Thinking")));
    }
    for rule in rules.iter().filter(|r| !r.trim().is_empty()) {
        slots.instructions.push(Listed::bare(Entry::Instruction(rule.clone()), Some("Rule")));
    }
    slots
}

fn talk(p: &Loom, node: &Node, peer: &Node, outgoing: bool) -> Entry {
    // A peer this node sends work to is described.
    let description = if outgoing { peer.description().baked().trim() } else { "" };
    Entry::Peer {
        path: peer.path.clone(),
        description: description.to_owned(),
        lang: message_language(node).to_owned(),
        format: message_format(p, node),
    }
}
