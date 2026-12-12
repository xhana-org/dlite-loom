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
struct Point {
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
            scripts.insert(&s.id);
        }
        let mut nodes = HashSet::new();
        for n in &p.nodes {
            if !unique(&n.id) {
                return Err("ID");
            }
            nodes.insert(&n.id);
            if (n.yaml && n.kind != "Entry")
                || !matches!(n.kind.as_str(), "Entry" | "Role" | "Agent" | "Shared")
            {
                return Err("FORMAT");
            }
            let point = self.positions.get(&n.id).ok_or("REFERENCE")?;
            if !(point.x >= 0. && point.y >= 0. && point.x.is_finite() && point.y.is_finite()) {
                return Err("FORMAT");
            }
            for item in &n.stack {
                if !unique(&item.id) {
                    return Err("ID");
                }
                if let Feature::Script(id) = &item.feature
                    && !scripts.contains(id)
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
                    && !p.nodes.iter().any(|n| &n.id == id && n.kind == "Shared")
                {
                    return Err("REFERENCE");
                }
            }
            if !nodes.contains(&edge.from)
                || !nodes.contains(&edge.to)
                || edge.from == edge.to
                || !pairs.insert((&edge.from, &edge.to))
            {
                return Err("REFERENCE");
            }
        }
        Ok(())
    }
}
