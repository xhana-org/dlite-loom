//! The instructions a node's document carries: the entry's rule, then the node's own settings and the
//! scripts attached to it, each as one sentence.
use crate::model::{Feature, Item, Node, Project};
use crate::output::Output;
use crate::phrases::{fill, phrases};
use std::collections::HashSet;

pub(crate) struct Instruction {
    /// The kind the editor labels it by: `EntryRule`, `Thinking`, `Rule`, `Script` or `Reference`.
    pub(crate) kind: &'static str,
    pub(crate) text: String,
    /// The node the instruction came from, when it came from an attached script.
    pub(crate) target: Option<String>,
}

pub(crate) fn instructions(p: &Project, node: &Node, out: &mut Output) -> Vec<Instruction> {
    let mut list = Vec::new();
    // Whatever does not follow a form the skill documents specify is answered where it was asked.
    if node.kind == "Entry" {
        list.push(Instruction { kind: "EntryRule", text: phrases().entry_rule.clone(), target: None });
    }
    for (i, (item, origin)) in own_items(p, node).enumerate() {
        match &item.feature {
            Feature::Thinking(lang) => {
                list.push(Instruction { kind: "Thinking", text: fill(&phrases().thinking, &[("lang", lang)]), target: None });
            }
            // Written into communication, per peer.
            Feature::MessageLang(_) | Feature::MessageFormat(_) => {}
            Feature::Rule(text) => list.push(Instruction { kind: "Rule", text: text.clone(), target: None }),
            Feature::Script(key) => {
                if let Some(script) = script(p, key, item.action.as_deref(), i + 1, out) {
                    list.push(Instruction { target: origin.map(str::to_owned), ..script });
                }
            }
        }
    }
    list.retain(|i| !i.text.trim().is_empty());
    list
}

/// The node's own items, then the scripts attached to it or to its docked models (each script action once).
fn own_items<'a>(p: &'a Project, node: &'a Node) -> impl Iterator<Item = (&'a Item, Option<&'a str>)> + 'a {
    let mut seen = HashSet::new();
    let sources = std::iter::once(node)
        .chain(p.docked_models(node))
        .flat_map(move |host| std::iter::once(host).chain(p.children(host, "Script")));
    sources
        .flat_map(|source| source.stack.iter().map(move |item| (source, item)))
        .filter_map(move |(source, item)| {
            if let Feature::Script(key) = &item.feature {
                if matches!(node.kind.as_str(), "Model" | "Script") {
                    return None;
                }
                let first = seen.insert((key.as_str(), item.action.as_deref()));
                if !first && source.id != node.id {
                    return None;
                }
            } else if source.id != node.id {
                return None;
            }
            let origin = (source.kind == "Script").then_some(source.id.as_str());
            Some((item, origin))
        })
}

/// How to run a script or one of its actions, or read a reference script.
fn script(p: &Project, key: &str, action: Option<&str>, line: usize, out: &mut Output) -> Option<Instruction> {
    let Some(entry) = p.scripts.iter().find(|s| s.id == key) else {
        out.issue("SCRIPT", key, line, 1);
        return None;
    };
    if entry.path.as_os_str().to_string_lossy().trim().is_empty() {
        out.issue("SCRIPT_PATH", key, line, 1);
        return None;
    }
    let kind = if entry.reference { "Reference" } else { "Script" };
    let words = phrases();
    let text = if let Some(action_id) = action {
        let Some(action) = entry.actions.iter().find(|a| a.id == action_id) else {
            out.issue("SCRIPT_ACTION", action_id, line, 1);
            return None;
        };
        let path = entry.path.to_string_lossy();
        let quoted = if path.contains(char::is_whitespace) { format!("\"{path}\"") } else { path.into_owned() };
        let call = [quoted.as_str(), action.command.trim(), action.flags.trim(), action.args.trim()]
            .into_iter()
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        fill(&words.script_action, &[("name", &action.name), ("call", &call), ("notes", &action.notes)]).trim_end().to_owned()
    } else {
        let phrase = if entry.reference { &words.reference } else { &words.script };
        fill(phrase, &[("path", &entry.path.display().to_string())])
    };
    Some(Instruction { kind, text, target: None })
}
