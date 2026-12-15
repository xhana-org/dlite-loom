use super::seed::{fill, phrases};
use super::{Direction, Edge, Node, Output, Project};
use serde_json::{Value, json};

/// Adds the entry rule to an entry's instructions, ahead of everything else: whatever does not follow
/// a form the skill documents specify is answered where it was asked.
pub(super) fn entry_rule(node: &Node, stack: &mut Vec<Value>) {
    if node.kind == "Entry" {
        let rule = &phrases().entry_rule;
        stack.push(json!({"kind":"EntryRule","value":rule,"text":rule}));
    }
}

pub fn role_key(n: &Node) -> &str {
    if n.key.trim().is_empty() {
        &n.name
    } else {
        &n.key
    }
}

/// The language this node writes its messages in, as instructions. Each connection holds two: `request`
/// for what its `from` side sends, `response` for what its `to` side sends. One line when every
/// connection agrees, otherwise one line per peer.
pub(super) fn message_languages(p: &Project, node: &Node, stack: &mut Vec<Value>) {
    let peer = |id: &str| p.nodes.iter().find(|n| n.id == id).map_or("", |n| n.name.as_str());
    let writes: Vec<(&str, &str)> = p
        .edges
        .iter()
        .filter(|e| e.communicate)
        .filter_map(|e| {
            if e.from == node.id {
                Some((peer(&e.to), e.request.trim()))
            } else if e.to == node.id {
                Some((peer(&e.from), e.response.trim()))
            } else {
                None
            }
        })
        .filter(|(_, lang)| !lang.is_empty())
        .collect();
    let Some((_, first)) = writes.first() else { return };
    let words = phrases();
    if writes.iter().all(|(_, lang)| lang == first) {
        stack.push(json!({"kind":"MessageLang","value":first,"text":fill(&words.message_lang, &[("lang", first)])}));
    } else {
        for (name, lang) in writes {
            let text = fill(&words.message_lang_to, &[("peer", name), ("lang", lang)]);
            stack.push(json!({"kind":"MessageLang","value":lang,"text":text}));
        }
    }
}

/// The messages this side of a connection sends, each with the skill document that defines its form.
/// Every message's skill is still checked, whichever side sends it.
pub fn sent_messages(p: &Project, e: &Edge, outgoing: bool, out: &mut Output) -> Vec<Value> {
    e.messages
        .iter()
        .enumerate()
        .filter_map(|(index, m)| {
            let request = m.direction == Direction::Request;
            let skill = m.skill.as_ref().and_then(|id| {
                let target = p.nodes.iter().find(|n| n.id == *id && matches!(n.kind.as_str(), "Shared" | "Skill" | "SharedSkill"));
                if target.is_none() {
                    out.issue("SKILL", id, index + 1, 1)
                }
                target.map(|n| {
                    let host_id = if request { &e.from } else { &e.to };
                    p.nodes
                        .iter()
                        .find(|h| &h.id == host_id && h.docked.iter().any(|d| d == &n.id))
                        .map(|h| super::host_skill_path(h, n).display().to_string().replace('\\', "/"))
                        .unwrap_or_else(|| n.path.display().to_string().replace('\\', "/"))
                })
            });
            (request == outgoing).then(|| json!({"kind":m.kind,"tag":m.tag,"skill":skill}))
        })
        .collect()
}
