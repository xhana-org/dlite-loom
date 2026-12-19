//! What a node's auto blocks list, gathered as entries from its connections, its docked skills and its
//! own settings. Nothing here decides how an entry is written; `render` does.
use crate::communication::{message_format, message_language};
use crate::instructions::{Instruction, instructions};
use crate::model::{Node, Project, Words, is_skill};
use crate::output::Output;
use std::collections::HashSet;

/// A peer as its entries head it: its name, and its role key when it has one.
pub(crate) struct PeerName {
    pub(crate) name: String,
    pub(crate) key: Option<String>,
}

impl PeerName {
    fn of(node: &Node) -> Self {
        let key = node.key.trim();
        let key = (node.kind == "Role" && !key.is_empty()).then(|| key.to_owned());
        Self { name: node.title().to_owned(), key }
    }
}

pub(crate) enum Entry {
    /// A role this node can hand work to, listed under the key it is addressed by.
    Role { key: String, name: String, description: String },
    /// A document to read when needed, by the id `xhana read` takes.
    Document { id: String, name: String, description: String },
    /// A peer this node talks to, with the language and format it writes to that peer in.
    Peer { peer: PeerName, description: String, lang: String, format: String },
    /// The models a role this node can open runs on.
    Models { peer: PeerName, picks: Vec<loom_contract::RoleModel<String>> },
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
        Self { entry, target: Some(node.id.clone()), kind: Some(node.kind.clone()) }
    }
}

#[derive(Default)]
pub(crate) struct Slots {
    pub(crate) roles: Vec<Listed>,
    pub(crate) references: Vec<Listed>,
    pub(crate) communication: Vec<Listed>,
    pub(crate) models: Vec<Listed>,
    pub(crate) instructions: Vec<Listed>,
}

pub(crate) fn collect(p: &Project, node: &Node, out: &mut Output) -> Slots {
    let mut slots = Slots::default();
    let mut role_keys = HashSet::new();
    for (i, e) in p.edges.iter().enumerate() {
        let outgoing = e.from == node.id;
        if !outgoing && e.to != node.id {
            continue;
        }
        let peer_id = if outgoing { &e.to } else { &e.from };
        let Some(peer) = p.node(peer_id) else {
            out.issue("EDGE", peer_id, i + 1, 1);
            continue;
        };
        let reference = crate::graph_rules().references(p, e);
        // A reference edge leaves the entry for a role, so the entry lists the role to open.
        if outgoing && reference {
            match role(peer, &mut role_keys) {
                Some(role) => slots.roles.push(Listed::of(role, peer)),
                None => out.issue("ROLE_KEY", peer.role_key(), i + 1, 1),
            }
        }
        if reference {
            continue;
        }
        slots.communication.push(Listed::of(talk(p, node, peer, outgoing), peer));
    }

    // A role opens the roles it is wired to, so its document lists the models each of them runs on.
    if node.kind == "Role" {
        slots.models.extend(crate::wiring::openable(p, node).into_iter().filter_map(|role| models(p, role)));
    }

    for (i, id) in node.docked.iter().enumerate() {
        match p.node(id) {
            Some(doc) if is_skill(&doc.kind) || doc.kind == "Docs" => slots.references.push(Listed::of(document(doc), doc)),
            Some(_) => {}
            None => out.issue("DOCK", id, i + 1, 1),
        }
    }

    slots.instructions = instructions(p, node, out)
        .into_iter()
        .map(|Instruction { kind, text, target }| Listed { entry: Entry::Instruction(text), target, kind: Some(kind.to_owned()) })
        .collect();
    slots
}

/// A document listed by its id, name and description.
fn document(target: &Node) -> Entry {
    Entry::Document { id: target.id.clone(), name: target.title().to_owned(), description: target.description.baked().to_owned() }
}

/// A role entry, or `None` when its key is empty or already listed.
fn role(target: &Node, seen: &mut HashSet<String>) -> Option<Entry> {
    let key = target.role_key();
    (!key.trim().is_empty() && seen.insert(key.to_owned())).then(|| Entry::Role {
        key: key.to_owned(),
        name: target.title().to_owned(),
        description: target.description.baked().to_owned(),
    })
}

/// The models checked for a role as one entry, opening the first model node; `None` when it has none.
fn models(p: &Project, peer: &Node) -> Option<Listed> {
    let first = p.docked_models(peer).find(|n| !n.models.is_empty())?;
    let picks = p.checked(peer, Words::baked);
    Some(Listed { entry: Entry::Models { peer: PeerName::of(peer), picks }, target: Some(first.id.clone()), kind: None })
}

fn talk(p: &Project, node: &Node, peer: &Node, outgoing: bool) -> Entry {
    // A peer this node sends work to is described.
    let description = if outgoing { peer.description.baked().trim() } else { "" };
    Entry::Peer {
        peer: PeerName::of(peer),
        description: description.to_owned(),
        lang: message_language(node).to_owned(),
        format: message_format(p, node),
    }
}
