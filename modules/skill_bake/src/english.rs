//! Whether each English still says what its text says. The loom holds only `{text, en}`; beside it the
//! app keeps every English with the texts it was translated from (`Matched`). English the record does
//! not hold yet is a new translation of the text it stands with. English it holds matches only a text
//! it was translated from, so a text edited after its translation stays moved however many saves
//! follow, until its English is written anew.
use crate::model::{Block, Doc, Loom, Node, Words};
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

/// Each English, with every text it was translated from.
pub type Matched = BTreeMap<String, BTreeSet<String>>;

/// The English of `w` when it translates something.
fn english(w: &Words) -> Option<&str> {
    w.en.as_deref().filter(|en| !en.trim().is_empty() && !w.text.trim().is_empty())
}

fn moved(w: &Words, matched: &Matched) -> bool {
    english(w).is_some_and(|en| !matched.get(en).is_some_and(|texts| texts.contains(&w.text)))
}

/// A field of a node whose text moved past its English: the description, or a block by its place.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Stale {
    Description,
    Block(usize),
}

/// The fields of `node` whose text moved past their English, so its English says something else.
pub(crate) fn stale(node: &Node, matched: &Matched) -> Vec<Stale> {
    let description = moved(node.description(), matched).then_some(Stale::Description);
    let blocks = node.blocks().iter().enumerate()
        .filter(|(_, b)| b.words().into_iter().any(|(_, w)| moved(w, matched)))
        .map(|(i, _)| Stale::Block(i));
    description.into_iter().chain(blocks).collect()
}

impl Loom {
    /// `before` brought up to this loom: English no words hold any more is let go, and English new to
    /// it is matched to every text it stands with now.
    pub fn matched(&self, before: &Matched) -> Matched {
        let mut now = Matched::new();
        for node in self.nodes() {
            for (_, w) in node.words() {
                let Some(en) = english(w) else { continue };
                let texts = now.entry(en.to_owned()).or_insert_with(|| before.get(en).cloned().unwrap_or_default());
                if !before.contains_key(en) {
                    texts.insert(w.text.clone());
                }
            }
        }
        now
    }

    /// Takes the English off every words whose text moved past it, so they bake from their text.
    pub(crate) fn drop_moved(&mut self, matched: &Matched) {
        for w in self.words_mut() {
            if moved(w, matched) {
                w.en = None;
            }
        }
    }

    /// Every words a node holds, as `Node::words` lists them.
    fn words_mut(&mut self) -> Vec<&mut Words> {
        let mut all = Vec::new();
        blocks(&mut self.entry.blocks, &mut all);
        for role in self.roles.values_mut() {
            all.push(&mut role.description);
            blocks(&mut role.blocks, &mut all);
            all.extend(role.model_preferences.iter_mut().flat_map(|p| p.values_mut()));
        }
        for doc in [&mut self.skills, &mut self.commands, &mut self.docs, &mut self.scripts].into_iter().flat_map(|s| s.values_mut()) {
            let Doc { description, blocks: own, .. } = doc;
            all.push(description);
            blocks(own, &mut all);
        }
        all
    }
}

fn blocks<'a>(list: &'a mut [Block], all: &mut Vec<&'a mut Words>) {
    for block in list {
        match block {
            Block::Text(t) => all.extend([&mut t.title, &mut t.body]),
            Block::Auto(a) => all.extend([&mut a.title, &mut a.description]),
            Block::Path(_) | Block::Action(_) => {}
        }
    }
}
