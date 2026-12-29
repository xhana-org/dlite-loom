//! Plugins for seats. What seats read of one is the guide its folder holds, once the user let it run and
//! while it is placed where they are. A preset names those its roles use and holds none of their words: these
//! join the copy that bakes.
use crate::model::{Doc, Kind, PluginList, Preset, TextBlock, Words};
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
fn form(file: &str, form: &str) -> TextBlock {
    let said = |text| Words { text, en: None };
    TextBlock { title: Words::default(), body: said(fill(&phrases().plugin_form, &[("file", file), ("form", form.trim())])) }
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

/// The plugins on where a seat is.
#[derive(Clone, Default, PartialEq, Eq, Hash)]
pub struct Placed {
    /// Read by the roles whose list names them.
    pub on: Vec<String>,
    /// Put there for the seat's session alone, so it reads them whatever its role lists.
    pub given: Vec<String>,
}

impl Preset {
    /// Gives the user's roles a document for each plugin of `placed` the user let run.
    pub(crate) fn fill_plugins(&mut self, offers: Vec<Offer>, placed: &Placed) {
        for Offer { name, guide, data, .. } in offers.into_iter().filter(|o| o.known && (placed.on.contains(&o.name) || placed.given.contains(&o.name))) {
            let Ok(Guide { description, blocks }) = guide else { continue };
            let forms = data.into_iter().filter_map(|(file, copy)| Some(form(&file, &copy?)));
            self.guides.insert(name, Doc { description, blocks: blocks.into_iter().chain(forms).collect(), ..Doc::default() });
        }
        self.given = placed.given.clone();
    }

    /// The role node `path` belongs to: the one it is stacked on, else itself.
    pub fn role_of(&self, path: &str) -> String {
        self.roles().find(|(_, role)| role.stack.iter().any(|held| held == path)).map_or_else(|| path.to_owned(), |(role, _)| role)
    }

    /// Lists plugin `name` for `role`, or every role with none named. False when each lists it.
    pub(crate) fn list_plugin(&mut self, role: Option<&str>, name: &str) -> bool {
        let mut changed = false;
        let roles: Vec<String> = self.roles.keys().map(|id| Kind::Role.path(id)).filter(|path| role.is_none_or(|role| role == path)).collect();
        for path in roles {
            let id = path.trim_start_matches("roles.");
            if let Some(list) = self.list_of(&self.roles[id], Kind::Plugin).map(|node| node.path) {
                let held = &mut self.plugins[&list].plugins;
                if held.iter().any(|held| held == name) { continue; }
                held.push(name.to_owned());
            } else {
                let own = format!("{path}.plugins");
                let list = std::iter::once(own.clone()).chain((2..).map(|n| format!("{own}-{n}"))).find(|p| !self.plugins.contains_key(p)).unwrap_or(own);
                self.plugins.insert(list.clone(), PluginList { position: None, plugins: vec![name.to_owned()] });
                self.roles[id].stack.push(list);
            }
            changed = true;
        }
        changed
    }
}
