//! What a node's auto blocks list, gathered as entries from its connections, its docked skills and its
//! own settings. Nothing here decides how an entry is written; `render` does.
use crate::communication::{message_format, message_language};
use crate::instructions::{Instruction, instructions};
use crate::model::{Node, Project, is_skill};
use crate::output::Output;
use std::collections::HashSet;
use std::path::{Component, Path};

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

pub(crate) struct ModelPick {
    pub(crate) name: String,
    pub(crate) when: Option<String>,
}

pub(crate) enum Entry {
    /// A role this node can hand work to, listed under the key it is addressed by.
    Role { key: String, name: String, description: String, path: String },
    /// A document to read when needed.
    Document { name: String, description: String, path: String },
    /// A peer this node talks to, with the language and format it writes to that peer in.
    Peer { peer: PeerName, path: String, description: String, lang: String, format: String },
    /// The models a role this node can open runs on.
    Models { peer: PeerName, picks: Vec<ModelPick> },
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
        if outgoing && reference {
            let path = relative_path(&node.path, &peer.path);
            if peer.kind != "Role" {
                slots.references.push(Listed::of(document(peer, path), peer));
            } else if let Some(role) = role(peer, path, &mut role_keys) {
                slots.roles.push(Listed::of(role, peer));
            } else {
                out.issue("ROLE_KEY", peer.role_key(), i + 1, 1);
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
            Some(skill) if is_skill(&skill.kind) => {
                let path = relative_path(&node.path, &node.skill_path(skill));
                slots.references.push(Listed::of(document(skill, path), skill));
            }
            // A project document, listed by its path from the project root; nothing is written for it.
            Some(doc) if doc.kind == "Docs" => match project_path(&doc.path) {
                Some(path) => slots.references.push(Listed::of(document(doc, path), doc)),
                None => out.issue("DOCS_PATH", doc.title(), i + 1, 1),
            },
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

/// Relative path from `from_file`'s folder to `to_file` (forward slashes), so an agent reading
/// `from_file` resolves references inside the published bundle without guessing parent folders.
fn relative_path(from_file: &Path, to_file: &Path) -> String {
    let from_dir: Vec<_> = from_file
        .parent()
        .into_iter()
        .flat_map(Path::components)
        .filter_map(|c| match c { Component::Normal(s) => Some(s), _ => None })
        .collect();
    let to_parts: Vec<_> = to_file
        .components()
        .filter_map(|c| match c { Component::Normal(s) => Some(s), _ => None })
        .collect();
    let common = from_dir.iter().zip(to_parts.iter()).take_while(|(a, b)| a == b).count();
    let mut out = Vec::with_capacity(from_dir.len() - common + to_parts.len() - common);
    for _ in common..from_dir.len() {
        out.push("..".to_owned());
    }
    for part in &to_parts[common..] {
        out.push(part.to_string_lossy().into_owned());
    }
    out.join("/")
}

/// A path inside the project, written with `/`: relative, not empty, never leaving the project root.
fn project_path(path: &Path) -> Option<String> {
    let inside = !path.as_os_str().is_empty() && path.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    inside.then(|| path.display().to_string().replace('\\', "/"))
}

fn document(target: &Node, path: String) -> Entry {
    Entry::Document { name: target.title().to_owned(), description: target.description.baked().to_owned(), path }
}

/// A role entry, or `None` when its key is empty or already listed.
fn role(target: &Node, path: String, seen: &mut HashSet<String>) -> Option<Entry> {
    let key = target.role_key();
    (!key.trim().is_empty() && seen.insert(key.to_owned())).then(|| Entry::Role {
        key: key.to_owned(),
        name: target.title().to_owned(),
        description: target.description.baked().to_owned(),
        path,
    })
}

/// The models a role offers as one entry, opening the first model node; `None` when it offers none.
fn models(p: &Project, peer: &Node) -> Option<Listed> {
    let offered: Vec<_> = p
        .docked_models(peer)
        .flat_map(|n| n.choices.iter().filter(|c| !c.off).map(move |c| (n, c)))
        .collect();
    let (first, _) = offered.first()?;
    let picks = offered
        .iter()
        .map(|(_, c)| ModelPick { name: c.name(), when: c.when(&p.catalog).map(str::to_owned) })
        .collect();
    Some(Listed { entry: Entry::Models { peer: PeerName::of(peer), picks }, target: Some(first.id.clone()), kind: None })
}

fn talk(p: &Project, node: &Node, peer: &Node, outgoing: bool) -> Entry {
    // A peer this node sends work to is described.
    let description = if outgoing { peer.description.baked().trim() } else { "" };
    Entry::Peer {
        peer: PeerName::of(peer),
        path: relative_path(&node.path, &peer.path),
        description: description.to_owned(),
        lang: message_language(node).to_owned(),
        format: message_format(p, node),
    }
}
