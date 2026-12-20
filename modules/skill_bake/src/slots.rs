//! What a node's auto blocks list, gathered as entries from its connections, its docked skills and its
//! own settings. Nothing here decides how an entry is written; `render` does.
use crate::communication::{message_format, message_language};
use crate::instructions::{Instruction, instructions};
use crate::model::{Node, Project, Words};
use crate::output::Output;

/// Every entry names a node by its id, which is its name.
pub(crate) enum Entry {
    /// A role this node can hand work to.
    Role { id: String, description: String },
    /// A document to read when needed, by the id `xhana read` takes.
    Document { id: String, description: String },
    /// A peer this node talks to, with the language and format it writes to that peer in.
    Peer { id: String, description: String, lang: String, format: String },
    /// The models a role this node can open runs on.
    Models { id: String, picks: Vec<loom_contract::RoleModel<String>> },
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
    /// The xhana command documents the node's command node picked.
    pub(crate) commands: Vec<Listed>,
    /// The user's scripts attached to the node, as instructions on running or reading them.
    pub(crate) scripts: Vec<Listed>,
    pub(crate) communication: Vec<Listed>,
    pub(crate) models: Vec<Listed>,
    pub(crate) instructions: Vec<Listed>,
}

pub(crate) fn collect(p: &Project, node: &Node, out: &mut Output) -> Slots {
    let mut slots = Slots::default();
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
            let role = Entry::Role { id: peer.id.clone(), description: peer.description.baked().to_owned() };
            slots.roles.push(Listed::of(role, peer));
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
            Some(doc) if doc.kind == "Command" => slots.commands.push(Listed::of(document(doc), doc)),
            Some(doc) if crate::graph_rules().is_document(&doc.kind) => slots.references.push(Listed::of(document(doc), doc)),
            Some(_) => {}
            None => out.issue("DOCK", id, i + 1, 1),
        }
    }

    // A script is listed apart from the rules: it is a tool to use, not an instruction to keep.
    for Instruction { kind, text, target } in instructions(p, node, out) {
        let listed = Listed { entry: Entry::Instruction(text), target, kind: Some(kind.to_owned()) };
        match kind {
            "Script" | "Reference" => slots.scripts.push(listed),
            _ => slots.instructions.push(listed),
        }
    }
    slots
}

/// A document listed by its id and description.
fn document(target: &Node) -> Entry {
    Entry::Document { id: target.id.clone(), description: target.description.baked().to_owned() }
}

/// The models checked for a role as one entry, opening the first model node; `None` when it has none.
fn models(p: &Project, peer: &Node) -> Option<Listed> {
    let first = p.docked_models(peer).find(|n| !n.models.is_empty())?;
    let picks = p.checked(peer, Words::baked);
    Some(Listed { entry: Entry::Models { id: peer.id.clone(), picks }, target: Some(first.id.clone()), kind: None })
}

fn talk(p: &Project, node: &Node, peer: &Node, outgoing: bool) -> Entry {
    // A peer this node sends work to is described.
    let description = if outgoing { peer.description.baked().trim() } else { "" };
    Entry::Peer {
        id: peer.id.clone(),
        description: description.to_owned(),
        lang: message_language(node).to_owned(),
        format: message_format(p, node),
    }
}
