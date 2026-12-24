//! Plugins for seats. What seats read of one is the guide its folder holds, once the user approved it and
//! while it is placed where they are. A preset knows none of them: they join the copy that bakes.
use crate::model::{AutoBlock, AutoSlot, Block, Doc, Kind, Preset, TextBlock, Words};
use crate::phrases::{fill, phrases};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

/// The version of `plugin.toml`, apart from the preset's: plugins are shared on their own.
pub const GUIDE_VERSION: u32 = 1;

/// A plugin's `plugin.toml`: one document, holding only words. It names no role and joins nothing.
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

/// The values a plugin's view shows, by who writes them.
pub enum Values {
    /// Each seat writes its own, in this form.
    Seat(String),
    /// A program writes this file.
    Program(PathBuf),
}

impl Values {
    /// What the plugin's document says of them. A seat's own file is named when it reads (`read`).
    fn block(&self) -> Block {
        let words = phrases();
        let body = match self {
            Values::Seat(form) => fill(&words.plugin_write, &[("form", form.trim())]),
            Values::Program(path) => fill(&words.plugin_read, &[("path", &path.display().to_string())]),
        };
        let said = |text| Words { text, en: None };
        Block::Text(TextBlock { title: said(words.plugin_values.clone()), body: said(body) })
    }
}

/// The line that names the file the seat on `tab` writes plugin `path`'s values to. The file is there
/// for it to edit, holding `form` until it does.
pub(crate) fn seat_file(tab: &str, path: &str, form: &str) -> String {
    let folder = loom_storage_io::seat_values(tab);
    let name = path.rsplit('.').next().unwrap_or(path);
    let file = folder.join(format!("{name}.jsonc"));
    // Values already written stay. When it cannot be put there, the agent's own write says why.
    let _ = std::fs::create_dir_all(&folder)
        .and_then(|()| std::fs::File::create_new(&file))
        .and_then(|mut new| std::io::Write::write_all(&mut new, form.as_bytes()));
    fill(&phrases().plugin_file, &[("path", &file.display().to_string())])
}

/// A plugin on this computer that has a guide.
pub struct Offer {
    /// Its folder, and so its document's id.
    pub name: String,
    pub approved: bool,
    /// The guide, or why it cannot be read.
    pub guide: Result<Guide, &'static str>,
    /// `None` for a view with none to write or read.
    pub values: Option<Values>,
}

/// An offer as the editor lists it.
#[derive(Serialize)]
pub struct Listed {
    pub name: String,
    description: Words,
    pub state: Standing,
    /// Each session's agent writes the values its view shows.
    pub reports: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Standing {
    Ready,
    /// Its guide waits for the user's approval.
    Review,
    /// Its guide cannot be read.
    Broken,
}

pub(crate) fn listed(offers: Vec<Offer>) -> Vec<Listed> {
    offers.into_iter().map(|Offer { name, approved, guide, values }| {
        let reports = matches!(values, Some(Values::Seat(_)));
        match guide {
            Ok(guide) => Listed { name, description: guide.description, state: if approved { Standing::Ready } else { Standing::Review }, reports },
            Err(_) => Listed { name, description: Words::default(), state: Standing::Broken, reports },
        }
    }).collect()
}

impl Preset {
    /// Gives the user's roles a document for each plugin of `placed` that is approved, with a place in their
    /// own to list it. Returns the plugins each seat has a file for, with its form.
    pub(crate) fn fill_plugins(&mut self, offers: Vec<Offer>, placed: &[String]) -> HashMap<String, String> {
        let mut written = HashMap::new();
        for Offer { name, guide, values, .. } in offers.into_iter().filter(|o| o.approved && placed.contains(&o.name)) {
            let Ok(Guide { description, blocks }) = guide else { continue };
            if let Some(Values::Seat(form)) = &values {
                written.insert(Kind::PluginDoc.path(&name), form.clone());
            }
            let blocks = blocks.into_iter().map(Block::Text).chain(values.map(|v| v.block())).collect();
            self.plugins.insert(name, Doc { description, blocks, ..Doc::default() });
        }
        // A role written without the block would not list them.
        let unlisted = |blocks: &[Block]| !blocks.is_empty() && !blocks.iter().any(|b| matches!(b, Block::Auto(a) if a.slot == AutoSlot::Plugins));
        for role in self.roles.values_mut().filter(|r| !self.plugins.is_empty() && unlisted(&r.blocks)) {
            role.blocks.push(Block::Auto(AutoBlock { slot: AutoSlot::Plugins, title: Words::default(), description: Words::default() }));
        }
        written
    }
}
