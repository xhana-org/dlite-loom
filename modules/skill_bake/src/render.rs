//! Writes a node's document as Markdown: each slot entry, then the blocks in order.
use crate::model::{AutoSlot, Block, Node};
use crate::output::SlotItem;
use crate::seed::{heading_text, slot_description};
use crate::slots::{Entry, Listed, PeerName, Slots};
use loom_contract::head::READ;
use std::collections::BTreeMap;

pub(crate) type SlotItems = BTreeMap<String, Vec<SlotItem>>;

pub(crate) fn slot_items(slots: Slots) -> SlotItems {
    let Slots { roles, references, communication, models, instructions } = slots;
    [
        (AutoSlot::Roles, roles),
        (AutoSlot::References, references),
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
        Entry::Role { name, description } => match description.trim() {
            "" => format!("- {name}"),
            description => format!("- {name}: {description}"),
        },
        Entry::Document { id, name, description } => match description.trim() {
            "" => format!("- {name} (`{READ} {id}`)"),
            description => format!("- {name} (`{READ} {id}`): {description}"),
        },
        Entry::Peer { peer, description, lang, format } => {
            let mut text = peer_head(peer);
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
        Entry::Models { peer, picks } => {
            let mut text = peer_head(peer);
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

fn peer_head(peer: &PeerName) -> String {
    match &peer.key {
        Some(key) => format!("- {} ({key})", peer.name),
        None => format!("- {}", peer.name),
    }
}

/// The node's document: its name, then each block; an auto block whose slot is empty is left out.
pub(crate) fn document(node: &Node, blocks: &[Block], slots: &SlotItems) -> String {
    let mut sections: Vec<String> = Vec::new();
    let name = node.title();
    if !name.is_empty() {
        sections.push(format!("# {name}"));
    }
    for block in blocks {
        let (heading, body) = match block {
            Block::Text { heading, body, custom, .. } => {
                (if *custom { heading.trim() } else { heading_text(heading) }, body.baked().trim().to_owned())
            }
            Block::Auto { slot, heading, description, .. } => {
                let Some(items) = slots.get(slot.as_str()).filter(|v| !v.is_empty()) else { continue };
                let items = items.iter().map(|i| i.text.as_str()).collect::<Vec<_>>().join("\n");
                let lead = slot_description(*slot, description.baked());
                (heading_text(heading), if lead.is_empty() { items } else { format!("{lead}\n\n{items}") })
            }
        };
        match (heading.is_empty(), body.is_empty()) {
            (true, true) => {}
            (false, true) => sections.push(format!("## {heading}")),
            (true, false) => sections.push(body),
            (false, false) => sections.push(format!("## {heading}\n\n{body}")),
        }
    }
    if sections.is_empty() { String::new() } else { sections.join("\n\n") + "\n" }
}
