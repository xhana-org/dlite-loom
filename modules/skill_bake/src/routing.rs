use super::{Direction, Edge, Node, Output, Project};
use serde_json::{Value, json};
use std::collections::HashSet;

pub const ENTRY: &str = "name: {{yaml.name}}
roles:{{yaml.roles}}
documents:{{yaml.documents}}
communication:{{yaml.communication}}
instructions:{{yaml.instructions}}
";

pub fn role_key(n: &Node) -> &str {
    if n.key.trim().is_empty() {
        &n.name
    } else {
        &n.key
    }
}

pub fn messages(p: &Project, e: &Edge, outgoing: bool, out: &mut Output) -> Vec<Value> {
    e.messages
        .iter()
        .enumerate()
        .map(|(index, m)| {
            let request = m.direction == Direction::Request;
            let sending = request == outgoing;
            let skill = m.skill.as_ref().and_then(|id| {
                let target = p.nodes.iter().find(|n| n.id == *id && matches!(n.kind.as_str(), "Shared" | "Skill" | "SharedSkill"));
                if target.is_none() {
                    out.issue("SKILL", id, index + 1, 1)
                }
                target.map(
                    |n| json!({"id":n.id,"name":n.name,"path":n.path,"description":n.description}),
                )
            });
            json!({"direction":m.direction,"kind":m.kind,"tag":m.tag,"skill":skill,
            "sending":sending,"receiving":!sending,"action":if sending {"Send"}else{"Receive"},
            "language":if request {&e.request}else{&e.response}})
        })
        .collect()
}

// JSON quoted strings and flow collections keep user data out of YAML syntax.
pub fn entry_vars(vars: &mut Value, out: &mut Output) {
    let mut roles = String::new();
    let mut keys = HashSet::new();
    let mut documents = String::new();
    for (i, r) in vars["references"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
    {
        if r["kind"] == "Role" {
            let key = r["key"].as_str().unwrap_or_default();
            if key.trim().is_empty() || !keys.insert(key) {
                out.issue("ROLE_KEY", key, i + 1, 1);
                continue;
            }
            roles.push_str(&format!(
                "\n  {}:\n    name: {}\n    description: {}\n    path: {}",
                r["key"], r["name"], r["description"], r["path"]
            ));
        } else {
            documents.push_str(&format!(
                "\n  - name: {}\n    description: {}\n    path: {}",
                r["name"], r["description"], r["path"]
            ));
        }
    }
    let mut communication = String::new();
    for link in vars["links"].as_array().into_iter().flatten() {
        communication.push_str(&format!(
            "\n  - name: {}\n    path: {}\n    send: {}\n    receive: {}\n    messages: {}",
            link["name"], link["path"], link["send"], link["receive"], link["messages"]
        ));
    }
    let mut instructions = String::new();
    for item in vars["stack"].as_array().into_iter().flatten() {
        instructions.push_str(&format!("\n  - {}", item["text"]));
    }
    let list = |body: String| {
        if body.is_empty() {
            " []".to_owned()
        } else {
            body
        }
    };
    vars["yaml"] = json!({"name":vars["name"].to_string(),
        "roles":if roles.is_empty(){" {}".to_owned()}else{roles},
        "documents":list(documents),"communication":list(communication),"instructions":list(instructions)});
}
