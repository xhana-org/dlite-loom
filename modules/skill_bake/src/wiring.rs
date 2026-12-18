//! The wiring a preset publishes for its seated agents: each role, the roles it talks to over the
//! graph's communicating edges and itself, the turnarounds worker seats get on each pair, and the
//! roles whose seats notify the user when a turn ends, and the models checked for each role. A role
//! can open exactly the roles it is wired to.
use crate::model::{Edge, Node, Project};
use loom_contract::{ROUND_TRIPS, RoleModel, Wiring};
use std::collections::{BTreeMap, BTreeSet};

pub type Peers = BTreeMap<String, BTreeMap<String, u8>>;
pub type Roles = BTreeSet<String>;
pub type Models = BTreeMap<String, Vec<RoleModel<String>>>;

/// The models checked for `role`, each with its memo as the user wrote it: the user reads them when
/// picking the model a seat opens on.
pub(crate) fn checked(p: &Project, role: &Node) -> Vec<RoleModel<String>> {
    p.role_models(role)
        .map(|(_, m)| RoleModel {
            key: m.key.trim().to_owned(),
            when: Some(m.when.text.trim()).filter(|w| !w.is_empty()).map(str::to_owned),
        })
        .collect()
}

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

pub(crate) fn wiring(p: &Project) -> Wiring<Peers, Roles, Models> {
    let mut peers = Peers::new();
    let mut notify = Roles::new();
    let mut models = Models::new();
    for role in p.nodes.iter().filter(|n| n.kind == "Role") {
        let key = role.role_key().to_owned();
        let checked = checked(p, role);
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
    Wiring { peers, notify, models }
}
