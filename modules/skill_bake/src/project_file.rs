use crate::loom_sections::LoomFile;
use crate::model::{Block, Feature, Project};
use crate::seed::is_heading_key;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const VERSION: u32 = 8;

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
                && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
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
            if s.reference && s.body.is_some() {
                return Err(invalid("FORMAT", at()));
            }
            for action in &s.actions {
                if !unique(&action.id) || s.reference {
                    return Err(invalid("FORMAT", format!("{} · {}", at(), action.name)));
                }
            }
            scripts.insert(&s.id);
        }
        // A shared skill document is checked as the node it bakes as, beside the nodes themselves.
        for n in p.nodes.iter().chain(p.nodes.iter().flat_map(|n| &n.docs)) {
            let at = || n.label();
            if !unique(&n.id) {
                return Err(invalid("ID", at()));
            }
            let rules = crate::graph_rules();
            if !rules.knows(&n.kind) || (n.format.is_some() && !rules.formats(&n.kind)) {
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
            let mut block_ids = HashSet::new();
            for b in &n.blocks {
                let bid = b.id();
                if bid.is_empty() || bid.len() > 128 || !block_ids.insert(bid) {
                    return Err(invalid("ID", at()));
                }
                // An app-made block's heading is a key; only a user's own block holds words.
                match b {
                    Block::Text { custom: true, .. } => {}
                    Block::Text { heading, .. } | Block::Auto { heading, .. } if !is_heading_key(heading) => {
                        return Err(invalid("FORMAT", format!("{} · {heading}", at())));
                    }
                    _ => {}
                }
            }
            for item in &n.stack {
                if !unique(&item.id) {
                    return Err(invalid("ID", at()));
                }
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
        // One shared skill node holds every shared document; each host lists the ones it reads.
        let mut shared = p.nodes.iter().filter(|n| n.kind == "SharedSkill");
        let skill = shared.next();
        if let Some(extra) = shared.next() {
            return Err(invalid("FORMAT", extra.label()));
        }
        for n in &p.nodes {
            let at = || n.label();
            // A document holds only its own words: no stack, children or picks of its own.
            let a_doc = |d: &crate::model::Node| {
                d.kind == "SharedSkill" && d.docs.is_empty() && d.docked.is_empty() && d.picks.is_empty() && d.stack.is_empty() && d.key.is_empty()
            };
            if (n.kind != "SharedSkill" && !n.docs.is_empty()) || !n.docs.iter().all(a_doc) {
                return Err(invalid("FORMAT", at()));
            }
            let docks = skill.is_some_and(|s| n.docked.contains(&s.id));
            let mut picked = HashSet::new();
            if docks == n.picks.is_empty()
                || !n.picks.iter().all(|id| picked.insert(id) && skill.is_some_and(|s| s.docs.iter().any(|d| &d.id == id)))
            {
                return Err(invalid("REFERENCE", at()));
            }
        }
        let rules = crate::graph_rules();
        let node = |id: &String| p.nodes.iter().find(|n| &n.id == id);
        let kind = |id: &String| node(id).map(|n| n.kind.as_str());
        let name = |id: &String| node(id).map_or_else(|| id.clone(), |n| n.label());
        let mut owned = HashSet::new();
        for n in &p.nodes {
            let mut seen = HashSet::new();
            let mut held: BTreeMap<&str, usize> = BTreeMap::new();
            for id in &n.docked {
                let at = || format!("{} · {}", n.label(), name(id));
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
            let at = || format!("{} → {}", name(&edge.from), name(&edge.to));
            if !unique(&edge.id) {
                return Err(invalid("ID", at()));
            }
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
