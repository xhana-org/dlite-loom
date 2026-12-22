use crate::graph::Link;
use crate::model::{Block, COMMANDS, Kind, Loom, MODELS, Of, Point, Preferences, is_node_id};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const VERSION: u32 = 10;

/// Why a loom breaks the schema, and where: the node or edge as the user names it.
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

/// Command documents that exist, each once; then model keys the dialog could show, each memo with text.
fn lists(p: &Loom, at: &str, commands: Option<&[String]>, models: Option<&Preferences>) -> Result<(), Invalid> {
    let mut seen = HashSet::new();
    if let Some(id) = commands.into_iter().flatten().find(|id| !seen.insert(*id) || !p.commands.contains_key(*id)) {
        return Err(invalid("REFERENCE", format!("{at} · {id}")));
    }
    match models.into_iter().flatten().find(|(key, when)| !model_key(key) || (when.en.is_some() && when.text.trim().is_empty())) {
        Some((key, _)) => Err(invalid("FORMAT", format!("{at} · {key}"))),
        None => Ok(()),
    }
}

impl Loom {
    /// The loom a `.loom` file holds, once it holds to the schema; a bare code when not.
    pub fn open(self) -> Result<Self, &'static str> {
        self.check().map(|()| self)
    }

    pub fn validate(&self) -> Result<(), Invalid> {
        let rules = crate::graph_rules();
        let docs = [Kind::Skill, Kind::CommandDoc, Kind::Docs, Kind::Script].into_iter();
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
            // A node holds one block per slot, and only a script holds its file, once, and its actions.
            let mut slots = HashSet::new();
            let mut files = 0;
            for block in node.blocks() {
                let fits = match block {
                    Block::Auto(a) => slots.insert(a.slot),
                    Block::Path(_) => node.kind == Kind::Script && { files += 1; files == 1 },
                    Block::Action(_) => node.kind == Kind::Script,
                    Block::Text(_) => true,
                };
                if !fits {
                    return Err(invalid("FORMAT", at()));
                }
            }
            let mut stacked = HashSet::new();
            for item in node.stack() {
                let held = match (item.as_str(), node.of) {
                    (COMMANDS, Of::Role(r)) => r.commands.is_some(),
                    (MODELS, Of::Role(r)) => r.model_preferences.is_some(),
                    (path, _) => self.node(path).is_some_and(|child| {
                        child.kind.section().is_some() && rules.has_stack(node.kind) && rules.holds(node.kind, child.kind)
                    }),
                };
                if !held || !stacked.insert(item) {
                    return Err(invalid("REFERENCE", format!("{} · {item}", at())));
                }
            }
            if let Of::Role(r) = node.of {
                // A role's own command list and model preferences are stacked on it, each once.
                let own = |word: &str| r.stack.iter().any(|s| s == word);
                if r.commands.is_some() != own(COMMANDS) || r.model_preferences.is_some() != own(MODELS) {
                    return Err(invalid("REFERENCE", at()));
                }
                if r.settings.peer_round_trips.is_some_and(|turns| !round_trips(turns)) {
                    return Err(invalid("FORMAT", at()));
                }
                lists(self, &at(), r.commands.as_deref(), r.model_preferences.as_ref())?;
            }
        }
        for (i, loose) in self.island.iter().enumerate() {
            let at = format!("island {}", i + 1);
            if loose.commands.is_some() == loose.model_preferences.is_some() {
                return Err(invalid("FORMAT", at));
            }
            lists(self, &at, loose.commands.as_deref(), loose.model_preferences.as_ref())?;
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

/// Where this device moved the loom's nodes, against the places the loom held when it looked.
#[derive(Serialize, Deserialize)]
pub struct Layout {
    baseline: BTreeMap<String, Point>,
    positions: BTreeMap<String, Point>,
}

pub type Layouts = BTreeMap<String, Layout>;
