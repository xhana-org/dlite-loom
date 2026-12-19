//! Graph rules. The content is `graph-rules.json`; the editor receives the same data and applies it the same way.
use crate::model::{Edge, Format, Node, Project};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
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
    /// Where a node of this kind standing free is written, with `{id}` and `{key}` (its role key) filled in.
    /// A kind with neither this nor `stacked` writes no file.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    file: Option<String>,
    /// Where it is written for each host it stacks on, `{host}` being the host's folder: its role key, else
    /// `entry`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    stacked: Option<String>,
    /// The format every node of this kind is written in. Without it the node's own `format` decides, where
    /// `formats` lets a node pick one, else Markdown.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    format: Option<Format>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    formats: bool,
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

    /// Whether a node of `kind` may pick its own format.
    pub(crate) fn formats(&self, kind: &str) -> bool {
        self.kinds.get(kind).is_some_and(|k| k.formats)
    }

    /// The format `n` is written in.
    pub(crate) fn format(&self, n: &Node) -> Format {
        let kind = self.kinds.get(&n.kind);
        kind.and_then(|k| k.format).or(n.format.filter(|_| kind.is_some_and(|k| k.formats))).unwrap_or_default()
    }

    /// Where `n` is written: standing free, or for `host` when it stacks there. `None` when it writes no file.
    pub(crate) fn file(&self, n: &Node, host: Option<&Node>) -> Option<PathBuf> {
        let kind = self.kinds.get(&n.kind)?;
        let template = match host {
            Some(_) => kind.stacked.as_ref().or(kind.file.as_ref())?,
            None => kind.file.as_ref()?,
        };
        let host = host.map_or(String::new(), |h| folder(if h.kind == "Role" { h.role_key() } else { "entry" }));
        let file = template.replace("{id}", &n.id).replace("{key}", &folder(n.role_key())).replace("{host}", &host);
        Some(PathBuf::from(format!("{file}.{}", self.format(n).extension())))
    }

    /// Whether a node of `kind` is a document an agent reads: one its kind writes a file for.
    pub(crate) fn is_document(&self, kind: &str) -> bool {
        self.kinds.get(kind).is_some_and(|k| k.file.is_some() || k.stacked.is_some())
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

/// A name as a folder or file name: letters, digits, `-` and `_` kept, anything else a `-`; `role` for none.
fn folder(name: &str) -> String {
    let slug: String = name.trim().chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).collect();
    if slug.is_empty() { "role".to_owned() } else { slug }
}
