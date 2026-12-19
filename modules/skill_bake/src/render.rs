//! Writes a node's document: each slot entry as Markdown or YAML, then the blocks in order.
use crate::model::{AutoSlot, Block, Node};
use crate::output::SlotItem;
use crate::seed::{heading_text, slot_description, slot_heading};
use crate::slots::{Entry, Listed, PeerName, Slots};
use serde_json::json;
use std::collections::BTreeMap;

pub(crate) type SlotItems = BTreeMap<String, Vec<SlotItem>>;

pub(crate) fn slot_items(slots: Slots, yaml: bool) -> SlotItems {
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
            .map(|Listed { entry, target, kind }| SlotItem { text: entry_text(&entry, yaml), target, kind })
            .collect();
        (slot.as_str().to_owned(), items)
    })
    .collect()
}

fn entry_text(entry: &Entry, yaml: bool) -> String {
    match entry {
        Entry::Role { key, name, description } if yaml => format!(
            "  {}:\n    name: {}\n    description: {}",
            scalar(key),
            scalar(name),
            scalar(description)
        ),
        Entry::Document { id, name, description } if yaml => format!(
            "  - name: {}\n    description: {}\n    read: {}",
            scalar(name),
            scalar(description),
            scalar(&read(id))
        ),
        Entry::Role { name, description, .. } => match description.trim() {
            "" => format!("- {name}"),
            description => format!("- {name}: {description}"),
        },
        Entry::Document { id, name, description } => match description.trim() {
            "" => format!("- {name} (`{}`)", read(id)),
            description => format!("- {name} (`{}`): {description}", read(id)),
        },
        Entry::Peer { peer, description, lang, format } if yaml => {
            let key = peer.key.as_deref().map(|k| format!("\n    key: {}", scalar(k))).unwrap_or_default();
            format!(
                "  - name: {}{key}\n    description: {}\n    lang: {}\n    format: {}",
                scalar(&peer.name),
                scalar(description),
                scalar(lang),
                scalar(format)
            )
        }
        Entry::Peer { peer, description, lang, format, .. } => {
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
        // The same in both: the peer heads its models like inherited data.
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
        Entry::Instruction(text) if yaml => format!("  - {}", scalar(text)),
        Entry::Instruction(text) => format!("- {text}"),
    }
}

/// The command that reads document `id`.
fn read(id: &str) -> String {
    format!("xhana read {id}")
}

fn peer_head(peer: &PeerName) -> String {
    match &peer.key {
        Some(key) => format!("- {} ({key})", peer.name),
        None => format!("- {}", peer.name),
    }
}

fn scalar(s: &str) -> String {
    json!(s).to_string()
}

fn indent_lines(text: &str, prefix: &str) -> String {
    text.lines()
        .map(|line| if line.trim().is_empty() { String::new() } else { format!("{prefix}{line}") })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The node's document: its name, then each block; an auto block whose slot is empty is left out.
pub(crate) fn document(node: &Node, blocks: &[Block], slots: &SlotItems, yaml: bool) -> String {
    let filled = |slot: &AutoSlot| slots.get(slot.as_str()).filter(|v| !v.is_empty());
    let joined = |items: &Vec<SlotItem>| items.iter().map(|i| i.text.as_str()).collect::<Vec<_>>().join("\n");
    let name = node.title();
    let mut sections: Vec<String> = Vec::new();
    if yaml {
        if !name.is_empty() {
            sections.push(format!("name: {}", scalar(name)));
        }
        for block in blocks {
            match block {
                Block::Text { heading, body, custom, .. } => {
                    let body = body.baked().trim();
                    if body.is_empty() {
                        continue;
                    }
                    let heading = if *custom { heading.trim() } else { heading_text(heading) };
                    let key = heading.trim_end_matches(':');
                    if key.is_empty() {
                        sections.push(body.to_owned());
                    } else {
                        sections.push(format!("{key}:\n{}", indent_lines(body, "  ")));
                    }
                }
                Block::Auto { slot, heading, description, .. } => {
                    let Some(items) = filled(slot) else { continue };
                    let key = heading_text(heading).trim_end_matches(':');
                    let key = if key.is_empty() { slot_heading(*slot) } else { key };
                    let mut chunk = String::new();
                    let desc = slot_description(*slot, description.baked());
                    if !desc.is_empty() {
                        chunk.push_str(&indent_lines(desc, "# "));
                        chunk.push('\n');
                    }
                    chunk.push_str(&format!("{key}:\n{}", joined(items)));
                    sections.push(chunk);
                }
            }
        }
    } else {
        if !name.is_empty() {
            sections.push(format!("# {name}"));
        }
        for block in blocks {
            match block {
                Block::Text { heading, body, custom, .. } => {
                    let heading = if *custom { heading.trim() } else { heading_text(heading) };
                    let body = body.baked().trim();
                    if heading.is_empty() && body.is_empty() {
                        continue;
                    }
                    let mut chunk = String::new();
                    if !heading.is_empty() {
                        chunk.push_str(&format!("## {heading}"));
                        if !body.is_empty() {
                            chunk.push_str("\n\n");
                        }
                    }
                    chunk.push_str(body);
                    sections.push(chunk);
                }
                Block::Auto { slot, heading, description, .. } => {
                    let Some(items) = filled(slot) else { continue };
                    let mut chunk = String::new();
                    let heading = heading_text(heading);
                    if !heading.is_empty() {
                        chunk.push_str(&format!("## {heading}\n\n"));
                    }
                    let desc = slot_description(*slot, description.baked());
                    if !desc.is_empty() {
                        chunk.push_str(&format!("{desc}\n\n"));
                    }
                    chunk.push_str(&joined(items));
                    sections.push(chunk);
                }
            }
        }
    }
    if sections.is_empty() { String::new() } else { sections.join("\n\n") + "\n" }
}
