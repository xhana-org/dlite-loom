//! The wiring of a loom's seated agents: each role, the roles it talks to over the
//! graph's communicating edges and itself, the turnarounds worker seats get on each pair, and the
//! roles whose seats notify the user when a turn ends, the models checked for each role, and the
//! roles a new chat can take a seat as. A role can open exactly the roles it is wired to.
use crate::model::{Edge, Node, Project, Words};
use loom_contract::{ROUND_TRIPS, RoleModel, RoleSeat, Wiring};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

pub type Peers = BTreeMap<String, BTreeMap<String, u8>>;
pub type Roles = BTreeSet<String>;
pub type Models = BTreeMap<String, Vec<RoleModel<String>>>;
pub type Seats = Vec<RoleSeat<String>>;
/// A loom's wiring, with the folder its seats write file messages in.
pub type LoomWiring = Wiring<Peers, Roles, Models, Seats, PathBuf>;

/// Each communicating edge between two roles, with its two ends.
fn role_pairs(p: &Project) -> impl Iterator<Item = (&Edge, &Node, &Node)> {
    let rules = crate::graph_rules();
    p.edges.iter().filter(move |e| !rules.references(p, e)).filter_map(move |e| {
        let (a, b) = (p.node(&e.from)?, p.node(&e.to)?);
        (a.kind == "Role" && b.kind == "Role").then_some((e, a, b))
    })
}

/// The roles `role` can open: itself first, then each role an edge wires it to, either way, once.
pub(crate) fn openable<'a>(p: &'a Project, role: &'a Node) -> Vec<&'a Node> {
    let mut open = vec![role];
    for (_, a, b) in role_pairs(p) {
        let other = if a.id == role.id { b } else if b.id == role.id { a } else { continue };
        if !open.iter().any(|n| n.id == other.id) {
            open.push(other);
        }
    }
    open
}

/// The roles an edge joins to the entry node, in the project's order; a key taken by an earlier role is skipped.
fn seats(p: &Project) -> Seats {
    let rules = crate::graph_rules();
    let entered: BTreeSet<&str> = p.edges.iter().filter(|e| rules.references(p, e)).map(|e| e.to.as_str()).collect();
    let mut seats = Seats::new();
    for role in p.nodes.iter().filter(|n| n.kind == "Role" && entered.contains(n.id.as_str())) {
        let key = role.role_key();
        if key.is_empty() || seats.iter().any(|s| s.key == key) {
            continue;
        }
        let name = role.name.text.trim();
        seats.push(RoleSeat { key: key.to_owned(), name: if name.is_empty() { key } else { name }.to_owned() });
    }
    seats
}

pub(crate) fn wiring(p: &Project) -> LoomWiring {
    let mut peers = Peers::new();
    let mut notify = Roles::new();
    let mut models = Models::new();
    for role in p.nodes.iter().filter(|n| n.kind == "Role") {
        let key = role.role_key().to_owned();
        let checked = p.checked(role, Words::written);
        if !checked.is_empty() {
            models.entry(key.clone()).or_insert(checked);
        }
        if role.notify_done {
            notify.insert(key.clone());
        }
        peers.entry(key.clone()).or_default().insert(key, role.peer_round_trips.unwrap_or(ROUND_TRIPS));
    }
    for (edge, a, b) in role_pairs(p) {
        let turns = edge.round_trips.unwrap_or(ROUND_TRIPS);
        peers.entry(a.role_key().to_owned()).or_default().insert(b.role_key().to_owned(), turns);
        peers.entry(b.role_key().to_owned()).or_default().insert(a.role_key().to_owned(), turns);
    }
    Wiring { peers, notify, models, seats: seats(p), messages: p.message_directory.clone() }
}
