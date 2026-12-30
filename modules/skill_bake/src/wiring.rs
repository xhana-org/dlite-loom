//! The wiring of a preset's seated agents: each role, the roles it talks to over the graph's
//! communicating edges and itself, the turnarounds worker seats get on each pair, the roles whose
//! seats notify the user when a turn ends, the models each role prefers, and the roles a new chat can
//! take a seat as. A role can open exactly the roles it is wired to. Each role is named by its path.
use crate::graph::Link;
use crate::model::{Edge, Preset};
use loom_contract::{ROUND_TRIPS, Wiring};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

pub type Peers = BTreeMap<String, BTreeMap<String, u8>>;
pub type Roles = BTreeSet<String>;
pub type Models = BTreeMap<String, Vec<String>>;
pub type Seats = Vec<String>;
/// A preset's wiring, with the folder its seats write file messages in.
pub type PresetWiring = Wiring<Peers, Roles, Models, Seats, PathBuf, BTreeMap<String, loom_contract::ExecutionTarget<String>>>;

/// The edges of `p` that mean `link`.
fn links(p: &Preset, link: Link) -> impl Iterator<Item = &Edge> {
    let rules = crate::graph_rules();
    p.edges.iter().filter(move |e| rules.link_of(p, e) == Some(link))
}

/// The roles an edge enters, in the preset's order.
pub(crate) fn seats(p: &Preset) -> Seats {
    let entered: BTreeSet<&str> = links(p, Link::Enter).map(|e| e.to.as_str()).collect();
    p.roles().map(|(path, _)| path).filter(|path| entered.contains(path.as_str())).collect()
}

pub(crate) fn wiring(p: &Preset) -> PresetWiring {
    let mut peers = Peers::new();
    let mut notify = Roles::new();
    let mut models = Models::new();
    let mut executions = BTreeMap::new();
    for (key, role) in p.roles() {
        if let Some(target) = &role.settings.execution {
            executions.insert(key.clone(), target.clone());
        }
        let checked: Vec<String> = p.node(&key).map(|node| crate::slots::models(p, &node).into_iter().map(|m| m.key).collect()).unwrap_or_default();
        if !checked.is_empty() {
            models.insert(key.clone(), checked);
        }
        if role.settings.notify_done {
            notify.insert(key.clone());
        }
        peers.entry(key.clone()).or_default().insert(key, role.settings.peer_round_trips.unwrap_or(ROUND_TRIPS));
    }
    for e in links(p, Link::Talk) {
        let turns = e.round_trips.unwrap_or(ROUND_TRIPS);
        peers.entry(e.from.clone()).or_default().insert(e.to.clone(), turns);
        peers.entry(e.to.clone()).or_default().insert(e.from.clone(), turns);
    }
    Wiring { peers, notify, models, executions, seats: seats(p), messages: p.entry.settings.message_directory.clone() }
}
