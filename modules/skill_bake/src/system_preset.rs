//! The system preset: the roles built into the app, in the form a user's preset has, compiled in from
//! `embedded/system_preset/` and never a user's to edit. Nothing a user's preset holds, their own or one they were
//! given, reaches its documents. Its `.loom` may join a role of its own to one of the shipped preset's by name: that is
//! how a user's preset with such a role is joined until the user says otherwise, and the two then talk. A role
//! its entry does not enter stands alone: only the app opens it, and no preset is joined to it.
use crate::model::{Doc, Edge, Preset, Role};
use crate::Shipped;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::json;

/// Its files.
pub const SYSTEM_PRESET: Shipped = shipped!["embedded/system_preset":
    "pipeline.loom",
    "entry.toml",
    "commands.toml",
    "roles/system_builder.toml",
    "roles/system_builder.commands.toml",
    "roles/system_security-review.toml",
    "skills/system_plugin-authoring.toml",
    "skills/system_skill-authoring.toml",
];

/// Whether `path` names one of its nodes. No id of a user's preset holds a `_`, so none can pass for one.
pub(crate) fn is_system(path: &str) -> bool {
    path.split_once('.').is_some_and(|(_, id)| id.starts_with("system_"))
}

/// The edges between roles of a preset and system roles: the ones the system preset comes with, until the
/// user's save. The app keeps them beside the preset, whose file never names a system node.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(transparent)]
pub struct Joined(Vec<Edge>);

impl PartialEq for Joined {
    fn eq(&self, other: &Self) -> bool {
        json!(self) == json!(other)
    }
}

impl Preset {
    /// The preset as its file holds it, and its roles' edges to system roles, which the editor draws as any.
    pub fn split(mut self) -> (Preset, Joined) {
        let system_role = |end: &str| is_system(end) && end.starts_with("roles.");
        let user_role = |end: &str| end.strip_prefix("roles.").is_some_and(|id| self.roles.contains_key(id));
        let (joined, own) = std::mem::take(&mut self.edges).into_iter()
            .partition(|e| system_role(&e.from) && user_role(&e.to) || user_role(&e.from) && system_role(&e.to));
        self.edges = own;
        (self, Joined(joined))
    }

    /// The preset as the editor draws it, with those of `joined` whose own role it has.
    pub(crate) fn join(mut self, joined: Joined) -> Preset {
        let ends = joined.0.into_iter().filter(|e| self.node(if is_system(&e.from) { &e.to } else { &e.from }).is_some());
        let ends: Vec<Edge> = ends.collect();
        self.edges.extend(ends);
        self
    }

    /// Takes from the system preset the edges to roles that are not its own: how a user's preset is joined at first.
    pub(crate) fn take_joined(&mut self) -> Joined {
        let (own, joined) = std::mem::take(&mut self.edges).into_iter()
            .partition(|e| self.node(&e.from).is_some() && self.node(&e.to).is_some());
        self.edges = own;
        Joined(joined)
    }

    /// Of the system preset: every command the app comes with and all it takes to use each, told here alone.
    pub(crate) fn told_commands(&self) -> &IndexMap<String, Doc> {
        static NONE: std::sync::LazyLock<IndexMap<String, Doc>> = std::sync::LazyLock::new(IndexMap::new);
        self.commands.get("commands").map_or(&NONE, |list| &list.commands)
    }

    /// Gives each command its lists name the words the app tells it in, where the list has none of its own.
    pub(crate) fn fill_commands(&mut self, told: &IndexMap<String, Doc>) {
        for (doc, told) in self.listed_commands(told) {
            if doc.description.is_empty() { doc.description = told.description.clone(); }
            if doc.blocks.is_empty() { doc.blocks = told.blocks.clone(); }
        }
    }

    /// Takes off each command the words that are the app's: a list's file holds only what it says otherwise.
    pub(crate) fn drop_told(&mut self, told: &IndexMap<String, Doc>) {
        for (doc, told) in self.listed_commands(told) {
            if json!(doc.description) == json!(told.description) { doc.description = Default::default(); }
            if json!(doc.blocks) == json!(told.blocks) { doc.blocks.clear(); }
        }
    }

    fn listed_commands<'a>(&'a mut self, told: &'a IndexMap<String, Doc>) -> impl Iterator<Item = (&'a mut Doc, &'a Doc)> {
        self.commands.values_mut().flat_map(|list| list.commands.iter_mut()).filter_map(|(id, doc)| Some((doc, told.get(id)?)))
    }

    /// The system preset as the editor draws it: the roles a user may open, with all that is stacked on them.
    pub(crate) fn drawn(&self) -> Preset {
        let mut kept = crate::wiring::seats(self);
        let mut at = 0;
        while let Some(path) = kept.get(at) {
            kept.extend(self.node(path).map(|node| node.stack().to_vec()).unwrap_or_default());
            at += 1;
        }
        let held = |path: &str| kept.iter().any(|own| own == path);
        let mut drawn = self.clone();
        drawn.roles.retain(|id, _| held(&format!("roles.{id}")));
        drawn.skills.retain(|id, _| held(&format!("skills.{id}")));
        drawn.docs.retain(|id, _| held(&format!("docs.{id}")));
        drawn.commands.retain(|path, _| held(path));
        drawn.plugins.retain(|path, _| held(path));
        drawn.models.retain(|path, _| held(path));
        drawn
    }

    /// Joins the copy that bakes: each system role an edge names gets a place in it, with what it is and
    /// nothing it reads. An edge with an end that is gone, in the preset or in this app, or that is not a user's to open, is left out.
    pub(crate) fn fill_system(&mut self, system: &Preset, joined: Joined) {
        let taken = crate::wiring::seats(system);
        for edge in joined.0 {
            let (own, theirs) = if is_system(&edge.from) { (&edge.to, &edge.from) } else { (&edge.from, &edge.to) };
            let role = theirs.strip_prefix("roles.").filter(|_| taken.contains(theirs)).and_then(|id| Some((id, system.roles.get(id)?)));
            let (Some((id, role)), Some(_)) = (role, self.node(own)) else { continue };
            self.roles.entry(id.to_owned()).or_insert_with(|| Role { description: role.description.clone(), ..Role::default() });
            self.edges.push(edge);
        }
    }
}
