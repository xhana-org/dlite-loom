//! Writes a node's document as Markdown: each slot entry, then the blocks in order.
use crate::model::{AutoSlot, Block, Node, PathBlock};
use crate::output::SlotItem;
use crate::phrases::{fill, phrases};
use crate::seed::{slot_description, slot_title};
use crate::slots::{Entry, Listed, Slots};
use loom_contract::head::READ;
use std::collections::BTreeMap;

pub(crate) type SlotItems = BTreeMap<String, Vec<SlotItem>>;

pub(crate) fn slot_items(slots: Slots) -> SlotItems {
    let Slots { roles, references, commands, scripts, communication, models, instructions } = slots;
    [
        (AutoSlot::Roles, roles),
        (AutoSlot::References, references),
        (AutoSlot::Commands, commands),
        (AutoSlot::Scripts, scripts),
        (AutoSlot::Communication, communication),
        (AutoSlot::Models, models),
        (AutoSlot::Instructions, instructions),
    ]
    .into_iter()
    .map(|(slot, list)| {
        let items = list
            .into_iter()
            .map(|Listed { entry, target, kind }| SlotItem { text: entry_text(&entry), target, kind })
            .collect();
        (slot.as_str().to_owned(), items)
    })
    .collect()
}

fn entry_text(entry: &Entry) -> String {
    let line = |head: String, tail: &str| match tail.trim() {
        "" => format!("- {head}"),
        tail => format!("- {head}: {tail}"),
    };
    match entry {
        Entry::Role { path, description } => line(path.clone(), description),
        Entry::Document { path, description } => line(format!("`{READ} {path}`"), description),
        Entry::Model { key, when } => line(format!("`{key}`"), when),
        Entry::Peer { path, description, lang, format } => {
            let mut text = format!("- {path}");
            if !description.is_empty() {
                text.push_str(&format!(" · {description}"));
            }
            if !lang.is_empty() {
                text.push_str(&format!("\n  - lang: {lang}"));
            }
            text.push_str(&format!("\n  - format: {format}"));
            text
        }
        Entry::Instruction(text) => format!("- {text}"),
    }
}

/// A script's file, as the line telling agents to run or read it.
fn script(path: &PathBlock) -> String {
    let words = phrases();
    let phrase = if path.reference { &words.reference } else { &words.script };
    fill(phrase, &[("path", &path.path.display().to_string())])
}

/// The node's document: its path as its title, then each block; an auto block whose slot is empty is left out.
pub(crate) fn document(node: &Node, blocks: &[Block], slots: &SlotItems) -> String {
    let file = blocks.iter().find_map(|b| if let Block::Path(p) = b { Some(p) } else { None });
    let mut sections = vec![format!("# {}", node.path)];
    for block in blocks {
        let (heading, body) = match block {
            Block::Text(t) => (t.title.baked().trim(), t.body.baked().trim().to_owned()),
            Block::Path(p) => ("", script(p)),
            Block::Action(a) => {
                let path = file.map(|f| f.path.to_string_lossy()).unwrap_or_default();
                let quoted = if path.contains(char::is_whitespace) { format!("\"{path}\"") } else { path.into_owned() };
                let call = [quoted.as_str(), a.command.trim(), a.flags.trim(), a.args.trim()].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
                ("", format!("- {}", fill(&phrases().script_action, &[("name", &a.action), ("call", &call), ("notes", &a.notes)]).trim_end()))
            }
            Block::Auto(a) => {
                let Some(items) = slots.get(a.slot.as_str()).filter(|v| !v.is_empty()) else { continue };
                let items = items.iter().map(|i| i.text.as_str()).collect::<Vec<_>>().join("\n");
                let lead = slot_description(a.slot, a.description.baked());
                (slot_title(a.slot, a.title.baked()), if lead.is_empty() { items } else { format!("{lead}\n\n{items}") })
            }
        };
        match (heading.is_empty(), body.is_empty()) {
            (true, true) => {}
            (false, true) => sections.push(format!("## {heading}")),
            (true, false) => sections.push(body),
            (false, false) => sections.push(format!("## {heading}\n\n{body}")),
        }
    }
    sections.join("\n\n") + "\n"
}
