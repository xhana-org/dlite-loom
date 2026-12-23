//! Plugins as nodes. A loom holds only which plugin stands where; what seats read of it is the guide
//! its folder holds, once the user approved it. The two meet in the copy that bakes.
use crate::model::{Block, Doc, Kind, Loom, TextBlock, Words};
use crate::phrases::{fill, phrases};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

/// The version of `plugin.loom`, apart from the loom's: plugins are shared on their own.
pub const GUIDE_VERSION: u32 = 1;

/// A plugin's `plugin.loom`: one document, holding only words. It names no role and joins nothing.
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
    /// Its folder, and so its node's id.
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
    name: String,
    description: Words,
    state: Standing,
}

#[derive(Serialize)]
#[serde(rename_all = "lowercase")]
enum Standing {
    Ready,
    /// Its guide waits for the user's approval.
    Review,
    /// Its guide cannot be read.
    Broken,
}

pub(crate) fn listed(offers: Vec<Offer>) -> Vec<Listed> {
    offers.into_iter().map(|Offer { name, approved, guide, .. }| match guide {
        Ok(guide) => Listed { name, description: guide.description, state: if approved { Standing::Ready } else { Standing::Review } },
        Err(_) => Listed { name, description: Words::default(), state: Standing::Broken },
    }).collect()
}

impl Loom {
    /// Gives each plugin node its approved guide. A node with none goes, with every place that names
    /// it, so the roles that hold it bake without it. Returns the nodes each seat has a
    /// file for, with its form.
    pub(crate) fn fill_plugins(&mut self, offers: Vec<Offer>) -> HashMap<String, String> {
        let mut guides: HashMap<_, _> =
            offers.into_iter().filter(|o| o.approved).filter_map(|o| Some((o.name, (o.guide.ok()?, o.values)))).collect();
        let mut written = HashMap::new();
        let mut gone = Vec::new();
        self.plugins.retain(|id, node| {
            let Some((Guide { description, blocks }, values)) = guides.remove(id) else {
                gone.push(Kind::Plugin.path(id));
                return false;
            };
            if let Some(Values::Seat(form)) = &values {
                written.insert(Kind::Plugin.path(id), form.clone());
            }
            let blocks = blocks.into_iter().map(Block::Text).chain(values.map(|v| v.block())).collect();
            *node = Doc { position: node.position, description, blocks, ..Doc::default() };
            true
        });
        for stack in self.roles.values_mut().map(|r| &mut r.stack).chain(self.skills.values_mut().map(|s| &mut s.stack)) {
            stack.retain(|path| !gone.contains(path));
        }
        self.edges.retain(|e| !gone.contains(&e.from) && !gone.contains(&e.to));
        written
    }
}
