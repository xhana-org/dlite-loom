use super::{Direction, Edge, Feature, Node, Output, Project};
use serde_json::{Value, json};

/// The entry's rule for input outside the pipeline: whatever does not follow a form the skill
/// documents specify is answered where it was asked.
pub const ENTRY_RULE: &str = "If an input does not follow a form the skill documents specify, answer it directly in this session; do not route or delegate it.";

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
                target.map(|n| {
                    let host_id = if request { &e.from } else { &e.to };
                    let path = p
                        .nodes
                        .iter()
                        .find(|h| &h.id == host_id && h.docked.iter().any(|d| d == &n.id))
                        .map(|h| super::host_skill_path(h, n).display().to_string().replace('\\', "/"))
                        .unwrap_or_else(|| n.path.display().to_string().replace('\\', "/"));
                    json!({"id":n.id,"name":n.name,"path":path,"description":n.description})
                })
            });
            json!({"direction":m.direction,"kind":m.kind,"tag":m.tag,"skill":skill,
            "sending":sending,"receiving":!sending,"action":if sending {"Send"}else{"Receive"},
            "language":if request {languages.0}else{languages.1}})
        })
        .collect()
}
