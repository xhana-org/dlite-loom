//! Graph rules. The content is `graph-rules.json`; the editor receives the same data and applies it the same way.
use super::{Node, Project};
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
    orchestrator: Orchestrator,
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
    /// False: an orchestrator does not accept this kind when docking.
    #[serde(default = "yes")]
    orchestrator: bool,
}

fn yes() -> bool {
    true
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
}

/// A node of `kind` that sends work over a communicating edge to a `sends_to` node
/// and receives work from no `receives_from` node.
#[derive(Deserialize, Serialize)]
struct Orchestrator {
    kind: String,
    #[serde(rename = "sendsTo")]
    sends_to: String,
    #[serde(rename = "receivesFrom")]
    receives_from: String,
}

pub fn graph_rules() -> &'static GraphRules {
    static RULES: OnceLock<GraphRules> = OnceLock::new();
    RULES.get_or_init(|| serde_json::from_str(include_str!("../graph-rules.json")).expect("graph-rules.json"))
}

fn node<'a>(p: &'a Project, id: &str) -> Option<&'a Node> {
    p.nodes.iter().find(|n| n.id == id)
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

    pub(crate) fn is_orchestrator(&self, p: &Project, id: &str) -> bool {
        let o = &self.orchestrator;
        let kind = |id: &str, kind: &str| node(p, id).is_some_and(|n| n.kind == kind);
        kind(id, &o.kind)
            && p.edges.iter().any(|e| e.communicate && e.from == id && kind(&e.to, &o.sends_to))
            && !p.edges.iter().any(|e| e.communicate && e.to == id && kind(&e.from, &o.receives_from))
    }

    /// Whether a child of `kind` may dock under `host`. `moving` is the child itself when it is already placed.
    pub fn can_dock(&self, p: &Project, kind: &str, host: &str, moving: Option<&str>) -> bool {
        let Some(h) = node(p, host) else { return false };
        let Some(child) = self.children.get(kind) else { return false };
        if !self.can_hold(&h.kind, kind) || (!child.orchestrator && self.is_orchestrator(p, host)) {
            return false;
        }
        child.per_host.is_none_or(|limit| {
            h.docked.iter().filter(|d| Some(d.as_str()) != moving && node(p, d).is_some_and(|n| n.kind == kind)).count() < limit
        })
    }

    pub(crate) fn can_end(&self, from: &str, to: &str) -> bool {
        let none = |kind: &str| self.edges.no_endpoint.iter().any(|k| k == kind);
        !none(from) && !none(to) && !self.edges.no_target.iter().any(|k| k == to)
    }

    pub(crate) fn paired(&self, a: &str, b: &str) -> bool {
        self.edges.pairs.iter().any(|[x, y]| (x == a && y == b) || (x == b && y == a))
    }

    /// Whether an edge `from → to` may exist next to the other edges, leaving out the edge `except`.
    pub fn can_connect(&self, p: &Project, from: &str, to: &str, except: Option<&str>) -> bool {
        let (Some(a), Some(b)) = (node(p, from), node(p, to)) else { return false };
        let paired = self.paired(&a.kind, &b.kind);
        from != to
            && self.can_end(&a.kind, &b.kind)
            && !p.edges.iter().any(|e| {
                Some(e.id.as_str()) != except
                    && ((e.from == from && e.to == to) || (paired && e.from == to && e.to == from))
            })
    }
}
