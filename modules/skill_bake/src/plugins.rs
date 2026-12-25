//! Plugins for seats. What seats read of one is the guide its folder holds, once the user let it run and
//! while it is placed where they are. A preset knows none of them: they join the copy that bakes.
use crate::model::{AutoBlock, AutoSlot, Block, Doc, Preset, TextBlock, Words};
use crate::phrases::{fill, phrases};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// What a plugin's manifest says to agents: one document, holding only words. It names no role and joins nothing.
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Guide {
    /// What it is and when to use it: the line the documents above it list it with.
    description: Words,
    #[serde(default)]
    blocks: Vec<TextBlock>,
}

impl Guide {
    /// The guide a file holds, once it says what the plugin is and every English translates a text.
    pub fn open(self) -> Result<Self, &'static str> {
        let words = self.blocks.iter().flat_map(|b| [&b.title, &b.body]);
        let empty = |w: &Words| w.text.trim().is_empty();
        if empty(&self.description) || words.into_iter().any(|w| w.en.is_some() && empty(w)) {
            return Err("FORMAT");
        }
        Ok(self)
    }
}

/// How a copy of data file `file` is written.
fn form(file: &str, form: &str) -> Block {
    let said = |text| Words { text, en: None };
    Block::Text(TextBlock { title: Words::default(), body: said(fill(&phrases().plugin_form, &[("file", file), ("form", form.trim())])) })
}

/// Where a seat's own data files of a plugin are, as the end of its document.
pub(crate) fn files(copies: &[(String, PathBuf)]) -> String {
    if copies.is_empty() {
        return String::new();
    }
    let words = phrases();
    let lines = copies.iter().map(|(file, path)| fill(&words.plugin_file, &[("file", file), ("path", &path.display().to_string())]));
    format!("\n## {}\n\n{}\n\n{}\n", words.plugin_data, words.plugin_use, lines.collect::<Vec<_>>().join("\n"))
}

/// A plugin on this computer that has something to say to agents.
pub struct Offer {
    /// Its folder, and so its document's id.
    pub name: String,
    /// The user let it run.
    pub known: bool,
    /// The guide, or why it cannot be read.
    pub guide: Result<Guide, &'static str>,
    /// Its data files, each with the form its copies take; none for one whose file is shared by all.
    pub data: Vec<(String, Option<String>)>,
    pub has_view: bool,
}

/// An offer as the editor lists it.
#[derive(Serialize)]
pub struct Listed {
    pub name: String,
    description: Words,
    pub state: Standing,
    /// It has something to show.
    pub has_view: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Standing {
    Ready,
    /// The user was not told of it yet.
    Review,
    /// Its guide cannot be read.
    Broken,
}

pub(crate) fn listed(offers: Vec<Offer>) -> Vec<Listed> {
    offers.into_iter().map(|Offer { name, known, guide, has_view, .. }| match guide {
        Ok(guide) => Listed { name, description: guide.description, state: if known { Standing::Ready } else { Standing::Review }, has_view },
        Err(_) => Listed { name, description: Words::default(), state: Standing::Broken, has_view },
    }).collect()
}

impl Preset {
    /// Gives the user's roles a document for each plugin of `placed` the user let run, with a place in their
    /// own to list it.
    pub(crate) fn fill_plugins(&mut self, offers: Vec<Offer>, placed: &[String]) {
        for Offer { name, guide, data, .. } in offers.into_iter().filter(|o| o.known && placed.contains(&o.name)) {
            let Ok(Guide { description, blocks }) = guide else { continue };
            let forms = data.into_iter().filter_map(|(file, copy)| Some(form(&file, &copy?)));
            let blocks = blocks.into_iter().map(Block::Text).chain(forms).collect();
            self.plugins.insert(name, Doc { description, blocks, ..Doc::default() });
        }
        // A role written without the block would not list them.
        let unlisted = |blocks: &[Block]| !blocks.is_empty() && !blocks.iter().any(|b| matches!(b, Block::Auto(a) if a.slot == AutoSlot::Plugins));
        for role in self.roles.values_mut().filter(|r| !self.plugins.is_empty() && unlisted(&r.blocks)) {
            role.blocks.push(Block::Auto(AutoBlock { slot: AutoSlot::Plugins, title: Words::default(), description: Words::default() }));
        }
    }
}
