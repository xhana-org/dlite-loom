use super::{Direction, Edge, Feature, Node, Output, Project};
use serde_json::{Value, json};
use std::collections::HashSet;

pub const ENTRY: &str = "name: {{yaml.name}}
roles:{{yaml.roles}}
documents:{{yaml.documents}}
communication:{{yaml.communication}}
instructions:{{yaml.instructions}}
";

/// The entry's rule for a session no role was assigned to: a request that does not name a role
/// the way a new chat does (`role: <key>` as its first line) is answered where it was asked.
pub const ENTRY_RULE: &str = "A request whose first line is not `role: <key>` naming one of the roles is answered in this session; do not route or delegate it.";

/// Adds the entry rule to an entry's instructions, ahead of everything else.
pub(super) fn entry_rule(node: &Node, stack: &mut Vec<Value>) {
    if node.kind == "Entry" {
        stack.push(json!({"kind":"EntryRule","value":ENTRY_RULE,"text":ENTRY_RULE}));
    }
}

pub fn role_key(n: &Node) -> &str {
    if n.key.trim().is_empty() {
        &n.name
    } else {
        &n.key
    }
}

pub fn languages<'a>(from: &'a Node, to: &'a Node, e: &'a Edge) -> (&'a str, &'a str) {
    let request = from.stack.iter().find_map(|item| match &item.feature {
        Feature::DelegateLang(lang) => Some(lang.as_str()),
        _ => None,
    });
    let response = to.stack.iter().find_map(|item| match &item.feature {
        Feature::ReportLang(lang) => Some(lang.as_str()),
        _ => None,
    });
    (request.unwrap_or(&e.request), response.unwrap_or(&e.response))
}

pub fn messages(p: &Project, e: &Edge, outgoing: bool, languages: (&str, &str), out: &mut Output) -> Vec<Value> {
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
            "language":if request {languages.0}else{languages.1}})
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
            let text = format!(
                "\n  {}:\n    name: {}\n    description: {}\n    path: {}",
                r["key"], r["name"], r["description"], r["path"]
            );
            out.yaml_row("yaml.roles", r, &text);
            roles.push_str(&text);
        } else {
            let text = format!(
                "\n  - name: {}\n    description: {}\n    path: {}",
                r["name"], r["description"], r["path"]
            );
            out.yaml_row("yaml.documents", r, &text);
            documents.push_str(&text);
        }
    }
    let mut communication = String::new();
    for link in vars["links"].as_array().into_iter().flatten() {
        let text = format!(
            "\n  - name: {}\n    path: {}\n    description: {}\n    send: {}\n    receive: {}\n    messages: {}",
            link["name"], link["path"], link["description"], link["send"], link["receive"], link["messages"]
        );
        out.yaml_row("yaml.communication", link, &text);
        communication.push_str(&text);
    }
    let mut instructions = String::new();
    for item in vars["stack"].as_array().into_iter().flatten() {
        let text = format!("\n  - {}", item["text"]);
        out.yaml_row("yaml.instructions", item, &text);
        instructions.push_str(&text);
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
