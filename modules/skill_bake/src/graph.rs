//! Graph rules. The content is `graph-rules.json`; the editor receives the same data and applies it the same way.
use crate::model::{COMMANDS, Edge, Kind, Loom, MODELS, Of};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::OnceLock;

#[derive(Deserialize, Serialize)]
pub struct GraphRules {
    /// Connection points on each side of a card, counted around it.
    ports: u8,
    /// Every node kind a loom may hold.
    kinds: BTreeMap<Kind, KindRule>,
    edges: Edges,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct KindRule {
    /// The section its nodes are written in, and the first part of their path.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    section: Option<String>,
    /// A node of this kind holds a stack.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    stack: bool,
    /// Kinds it reads as its own: stacked on it, or joined to it by an edge.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    holds: Vec<Kind>,
    /// A node of this kind belongs to the role it stacks on, so no edge touches it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    stack_only: bool,
}

#[derive(Deserialize, Serialize)]
struct Edges {
    /// Kind pairs whose edge enters the target: the source lists it as a role to take.
    enter: Vec<[Kind; 2]>,
    /// Kind pairs that communicate, joined by at most one edge whichever way it points.
    talk: Vec<[Kind; 2]>,
}

/// What an edge means, by the kinds of its ends.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Link {
    Enter,
    Talk,
    /// The target is read as if stacked on the source.
    Attach,
}

pub fn graph_rules() -> &'static GraphRules {
    static RULES: OnceLock<GraphRules> = OnceLock::new();
    RULES.get_or_init(|| serde_json::from_str(include_str!("../graph-rules.json")).expect("graph-rules.json"))
}

impl GraphRules {
    pub(crate) fn ports(&self) -> u8 {
        self.ports
    }

    /// The section `kind` is written in; `""` for the kinds that live inside a role.
    pub(crate) fn section(&self, kind: Kind) -> &str {
        self.kinds.get(&kind).and_then(|k| k.section.as_deref()).unwrap_or_default()
    }

    pub(crate) fn kind_of(&self, section: &str) -> Option<Kind> {
        self.kinds.iter().find(|(_, k)| k.section.as_deref() == Some(section)).map(|(kind, _)| *kind)
    }

    pub(crate) fn has_stack(&self, kind: Kind) -> bool {
        self.kinds.get(&kind).is_some_and(|k| k.stack)
    }

    pub(crate) fn holds(&self, host: Kind, child: Kind) -> bool {
        self.kinds.get(&host).is_some_and(|k| k.holds.contains(&child))
    }

    fn stack_only(&self, kind: Kind) -> bool {
        self.kinds.get(&kind).is_some_and(|k| k.stack_only)
    }

    /// What an edge `from → to` between these kinds means; `None` when no such edge may be drawn.
    pub(crate) fn link(&self, from: Kind, to: Kind) -> Option<Link> {
        if self.edges.enter.contains(&[from, to]) {
            Some(Link::Enter)
        } else if self.edges.talk.iter().any(|&[a, b]| (a, b) == (from, to) || (a, b) == (to, from)) {
            Some(Link::Talk)
        } else if self.holds(from, to) && !self.stack_only(to) && !self.stack_only(from) {
            Some(Link::Attach)
        } else {
            None
        }
    }

    /// What edge `e` of `p` means.
    pub(crate) fn link_of(&self, p: &Loom, e: &Edge) -> Option<Link> {
        self.link(p.node(&e.from)?.kind, p.node(&e.to)?.kind)
    }

    /// Whether a node of `kind` may stack on `host`. `moving` is the node itself when it is already placed.
    pub fn can_dock(&self, p: &Loom, kind: Kind, host: &str, moving: Option<&str>) -> bool {
        let Some(h) = p.node(host) else { return false };
        if !self.has_stack(h.kind) || !self.holds(h.kind, kind) {
            return false;
        }
        // A role holds one command list and one set of model preferences, its own.
        let own = |word: &str, held: bool| !held || moving == Some(format!("{host}.{word}").as_str());
        match (kind, h.of) {
            (Kind::Command, Of::Role(r)) => own(COMMANDS, r.commands.is_some()),
            (Kind::Model, Of::Role(r)) => own(MODELS, r.model_preferences.is_some()),
            _ => true,
        }
    }

    /// Whether an edge `from → to` may exist next to the other edges, leaving out the edge `except` names
    /// by its ends (the one being moved).
    pub fn can_connect(&self, p: &Loom, from: &str, to: &str, except: Option<(&str, &str)>) -> bool {
        let (Some(a), Some(b)) = (p.node(from), p.node(to)) else { return false };
        let Some(link) = self.link(a.kind, b.kind) else { return false };
        from != to
            && !p.edges.iter().any(|e| {
                Some((e.from.as_str(), e.to.as_str())) != except
                    && ((e.from == from && e.to == to) || (link == Link::Talk && e.from == to && e.to == from))
            })
    }
}
