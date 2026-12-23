//! The system loom: a role that builds plugins and looms for the user, and the skills it reads. It is
//! compiled into the app and baked apart from the user's loom, by its own entry. Nothing a user's loom
//! holds, their own or one they were given, reaches what its seats read. A user's role may be joined to
//! one of its roles: the two then talk, and the user's role reads who that is.
use crate::model::{Edge, Loom, Role};
use serde::{Deserialize, Serialize};

/// The loom, as a `.loom` file's text.
pub const SYSTEM: &str = include_str!("../system.loom");

/// Whether `path` names one of its nodes. No id of a user's loom holds a `_`, so none can pass for one.
pub(crate) fn is_system(path: &str) -> bool {
    path.split_once('.').is_some_and(|(_, id)| id.starts_with("system_"))
}

/// The edges between roles of a loom and system roles: the ones the system loom comes with, until the
/// user's save. The app keeps them beside the loom, whose file never names a system node.
#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(transparent)]
pub struct Joined(Vec<Edge>);

impl Loom {
    /// The loom as its file holds it, and its roles' edges to system roles, which the editor draws as any.
    pub fn split(mut self) -> (Loom, Joined) {
        let system_role = |end: &str| is_system(end) && end.starts_with("roles.");
        let user_role = |end: &str| end.strip_prefix("roles.").is_some_and(|id| self.roles.contains_key(id));
        let (joined, own) = std::mem::take(&mut self.edges).into_iter()
            .partition(|e| system_role(&e.from) && user_role(&e.to) || user_role(&e.from) && system_role(&e.to));
        self.edges = own;
        (self, Joined(joined))
    }

    /// The loom as the editor draws it, with those of `joined` whose own role it has.
    pub(crate) fn join(mut self, joined: Joined) -> Loom {
        let ends = joined.0.into_iter().filter(|e| self.node(if is_system(&e.from) { &e.to } else { &e.from }).is_some());
        let ends: Vec<Edge> = ends.collect();
        self.edges.extend(ends);
        self
    }

    /// Takes from the system loom the edges to roles that are not its own: how a user's loom is joined at first.
    pub(crate) fn take_joined(&mut self) -> Joined {
        let (own, joined) = std::mem::take(&mut self.edges).into_iter()
            .partition(|e| self.node(&e.from).is_some() && self.node(&e.to).is_some());
        self.edges = own;
        Joined(joined)
    }

    /// Joins the copy that bakes: each system role an edge names gets a place in it, with what it is and
    /// nothing it reads. An edge with an end that is gone, in the loom or in this app, is left out.
    pub(crate) fn fill_system(&mut self, system: &Loom, joined: Joined) {
        for edge in joined.0 {
            let (own, theirs) = if is_system(&edge.from) { (&edge.to, &edge.from) } else { (&edge.from, &edge.to) };
            let role = theirs.strip_prefix("roles.").and_then(|id| Some((id, system.roles.get(id)?)));
            let (Some((id, role)), Some(_)) = (role, self.node(own)) else { continue };
            self.roles.entry(id.to_owned()).or_insert_with(|| Role { description: role.description.clone(), ..Role::default() });
            self.edges.push(edge);
        }
    }
}
