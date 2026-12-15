use super::{Block, Feature, Project};
use super::seed::is_heading_key;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const VERSION: u32 = 4;

#[derive(Deserialize, Serialize)]
pub struct Document {
    pub(super) project: Project,
    positions: BTreeMap<String, Point>,
    serial: u64,
}

#[derive(Deserialize, Serialize)]
pub struct Point {
    x: f64,
    y: f64,
}

impl Document {
    pub fn validate(&self) -> Result<(), &'static str> {
        let p = &self.project;
        let mut ids = HashSet::new();
        let mut unique = |id: &String| {
            !id.is_empty()
                && id.len() <= 128
                && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
                && id.parse::<u64>().map_or(true, |n| n <= self.serial)
                && ids.insert(id.clone())
        };
        if self.serial >= 9_007_199_254_740_991 || self.positions.len() != p.nodes.len() {
            return Err("FORMAT");
        }
        let mut scripts = HashSet::new();
        for s in &p.scripts {
            if !unique(&s.id) {
                return Err("ID");
            }
            if s.reference && s.body.is_some() {
                return Err("FORMAT");
            }
            for action in &s.actions {
                if !unique(&action.id) || s.reference {
                    return Err("FORMAT");
                }
            }
            scripts.insert(&s.id);
        }
        for n in &p.nodes {
            if !unique(&n.id) {
                return Err("ID");
            }
            if (n.yaml && n.kind != "Entry")
                || !matches!(n.kind.as_str(), "Entry" | "Role" | "Agent" | "Shared" | "Skill" | "SharedSkill" | "Model" | "Script")
            {
                return Err("FORMAT");
            }
            let point = self.positions.get(&n.id).ok_or("REFERENCE")?;
            if !point.x.is_finite() || !point.y.is_finite() {
                return Err("FORMAT");
            }
            let mut block_ids = HashSet::new();
            for b in &n.blocks {
                let bid = b.id();
                if bid.is_empty() || bid.len() > 128 || !block_ids.insert(bid) {
                    return Err("ID");
                }
                // An app-made block's heading is a key; only a user's own block holds words.
                match b {
                    Block::Text { custom: true, .. } => {}
                    Block::Text { heading, .. } | Block::Auto { heading, .. } if !is_heading_key(heading) => return Err("FORMAT"),
                    _ => {}
                }
            }
            for item in &n.stack {
                if !unique(&item.id) {
                    return Err("ID");
                }
                if let Some(action) = &item.action {
                    let Feature::Script(script) = &item.feature else { return Err("FORMAT") };
                    if !p.scripts.iter().any(|s| &s.id == script && s.actions.iter().any(|a| &a.id == action)) {
                        return Err("REFERENCE");
                    }
                }
                if let Feature::Script(id) = &item.feature
                    && !scripts.contains(id)
                {
                    return Err("REFERENCE");
                }
            }
        }
        let rules = super::graph_rules();
        let kind = |id: &String| p.nodes.iter().find(|n| &n.id == id).map(|n| n.kind.as_str());
        let mut owned = HashSet::new();
        for n in &p.nodes {
            let mut seen = HashSet::new();
            let mut held: BTreeMap<&str, usize> = BTreeMap::new();
            for id in &n.docked {
                let Some(child) = kind(id) else {
                    return Err("REFERENCE");
                };
                let count = held.entry(child).or_default();
                *count += 1;
                if !rules.can_hold(&n.kind, child)
                    || rules.per_host(child).is_some_and(|limit| *count > limit)
                    || !seen.insert(id)
                    || (!rules.is_shared(child) && !owned.insert(id))
                {
                    return Err("REFERENCE");
                }
            }
        }
        let mut pairs = HashSet::new();
        for edge in &p.edges {
            if !unique(&edge.id) {
                return Err("ID");
            }
            for message in &edge.messages {
                if !unique(&message.id) {
                    return Err("ID");
                }
                if let Some(id) = &message.skill
                    && !p.nodes.iter().any(|n| &n.id == id && matches!(n.kind.as_str(), "Shared" | "Skill" | "SharedSkill"))
                {
                    return Err("REFERENCE");
                }
            }
            let (Some(from), Some(to)) = (kind(&edge.from), kind(&edge.to)) else {
                return Err("REFERENCE");
            };
            if edge.target_port.is_some_and(|port| port >= rules.ports())
                || edge.source_port.is_some_and(|port| port >= rules.ports())
                || !rules.can_end(from, to)
                || edge.from == edge.to
                || (rules.paired(from, to) && pairs.contains(&(&edge.to, &edge.from)))
                || !pairs.insert((&edge.from, &edge.to))
            {
                return Err("REFERENCE");
            }
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
pub struct Layout {
    baseline: BTreeMap<String, Point>,
    positions: BTreeMap<String, Point>,
}

pub type Layouts = BTreeMap<String, Layout>;
