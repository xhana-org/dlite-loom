use crate::graph::Link;
use loom_contract::is_node_id;
use crate::model::{Doc, Kind, LISTS, Of, Preset, list_kind};
use serde::Serialize;
use std::collections::HashSet;

/// Why a preset breaks the schema, and where: the node or edge as the user names it.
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

/// A key the model dialog could show (`agent/model[/effort]`): an agent, then a model under whatever
/// ID the agent takes.
fn model_key(key: &str) -> bool {
    key.split_once('/').is_some_and(|(agent, model)| ![agent, model].iter().any(|part| part.trim().is_empty()))
}

/// A list holds each thing once: commands by ids, plugins by their folders' names, model keys the dialog could show.
fn list(at: &str, of: Of) -> Result<(), Invalid> {
    let broken = |code, what: &str| Err(invalid(code, format!("{at} · {what}")));
    let mut seen = HashSet::new();
    match of {
        Of::Commands(held) => {
            for (id, Doc { position, stack, .. }) in &held.commands {
                if !is_node_id(id) { return broken("ID", id); }
                if position.is_some() || !stack.is_empty() { return broken("FORMAT", id); }
            }
            Ok(())
        }
        Of::Plugins(held) => held.plugins.iter().find(|name| name.trim().is_empty() || !seen.insert(*name)).map_or(Ok(()), |name| broken("FORMAT", name)),
        Of::Models(prefs) => prefs.iter().find(|pref| !model_key(&pref.key) || !seen.insert(&pref.key)).map_or(Ok(()), |pref| broken("FORMAT", &pref.key)),
        _ => Ok(()),
    }
}

impl Preset {
    /// The preset, once it holds to the schema; a bare code when not.
    pub fn open(self) -> Result<Self, &'static str> {
        self.check().map(|()| self)
    }

    pub fn validate(&self) -> Result<(), Invalid> {
        let rules = crate::graph_rules();
        let mut ids = self.roles.keys().map(|id| (Kind::Role, id)).chain(self.skills.keys().map(|id| (Kind::Skill, id))).chain(self.docs.keys().map(|id| (Kind::Docs, id)));
        if let Some((kind, id)) = ids.find(|(_, id)| !is_node_id(id)) {
            return Err(invalid("ID", kind.path(id)));
        }
        let lists = self.commands.keys().map(|p| (Kind::Command, p)).chain(self.plugins.keys().map(|p| (Kind::Plugin, p))).chain(self.models.keys().map(|p| (Kind::Model, p)));
        if let Some((_, path)) = lists.into_iter().find(|(kind, path)| list_kind(path) != Some(*kind) || crate::system_preset::is_system(path)) {
            return Err(invalid("ID", path));
        }
        // A list is one role's.
        let mut held_lists = HashSet::new();
        for node in self.nodes() {
            let at = || node.path.clone();
            // The text is the truth; an English translation of nothing has nothing to translate.
            if let Some((field, _)) = node.words().find(|(_, w)| w.en.is_some() && w.text.trim().is_empty()) {
                return Err(invalid("FORMAT", format!("{} · {field}", at())));
            }
            if matches!(node.of, Of::Doc(d) if d.inline) && node.kind != Kind::CommandDoc {
                return Err(invalid("FORMAT", at()));
            }
            // Where a document is, a docs node alone says.
            if matches!(node.of, Of::Doc(d) if d.path.as_ref().is_some_and(|path| node.kind != Kind::Docs || path.trim().is_empty())) {
                return Err(invalid("FORMAT", format!("{} · path", at())));
            }
            list(&at(), node.of)?;
            let mut stacked = HashSet::new();
            let mut kinds = HashSet::new();
            for item in node.stack() {
                let child = self.node(item).filter(|child| rules.has_stack(node.kind) && rules.holds(node.kind, child.kind));
                let mut lone = |child: &crate::model::Node| !LISTS.iter().any(|(_, kind)| *kind == child.kind) || kinds.insert(child.kind) && held_lists.insert(child.path.clone());
                if !child.is_some_and(|child| lone(&child)) || !stacked.insert(item) {
                    return Err(invalid("REFERENCE", format!("{} · {item}", at())));
                }
            }
            if let Of::Role(r) = node.of {
                if r.settings.peer_round_trips.is_some_and(|turns| !round_trips(turns)) {
                    return Err(invalid("FORMAT", at()));
                }
                if let Some(target) = &r.settings.execution
                    && (target.runtime.len() != 32 || !target.runtime.bytes().all(|b| b.is_ascii_hexdigit())
                        || target.workspace.trim().is_empty()) {
                    return Err(invalid("FORMAT", at()));
                }
            }
        }
        let mut pairs = HashSet::new();
        for edge in &self.edges {
            let at = || format!("{} → {}", edge.from, edge.to);
            let link = rules.link_of(self, edge);
            if link.is_none()
                || edge.target_port.is_some_and(|port| port >= rules.ports())
                || edge.source_port.is_some_and(|port| port >= rules.ports())
                || edge.from == edge.to
                || (link == Some(Link::Talk) && pairs.contains(&(&edge.to, &edge.from)))
                || !pairs.insert((&edge.from, &edge.to))
            {
                return Err(invalid("REFERENCE", at()));
            }
            if edge.round_trips.is_some_and(|turns| link != Some(Link::Talk) || !round_trips(turns)) {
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
