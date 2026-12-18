//! The wiring a preset publishes for its seated agents: each role, the roles it talks to over the
//! graph's communicating edges and itself, the turnarounds worker seats get on each pair, and the
//! roles whose seats notify the user when a turn ends.
use crate::model::Project;
use loom_contract::{ROUND_TRIPS, Wiring};
use std::collections::{BTreeMap, BTreeSet};

pub type Peers = BTreeMap<String, BTreeMap<String, u8>>;
pub type Roles = BTreeSet<String>;

pub(crate) fn wiring(p: &Project) -> Wiring<Peers, Roles> {
    let rules = crate::graph_rules();
    let mut peers = Peers::new();
    let mut notify = Roles::new();
    for role in p.nodes.iter().filter(|n| n.kind == "Role") {
        let key = role.role_key().to_owned();
        if role.notify_done {
            notify.insert(key.clone());
        }
        peers.entry(key.clone()).or_default().insert(key, role.peer_round_trips.unwrap_or(ROUND_TRIPS));
    }
    for edge in p.edges.iter().filter(|e| !rules.references(p, e)) {
        let (Some(a), Some(b)) = (p.node(&edge.from), p.node(&edge.to)) else { continue };
        if a.kind != "Role" || b.kind != "Role" {
            continue;
        }
        let turns = edge.round_trips.unwrap_or(ROUND_TRIPS);
        peers.entry(a.role_key().to_owned()).or_default().insert(b.role_key().to_owned(), turns);
        peers.entry(b.role_key().to_owned()).or_default().insert(a.role_key().to_owned(), turns);
    }
    Wiring { peers, notify }
}
