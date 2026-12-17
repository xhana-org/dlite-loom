//! The wiring a preset publishes for its seated agents: each role, the roles it talks to over the
//! graph's communicating edges and itself, and the turnarounds worker seats get on each pair.
use crate::model::Project;
use loom_contract::{ROUND_TRIPS, Wiring};
use std::collections::BTreeMap;

pub type Peers = BTreeMap<String, BTreeMap<String, u8>>;

pub(crate) fn wiring(p: &Project) -> Wiring<Peers> {
    let rules = crate::graph_rules();
    let mut peers = Peers::new();
    for role in p.nodes.iter().filter(|n| n.kind == "Role") {
        let key = role.role_key().to_owned();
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
    Wiring { peers }
}
