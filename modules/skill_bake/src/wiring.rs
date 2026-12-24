//! The wiring of a preset's seated agents: each role, the roles it talks to over the graph's
//! communicating edges and itself, the turnarounds worker seats get on each pair, the roles whose
//! seats notify the user when a turn ends, the models each role prefers, and the roles a new chat can
//! take a seat as. A role can open exactly the roles it is wired to. Each role is named by its path.
use crate::graph::Link;
use crate::model::{Edge, Preset};
use loom_contract::{ROUND_TRIPS, RoleModel, Wiring};
use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;

pub type Peers = BTreeMap<String, BTreeMap<String, u8>>;
pub type Roles = BTreeSet<String>;
pub type Models = BTreeMap<String, Vec<RoleModel<String>>>;
pub type Seats = Vec<String>;
/// A preset's wiring, with the folder its seats write file messages in.
pub type PresetWiring = Wiring<Peers, Roles, Models, Seats, PathBuf>;

/// The edges of `p` that mean `link`.
fn links(p: &Preset, link: Link) -> impl Iterator<Item = &Edge> {
    let rules = crate::graph_rules();
    p.edges.iter().filter(move |e| rules.link_of(p, e) == Some(link))
}

/// The roles `role` can open: itself first, then each role an edge wires it to, either way, once.
pub(crate) fn openable(p: &Preset, role: &str) -> Vec<String> {
    let mut open = vec![role.to_owned()];
    for e in links(p, Link::Talk) {
        let other = if e.from == role { &e.to } else if e.to == role { &e.from } else { continue };
        if !open.contains(other) {
            open.push(other.clone());
        }
    }
    open
}

/// The roles an edge enters, in the preset's order.
fn seats(p: &Preset) -> Seats {
    let entered: BTreeSet<&str> = links(p, Link::Enter).map(|e| e.to.as_str()).collect();
    p.roles().map(|(path, _)| path).filter(|path| entered.contains(path.as_str())).collect()
}

pub(crate) fn wiring(p: &Preset) -> PresetWiring {
    let mut peers = Peers::new();
    let mut notify = Roles::new();
    let mut models = Models::new();
    for (key, role) in p.roles() {
        let checked: Vec<_> = role.model_preferences.iter().flatten().map(|(key, when)| RoleModel {
            key: key.trim().to_owned(),
            when: Some(when.written().trim()).filter(|w| !w.is_empty()).map(str::to_owned),
        }).collect();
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
    Wiring { peers, notify, models, seats: seats(p), messages: p.entry.settings.message_directory.clone() }
}
