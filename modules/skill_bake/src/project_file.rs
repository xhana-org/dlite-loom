use crate::loom_sections::LoomFile;
use crate::model::{Block, Feature, Project};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const VERSION: u32 = 9;

/// A project as the editor holds it. A `.loom` file writes it as [`LoomFile`]'s three sections.
#[derive(Deserialize, Serialize)]
pub struct Document {
    pub(crate) project: Project,
    #[serde(default)]
    pub(crate) positions: BTreeMap<String, Point>,
    pub(crate) serial: u64,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Point {
    pub(crate) x: f64,
    pub(crate) y: f64,
}

/// Why a document breaks the schema, and where: the node, script or edge as the user names it.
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

impl Document {
    /// The document a `.loom` file's sections describe, once it holds to the schema; a bare code when not.
    pub fn open(file: LoomFile) -> Result<Self, &'static str> {
        let doc = file.into_document().map_err(|e| e.code)?;
        doc.check()?;
        Ok(doc)
    }

    /// The document as a `.loom` file writes it.
    pub fn file(&self) -> LoomFile {
        LoomFile::from(self)
    }

    pub fn validate(&self) -> Result<(), Invalid> {
        let p = &self.project;
        let mut ids = HashSet::new();
        let mut unique = |id: &String| {
            !id.is_empty()
                && id.len() <= 128
                && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
                && id.parse::<u64>().map_or(true, |n| n <= self.serial)
                && ids.insert(id.clone())
        };
        if self.serial >= 9_007_199_254_740_991 {
            return Err(invalid("FORMAT", ""));
        }
        if self.positions.keys().any(|id| p.node(id).is_none()) {
            return Err(invalid("FORMAT", ""));
        }
        let mut scripts = HashSet::new();
        for s in &p.scripts {
            let at = || s.path.display().to_string();
            if !unique(&s.id) {
                return Err(invalid("ID", at()));
            }
            for action in &s.actions {
                if !unique(&action.id) || s.reference {
                    return Err(invalid("FORMAT", format!("{} · {}", at(), action.name)));
                }
            }
            scripts.insert(&s.id);
        }
        // A command document is checked as the node it bakes as, beside the nodes themselves.
        for n in p.nodes.iter().chain(&p.commands) {
            let at = || n.id.clone();
            if !crate::model::is_node_id(&n.id) || !unique(&n.id) {
                return Err(invalid("ID", at()));
            }
            let rules = crate::graph_rules();
            if !rules.knows(&n.kind) {
                return Err(invalid("FORMAT", at()));
            }
            if n.peer_round_trips.is_some_and(|turns| n.kind != "Role" || !round_trips(turns)) || n.notify_done && n.kind != "Role" {
                return Err(invalid("FORMAT", at()));
            }
            // The text is the truth; an English translation of nothing has nothing to translate.
            if let Some((field, _)) = n.words().find(|(_, w)| w.en.is_some() && w.text.trim().is_empty()) {
                return Err(invalid("FORMAT", format!("{} · {field}", at())));
            }
            // Only a model node lists models, each once, by a key the model dialog could show.
            let mut keys = HashSet::new();
            if let Some(m) = n.models.iter().find(|m| {
                n.kind != "Model" || !m.key.contains('/') || m.key.contains(char::is_whitespace) || !keys.insert(m.key.as_str())
            }) {
                return Err(invalid("FORMAT", format!("{} · {}", at(), m.key)));
            }
            // A node without a place is laid out by the editor.
            if self.positions.get(&n.id).is_some_and(|point| !point.x.is_finite() || !point.y.is_finite()) {
                return Err(invalid("FORMAT", at()));
            }
            // A node holds one block per slot; text blocks may repeat their titles.
            let mut slots = HashSet::new();
            if let Some(slot) = n.blocks.iter().find_map(|b| match b {
                Block::Auto(a) if !slots.insert(a.slot) => Some(a.slot.as_str()),
                _ => None,
            }) {
                return Err(invalid("FORMAT", format!("{} · {slot}", at())));
            }
            for item in &n.stack {
                if let Some(action) = &item.action {
                    let Feature::Script(script) = &item.feature else { return Err(invalid("FORMAT", at())) };
                    if !p.scripts.iter().any(|s| &s.id == script && s.actions.iter().any(|a| &a.id == action)) {
                        return Err(invalid("REFERENCE", at()));
                    }
                }
                if let Feature::Script(id) = &item.feature
                    && !scripts.contains(id)
                {
                    return Err(invalid("REFERENCE", at()));
                }
            }
        }
        // A command document holds only its own words: no stack, children or picks of its own.
        if let Some(d) = p.commands.iter().find(|d| {
            d.kind != "Command" || !d.docked.is_empty() || !d.picks.is_empty() || !d.stack.is_empty()
        }) {
            return Err(invalid("FORMAT", d.id.clone()));
        }
        // A command node reads command documents that exist, each once; no other node picks.
        for n in &p.nodes {
            let mut picked = HashSet::new();
            if (n.kind != "Command" && !n.picks.is_empty())
                || !n.picks.iter().all(|id| picked.insert(id) && p.commands.iter().any(|d| &d.id == id))
            {
                return Err(invalid("REFERENCE", n.id.clone()));
            }
        }
        let rules = crate::graph_rules();
        let node = |id: &String| p.nodes.iter().find(|n| &n.id == id);
        let kind = |id: &String| node(id).map(|n| n.kind.as_str());
        let mut owned = HashSet::new();
        for n in &p.nodes {
            let mut seen = HashSet::new();
            let mut held: BTreeMap<&str, usize> = BTreeMap::new();
            for id in &n.docked {
                let at = || format!("{} · {id}", n.id);
                let Some(child) = kind(id) else {
                    return Err(invalid("REFERENCE", at()));
                };
                let count = held.entry(child).or_default();
                *count += 1;
                if !rules.can_hold(&n.kind, child)
                    || rules.per_host(child).is_some_and(|limit| *count > limit)
                    || !seen.insert(id)
                    || (!rules.is_shared(child) && !owned.insert(id))
                {
                    return Err(invalid("REFERENCE", at()));
                }
            }
        }
        let mut pairs = HashSet::new();
        for edge in &p.edges {
            let at = || format!("{} → {}", edge.from, edge.to);
            let (Some(from), Some(to)) = (kind(&edge.from), kind(&edge.to)) else {
                return Err(invalid("REFERENCE", at()));
            };
            if edge.target_port.is_some_and(|port| port >= rules.ports())
                || edge.source_port.is_some_and(|port| port >= rules.ports())
                || !rules.can_end(from, to)
                || edge.from == edge.to
                || (rules.paired(from, to) && pairs.contains(&(&edge.to, &edge.from)))
                || !pairs.insert((&edge.from, &edge.to))
            {
                return Err(invalid("REFERENCE", at()));
            }
            if edge.round_trips.is_some_and(|turns| from != "Role" || to != "Role" || !round_trips(turns)) {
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

#[derive(Serialize, Deserialize)]
pub struct Layout {
    baseline: BTreeMap<String, Point>,
    positions: BTreeMap<String, Point>,
}

pub type Layouts = BTreeMap<String, Layout>;
