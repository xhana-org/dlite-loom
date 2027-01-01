//! Writes a node's document as Markdown: the node's blocks in order, then each slot the graph fills in.
use crate::model::{AutoSlot, Node, Of};
use crate::output::SlotItem;
use crate::phrases::{fill, phrases};
use crate::seed::templates;
use crate::slots::{Entry, Listed, Slots};
use loom_contract::head::READ;
use std::collections::BTreeMap;

pub(crate) type SlotItems = BTreeMap<String, Vec<SlotItem>>;

pub(crate) fn slot_items(slots: Slots) -> SlotItems {
    let Slots { skills, docs, commands, plugins, communication, instructions } = slots;
    // What comes with the document is told first.
    let (inline, linked): (Vec<_>, Vec<_>) = commands.into_iter().partition(|row| matches!(row.entry, Entry::Included { .. }));
    [
        (AutoSlot::Skills, skills),
        (AutoSlot::Docs, docs),
        (AutoSlot::Commands, inline.into_iter().chain(linked).collect()),
        (AutoSlot::Plugins, plugins),
        (AutoSlot::Communication, communication),
        (AutoSlot::Instructions, instructions),
    ]
    .into_iter()
    .map(|(slot, list)| {
        let items = list.into_iter().map(|Listed { entry, target, kind }| SlotItem { text: entry_text(&entry), target, kind }).collect();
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
        Entry::Document { path, description } => line(format!("`{READ} {path}`"), description),
        Entry::Included { path, description } => line(path.clone(), description),
        Entry::Peer { path, description, models, lang, format } => {
            let mut text = format!("- {path}");
            if !description.is_empty() {
                text.push_str(&format!(" · {description}"));
            }
            if !models.is_empty() {
                if models.iter().all(|m| m.note.is_empty()) {
                    let keys: Vec<&str> = models.iter().map(|m| m.key.as_str()).collect();
                    text.push_str(&format!("\n  - models: {}", keys.join(", ")));
                } else {
                    text.push_str("\n  - models:");
                    for pref in models {
                        if pref.note.is_empty() {
                            text.push_str(&format!("\n    - `{}`", pref.key));
                        } else {
                            text.push_str(&format!("\n    - `{}`: {}", pref.key, pref.note));
                        }
                    }
                }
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

/// The node's document: what seats read it by as its title, its blocks, where the document it names is,
/// then each slot that holds something.
pub(crate) fn document(node: &Node, slots: &SlotItems) -> String {
    let defaults;
    let blocks = if node.blocks().is_empty() {
        defaults = crate::default_blocks(node.kind);
        &defaults
    } else {
        node.blocks()
    };
    let texts = blocks.iter().map(|b| (b.title.baked().trim().to_owned(), b.body.baked().trim().to_owned()));
    let path = match node.of {
        Of::Doc(doc) => doc.path.as_deref(),
        _ => None,
    };
    let named = path.map(|path| (phrases().document.clone(), fill(&phrases().document_file, &[("path", path)])));
    let filled = AutoSlot::ALL.into_iter().filter_map(|slot| {
        let list = slots.get(slot.as_str()).filter(|v| !v.is_empty())?;
        let words = templates().slots.get(&slot)?;
        let body = if slot == AutoSlot::Plugins {
            let names: Vec<&str> = list.iter().filter_map(|i| i.target.as_deref()?.strip_prefix(loom_contract::PLUGINS)).collect();
            let entry = if names.is_empty() {
                format!("- `{READ} plugin`")
            } else {
                format!("- `{READ} plugin` ({})", names.iter().map(|n| format!("`{n}`")).collect::<Vec<_>>().join(", "))
            };
            format!("{}\n\n{entry}", words.description)
        } else {
            let items = list.iter().map(|i| i.text.as_str()).collect::<Vec<_>>().join("\n");
            // The commands' lead-in is on reading them: with every one here already, there is none to read.
            let read = slot != AutoSlot::Commands || items.contains(&format!("`{READ} "));
            if read { format!("{}\n\n{items}", words.description) } else { items }
        };
        Some((words.title.clone(), body))
    });
    let sections = texts.chain(named).chain(filled).filter_map(|(heading, body)| match (heading.is_empty(), body.is_empty()) {
        (true, true) => None,
        (false, true) => Some(format!("## {heading}")),
        (true, false) => Some(body),
        (false, false) => Some(format!("## {heading}\n\n{body}")),
    });
    let body = sections.collect::<Vec<_>>().join("\n\n");
    if body.is_empty() { format!("# {}\n", node.name) } else { format!("# {}\n\n{body}\n", node.name) }
}
