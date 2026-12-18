//! Graph rules. The content is `graph-rules.json`; the editor receives the same data and applies it the same way.
use crate::model::{Edge, Project};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

#[derive(Deserialize, Serialize)]
pub struct GraphRules {
    /// Connection points on each side of a card, counted around it.
    ports: u8,
    /// Kinds that stack under a host instead of standing alone.
    children: BTreeMap<String, Child>,
    edges: Edges,
}

#[derive(Deserialize, Serialize)]
struct Child {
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
    /// Kinds no edge may touch.
    #[serde(rename = "noEndpoint")]
    no_endpoint: Vec<String>,
    /// Kind pairs joined by at most one edge, whichever way it points.
    pairs: Vec<[String; 2]>,
    /// Edges that list their target as a document to read. Every other edge communicates, and only
    /// a kind pair in `pairs` does.
    reference: Ends,
}

/// Kinds on either end of an edge: the edge matches when its `from` or its `to` is one of them.
#[derive(Deserialize, Serialize)]
struct Ends {
    from: Vec<String>,
    to: Vec<String>,
}

pub fn graph_rules() -> &'static GraphRules {
    static RULES: OnceLock<GraphRules> = OnceLock::new();
    RULES.get_or_init(|| serde_json::from_str(include_str!("../graph-rules.json")).expect("graph-rules.json"))
}

impl GraphRules {
    pub(crate) fn ports(&self) -> u8 {
        self.ports
    }

    pub(crate) fn is_shared(&self, kind: &str) -> bool {
        self.children.get(kind).is_some_and(|c| c.shared)
    }

    pub(crate) fn per_host(&self, kind: &str) -> Option<usize> {
        self.children.get(kind)?.per_host
    }

    pub(crate) fn can_hold(&self, host: &str, child: &str) -> bool {
        self.children.get(child).is_some_and(|c| c.hosts.iter().any(|h| h == host))
    }

    /// Whether an edge lists its target as a document to read. Decided by the kinds it joins: an edge that
    /// does not reference communicates.
    pub(crate) fn references(&self, p: &Project, e: &Edge) -> bool {
        p.node(&e.from).zip(p.node(&e.to)).is_some_and(|(a, b)| self.refers(&a.kind, &b.kind))
    }

    fn refers(&self, from: &str, to: &str) -> bool {
        let r = &self.edges.reference;
        r.from.iter().any(|k| k == from) || r.to.iter().any(|k| k == to)
    }

    /// Whether a child of `kind` may dock under `host`. `moving` is the child itself when it is already placed.
    pub fn can_dock(&self, p: &Project, kind: &str, host: &str, moving: Option<&str>) -> bool {
        let Some(h) = p.node(host) else { return false };
        let Some(child) = self.children.get(kind) else { return false };
        if !self.can_hold(&h.kind, kind) {
            return false;
        }
        child.per_host.is_none_or(|limit| {
            h.docked.iter().filter(|d| Some(d.as_str()) != moving && p.node(d).is_some_and(|n| n.kind == kind)).count() < limit
        })
    }

    pub(crate) fn can_end(&self, from: &str, to: &str) -> bool {
        let none = |kind: &str| self.edges.no_endpoint.iter().any(|k| k == kind);
        !none(from)
            && !none(to)
            && !self.edges.no_target.iter().any(|k| k == to)
            && (self.refers(from, to) || self.paired(from, to))
    }

    pub(crate) fn paired(&self, a: &str, b: &str) -> bool {
        self.edges.pairs.iter().any(|[x, y]| (x == a && y == b) || (x == b && y == a))
    }

    /// Whether an edge `from → to` may exist next to the other edges, leaving out the edge `except`.
    pub fn can_connect(&self, p: &Project, from: &str, to: &str, except: Option<&str>) -> bool {
        let (Some(a), Some(b)) = (p.node(from), p.node(to)) else { return false };
        let paired = self.paired(&a.kind, &b.kind);
        from != to
            && self.can_end(&a.kind, &b.kind)
            && !p.edges.iter().any(|e| {
                Some(e.id.as_str()) != except
                    && ((e.from == from && e.to == to) || (paired && e.from == to && e.to == from))
            })
    }
}
