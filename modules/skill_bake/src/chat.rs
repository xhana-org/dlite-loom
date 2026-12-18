//! The roles a new chat can take a seat as: each role an edge joins to the entry node, addressed by the
//! key the bake publishes it under, with the models its model node offers.
use crate::model::Project;
use serde::Serialize;

#[derive(Debug, PartialEq, Serialize)]
pub struct ChatRole {
    /// What the published wiring calls the role.
    pub key: String,
    /// The name the user gave it, else its key.
    pub name: String,
    pub models: Vec<RoleModel>,
}

/// One model a role's model node offers: the agent's key, its model, and an effort (empty: the agent's own).
#[derive(Debug, PartialEq, Serialize)]
pub struct RoleModel {
    pub provider: String,
    pub model: String,
    pub effort: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub when: Option<String>,
}

/// The roles joined to an entry node, in the project's order; a key taken by an earlier role is skipped.
pub fn chat_roles(p: &Project) -> Vec<ChatRole> {
    let entry = |id: &str| p.node(id).is_some_and(|n| n.kind == "Entry");
    let linked = |id: &str| p.edges.iter().any(|e| (e.from == id && entry(&e.to)) || (e.to == id && entry(&e.from)));
    let mut roles: Vec<ChatRole> = Vec::new();
    for role in p.nodes.iter().filter(|n| n.kind == "Role" && linked(&n.id)) {
        let key = role.role_key();
        if key.is_empty() || roles.iter().any(|r| r.key == key) {
            continue;
        }
        let models = p
            .docked_models(role)
            .flat_map(|m| &m.choices)
            .filter_map(|c| c.offered())
            .collect();
        let name = role.name.text.trim();
        roles.push(ChatRole { key: key.to_owned(), name: if name.is_empty() { key } else { name }.to_owned(), models });
    }
    roles
}
