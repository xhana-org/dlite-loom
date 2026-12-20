//! Writes a node's document as Markdown: each slot entry, then the blocks in order.
use crate::model::{AutoSlot, Block, Node};
use crate::output::SlotItem;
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
    match entry {
        Entry::Role { id, description } => match description.trim() {
            "" => format!("- {id}"),
            description => format!("- {id}: {description}"),
        },
        Entry::Document { id, description } => match description.trim() {
            "" => format!("- `{READ} {id}`"),
            description => format!("- `{READ} {id}`: {description}"),
        },
        Entry::Peer { id, description, lang, format } => {
            let mut text = format!("- {id}");
            if !description.is_empty() {
                text.push_str(&format!(" · {description}"));
            }
            if !lang.is_empty() {
                text.push_str(&format!("\n  - lang: {lang}"));
            }
            text.push_str(&format!("\n  - format: {format}"));
            text
        }
        // The peer heads its models like inherited data.
        Entry::Models { id, picks } => {
            let mut text = format!("- {id}");
            for pick in picks {
                match &pick.when {
                    Some(when) => text.push_str(&format!("\n  - `{}`: {when}", pick.key)),
                    None => text.push_str(&format!("\n  - `{}`", pick.key)),
                }
            }
            text
        }
        Entry::Instruction(text) => format!("- {text}"),
    }
}

/// The node's document: its id as its title, then each block; an auto block whose slot is empty is left out.
pub(crate) fn document(node: &Node, blocks: &[Block], slots: &SlotItems) -> String {
    let mut sections = vec![format!("# {}", node.id)];
    for block in blocks {
        let (heading, body) = match block {
            Block::Text(t) => (t.title.baked().trim(), t.body.baked().trim().to_owned()),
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
