//! Graph rules. The content is `graph-rules.json`; the editor receives the same data and applies it the same way.
use crate::model::{Edge, Project};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

#[derive(Deserialize, Serialize)]
pub struct GraphRules {
    /// Connection points on each side of a card, counted around it.
    ports: u8,
    /// Every node kind a project may hold.
    kinds: BTreeMap<String, Kind>,
    edges: Edges,
}

#[derive(Deserialize, Serialize)]
struct Kind {
    /// A node of this kind is a document a seat reads (`xhana read <id>`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    document: bool,
    /// Hosts a kind stacks under. A kind with hosts never stands alone, so no edge touches it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    hosts: Vec<String>,
    /// A shared child may sit under several hosts at once.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    shared: bool,
    /// Most children of this kind one host may hold.
    #[serde(rename = "perHost", default, skip_serializing_if = "Option::is_none")]
    per_host: Option<usize>,
}

#[derive(Deserialize, Serialize)]
struct Edges {
    /// Kinds no edge may point to.
    #[serde(rename = "noTarget")]
    no_target: Vec<String>,
    /// Kind pairs that communicate, joined by at most one edge whichever way it points.
    pairs: Vec<[String; 2]>,
    /// Kinds whose edges list their target as a document to read.
    #[serde(rename = "referenceFrom")]
    reference_from: Vec<String>,
}

pub fn graph_rules() -> &'static GraphRules {
    static RULES: OnceLock<GraphRules> = OnceLock::new();
    RULES.get_or_init(|| serde_json::from_str(include_str!("../graph-rules.json")).expect("graph-rules.json"))
}

impl GraphRules {
    pub(crate) fn ports(&self) -> u8 {
        self.ports
    }

    pub(crate) fn knows(&self, kind: &str) -> bool {
        self.kinds.contains_key(kind)
    }

    /// Whether a node of `kind` is a document a seat reads.
    pub(crate) fn is_document(&self, kind: &str) -> bool {
        self.kinds.get(kind).is_some_and(|k| k.document)
    }

    pub(crate) fn is_shared(&self, kind: &str) -> bool {
        self.kinds.get(kind).is_some_and(|k| k.shared)
    }

    pub(crate) fn per_host(&self, kind: &str) -> Option<usize> {
        self.kinds.get(kind)?.per_host
    }

    pub(crate) fn can_hold(&self, host: &str, child: &str) -> bool {
        self.kinds.get(child).is_some_and(|k| k.hosts.iter().any(|h| h == host))
    }

    fn stacks(&self, kind: &str) -> bool {
        self.kinds.get(kind).is_some_and(|k| !k.hosts.is_empty())
    }

    /// Whether an edge lists its target as a document to read. Decided by the kind it leaves: an edge that
    /// does not reference communicates.
    pub(crate) fn references(&self, p: &Project, e: &Edge) -> bool {
        p.node(&e.from).is_some_and(|a| self.refers(&a.kind))
    }

    fn refers(&self, from: &str) -> bool {
        self.edges.reference_from.iter().any(|k| k == from)
    }

    /// Whether a child of `kind` may dock under `host`. `moving` is the child itself when it is already placed.
    pub fn can_dock(&self, p: &Project, kind: &str, host: &str, moving: Option<&str>) -> bool {
        let Some(h) = p.node(host) else { return false };
        let Some(child) = self.kinds.get(kind) else { return false };
        if !self.can_hold(&h.kind, kind) {
            return false;
        }
        child.per_host.is_none_or(|limit| {
            h.docked.iter().filter(|d| Some(d.as_str()) != moving && p.node(d).is_some_and(|n| n.kind == kind)).count() < limit
        })
    }

    pub(crate) fn can_end(&self, from: &str, to: &str) -> bool {
        self.kinds.contains_key(from)
            && self.kinds.contains_key(to)
            && !self.stacks(from)
            && !self.stacks(to)
            && !self.edges.no_target.iter().any(|k| k == to)
            && (self.refers(from) || self.paired(from, to))
    }

    pub(crate) fn paired(&self, a: &str, b: &str) -> bool {
        self.edges.pairs.iter().any(|[x, y]| (x == a && y == b) || (x == b && y == a))
    }

    /// Whether an edge `from → to` may exist next to the other edges, leaving out the edge `except` names
    /// by its ends (the one being moved).
    pub fn can_connect(&self, p: &Project, from: &str, to: &str, except: Option<(&str, &str)>) -> bool {
        let (Some(a), Some(b)) = (p.node(from), p.node(to)) else { return false };
        let paired = self.paired(&a.kind, &b.kind);
        from != to
            && self.can_end(&a.kind, &b.kind)
            && !p.edges.iter().any(|e| {
                Some((e.from.as_str(), e.to.as_str())) != except
                    && ((e.from == from && e.to == to) || (paired && e.from == to && e.to == from))
            })
    }
}

