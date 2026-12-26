use crate::graph::Link;
use loom_contract::is_node_id;
use crate::model::{Block, Kind, Preset, OWN, Of, Point, own_kind};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const VERSION: u32 = 12;

/// Why a preset breaks the schema, and where: the node or edge as the user names it.
#[derive(Debug, PartialEq, Serialize)]
pub struct Invalid {
    pub code: &'static str,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub at: String,
}

/// A turnaround limit the graph may set for worker seats.
fn round_trips(turns: u8) -> bool {
    (1..=loom_contract::MAX_ROUND_TRIPS).contains(&turns)
}

fn invalid(code: &'static str, at: impl Into<String>) -> Invalid {
    Invalid { code, at: at.into() }
}

/// A key the model dialog could show (`agent/model[/effort]`): an agent, then a model under whatever
/// ID the agent takes.
fn model_key(key: &str) -> bool {
    key.split_once('/').is_some_and(|(agent, model)| ![agent, model].iter().any(|part| part.trim().is_empty()))
}

/// A role's own list: names, each once, of command documents the preset holds; or model keys the dialog could show.
fn list(p: &Preset, at: &str, of: Of) -> Result<(), Invalid> {
    match of {
        Of::Commands(ids, inline) => {
            let mut seen = HashSet::new();
            for id in inline {
                if !ids.contains(id) || !seen.insert(id) {
                    return Err(invalid("REFERENCE", format!("{at} · {id}")));
                }
            }
            seen.clear();
            ids.iter().find(|id| !seen.insert(*id) || !p.commands.contains_key(*id)).map_or(Ok(()), |id| Err(invalid("REFERENCE", format!("{at} · {id}"))))
        }
        Of::Models(keys) => {
            let mut seen = HashSet::new();
            keys.iter().find(|key| !model_key(key) || !seen.insert(*key)).map_or(Ok(()), |key| Err(invalid("FORMAT", format!("{at} · {key}"))))
        }
        _ => Ok(()),
    }
}

impl Preset {
    /// The preset a `.toml` file holds, once it holds to the schema; a bare code when not.
    pub fn open(self) -> Result<Self, &'static str> {
        self.check().map(|()| self)
    }

    pub fn validate(&self) -> Result<(), Invalid> {
        let rules = crate::graph_rules();
        let docs = [Kind::Skill, Kind::CommandDoc, Kind::Docs].into_iter();
        let mut ids = self.roles.keys().map(|id| (Kind::Role, id)).chain(docs.flat_map(|k| self.section(k).into_iter().flat_map(|s| s.keys()).map(move |id| (k, id))));
        if let Some((kind, id)) = ids.find(|(_, id)| !is_node_id(id)) {
            return Err(invalid("ID", kind.path(id)));
        }
        for node in self.nodes() {
            let at = || node.path.clone();
            // The text is the truth; an English translation of nothing has nothing to translate.
            if let Some((field, _)) = node.words().find(|(_, w)| w.en.is_some() && w.text.trim().is_empty()) {
                return Err(invalid("FORMAT", format!("{} · {field}", at())));
            }
            let mut slots = HashSet::new();
            if !node.blocks().iter().all(|b| if let Block::Auto(a) = b { slots.insert(a.slot) } else { true }) {
                return Err(invalid("FORMAT", at()));
            }
            let mut stacked = HashSet::new();
            for item in node.stack() {
                let held = match (own_kind(item), node.of) {
                    (Some(kind), Of::Role(r)) => r.own(kind).is_some(),
                    _ => self.node(item).is_some_and(|child| {
                        child.kind.section().is_some() && rules.has_stack(node.kind) && rules.holds(node.kind, child.kind)
                    }),
                };
                if !held || !stacked.insert(item) {
                    return Err(invalid("REFERENCE", format!("{} · {item}", at())));
                }
            }
            if let Of::Role(r) = node.of {
                if r.commands.is_none() && !r.inline_commands.is_empty() {
                    return Err(invalid("REFERENCE", at()));
                }
                // A role's own lists are stacked on it, each once.
                if OWN.iter().any(|(word, kind)| r.own(*kind).is_some() != r.stack.iter().any(|s| s == word)) {
                    return Err(invalid("REFERENCE", at()));
                }
                if r.settings.peer_round_trips.is_some_and(|turns| !round_trips(turns)) {
                    return Err(invalid("FORMAT", at()));
                }
                if let Some(target) = &r.settings.execution
                    && (target.runtime.len() != 32 || !target.runtime.bytes().all(|b| b.is_ascii_hexdigit())
                        || target.workspace.trim().is_empty()) {
                    return Err(invalid("FORMAT", at()));
                }
                OWN.iter().filter_map(|(_, kind)| r.own(*kind)).try_for_each(|of| list(self, &at(), of))?;
            }
        }
        for (i, loose) in self.island.iter().enumerate() {
            let at = format!("island {}", i + 1);
            if loose.commands.is_none() && !loose.inline_commands.is_empty() {
                return Err(invalid("REFERENCE", at));
            }
            let held: Vec<_> = OWN.iter().filter_map(|(_, kind)| loose.own(*kind)).collect();
            let [of] = held[..] else { return Err(invalid("FORMAT", at)) };
            list(self, &at, of)?;
        }
        let mut pairs = HashSet::new();
        for edge in &self.edges {
            let at = || format!("{} → {}", edge.from, edge.to);
            let link = rules.link_of(self, edge);
            if link.is_none()
                || edge.target_port.is_some_and(|port| port >= rules.ports())
                || edge.source_port.is_some_and(|port| port >= rules.ports())
                || edge.from == edge.to
                || (link == Some(Link::Talk) && pairs.contains(&(&edge.to, &edge.from)))
                || !pairs.insert((&edge.from, &edge.to))
            {
                return Err(invalid("REFERENCE", at()));
            }
            if edge.round_trips.is_some_and(|turns| link != Some(Link::Talk) || !round_trips(turns)) {
                return Err(invalid("FORMAT", at()));
            }
        }
        Ok(())
    }

    /// The schema check as a bare code, for readers that only accept or refuse a file.
    pub fn check(&self) -> Result<(), &'static str> {
        self.validate().map_err(|e| e.code)
    }
}

/// Where this device moved the preset's nodes, against the places the preset held when it looked.
#[derive(Serialize, Deserialize)]
pub struct Layout {
    baseline: BTreeMap<String, Point>,
    positions: BTreeMap<String, Point>,
}

pub type Layouts = BTreeMap<String, Layout>;
