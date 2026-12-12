use super::{Feature, Project};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const VERSION: u32 = 3;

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
        let mut nodes = HashSet::new();
        for n in &p.nodes {
            if !unique(&n.id) {
                return Err("ID");
            }
            nodes.insert(&n.id);
            if (n.yaml && n.kind != "Entry")
                || !matches!(n.kind.as_str(), "Entry" | "Role" | "Agent" | "Shared" | "Skill" | "SharedSkill" | "Model" | "Script")
            {
                return Err("FORMAT");
            }
            let point = self.positions.get(&n.id).ok_or("REFERENCE")?;
            if !point.x.is_finite() || !point.y.is_finite() {
                return Err("FORMAT");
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
        let mut owned = HashSet::new();
        for n in &p.nodes {
            let mut seen = HashSet::new();
            for id in &n.docked {
                let Some(child) = p.nodes.iter().find(|c| &c.id == id) else {
                    return Err("REFERENCE");
                };
                let shared = matches!(child.kind.as_str(), "SharedSkill" | "Script");
                let allowed = if child.kind == "Script" {
                    n.kind != "Script"
                } else {
                    n.kind == "Role" && (super::is_skill(&child.kind) || child.kind == "Model")
                };
                if !allowed
                    || !seen.insert(id)
                    || (!shared && !owned.insert(id))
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
            if edge.target_port.is_some_and(|port| port >= 12)
                || edge.source_port.is_some_and(|port| port >= 12)
                || !nodes.contains(&edge.from)
                || !nodes.contains(&edge.to)
                || p.nodes.iter().any(|n| (n.id == edge.to && n.kind == "Entry")
                    || (n.kind == "Script" && (n.id == edge.from || n.id == edge.to)))
                || edge.from == edge.to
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
