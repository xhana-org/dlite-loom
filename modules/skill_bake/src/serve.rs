//! Every loom by its key: as the editor opens and saves it, and as seats read it. A loom never saved
//! is the shipped one in the user's language. Seats read a loom's last save that passed the checks,
//! baked once when it is served: its documents, what each role's seats read and how they are wired.
//! Words whose text moved past their English bake from the text (`english`).
use crate::english::Matched;
use crate::graph::Link;
use crate::model::{Kind, Loom, MODELS, Node, Words};
use crate::plugins::{Listed, Offer, listed, seat_file};
use crate::project_file::Invalid;
use crate::system::{Joined, is_system};
use crate::slots::attached;
use crate::wiring::{LoomWiring, wiring};
use crate::output::Output;
use crate::{bake, bake_node, default_preset, graph_rules};
use loom_contract::head::READ;
use loom_contract::{BUILTIN, SeatLoom};
use loom_storage_io::Revision;
use indexmap::IndexMap;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

type Read = dyn Fn(&str) -> Result<Option<Loom>, &'static str> + Send + Sync;
type Write = dyn Fn(&str, &Loom) -> Result<(), &'static str> + Send + Sync;
type Decode = dyn Fn(&str) -> Result<Loom, &'static str> + Send + Sync;
type ReadMatched = dyn Fn(&str) -> Result<Option<Matched>, &'static str> + Send + Sync;
type WriteMatched = dyn Fn(&str, &Matched) -> Result<(), &'static str> + Send + Sync;
type ReadJoined = dyn Fn(&str) -> Result<Option<Joined>, &'static str> + Send + Sync;
type WriteJoined = dyn Fn(&str, &Joined) -> Result<(), &'static str> + Send + Sync;

/// How looms are kept as files: the app injects `loom_file`'s.
pub struct LoomFiles {
    /// Loom `key` as last saved; `None` when it was never saved.
    pub read: Box<Read>,
    /// Stores loom `key`.
    pub write: Box<Write>,
    /// A shipped `.loom` text, opened.
    pub decode: Box<Decode>,
    /// Loom `key`'s English with the texts each was translated from; `None` when none was kept.
    pub read_matched: Box<ReadMatched>,
    pub write_matched: Box<WriteMatched>,
    /// The edges the user drew from loom `key`'s roles to system roles; none when none was kept.
    pub read_joined: Box<ReadJoined>,
    pub write_joined: Box<WriteJoined>,
    /// The system loom (`SYSTEM`).
    pub system: Loom,
    /// The plugins on this computer that have a guide.
    pub plugins: Box<dyn Fn() -> Vec<Offer> + Send + Sync>,
}
/// Why a save was not stored: the schema does not hold, or the store refused (`STALE`, `WRITE`, …).
#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Refused {
    Invalid(Invalid),
    Store(&'static str),
}

type Changed = dyn Fn(&str, &[String]) + Send + Sync;

/// Every loom, by its key.
#[derive(Clone)]
pub struct ServedLooms {
    files: Arc<LoomFiles>,
    /// One version for all looms' files, as the editor holds them.
    revision: Arc<Revision>,
    changed: Arc<Changed>,
    served: Arc<Mutex<HashMap<String, Arc<Served>>>>,
    /// The system loom, baked once: beside every user's loom, and none of it.
    system: Arc<Served>,
    /// How a loom whose edges to system roles were never saved is joined to them.
    joined: Joined,
}

/// A save that passed, as seats read it.
pub(crate) struct Served {
    /// Every node's document, by its path, in file order.
    pub(crate) texts: IndexMap<String, String>,
    /// What each role's seats read, by the role's path.
    pub(crate) reads: HashMap<String, Vec<String>>,
    /// The entry each role's seats come in by, by the role's path; roles no entry enters have none.
    pub(crate) entries: HashMap<String, String>,
    pub(crate) wiring: LoomWiring,
    /// The plugins each seat writes its own values for: reading one names its file. With the form it starts as.
    pub(crate) written: HashMap<String, String>,
}

impl ServedLooms {
    /// `changed(key, ids)` hears each newly served save of loom `key`, with the documents it bakes
    /// otherwise than the save served before (none for the first).
    pub fn new(mut files: LoomFiles, changed: impl Fn(&str, &[String]) + Send + Sync + 'static) -> Self {
        // It ships with the app, whose tests bake it.
        let joined = files.system.take_joined();
        let system = Arc::new(passed(&files.system).expect("system.loom"));
        Self { system, joined, files: Arc::new(files), revision: Arc::default(), changed: Arc::new(changed), served: Arc::default() }
    }

    /// The loom the app ships, in the language set in the settings (else the first one shipped).
    pub fn shipped(&self) -> Result<Loom, &'static str> {
        (self.files.decode)(default_preset(loom_policy::store().current().language))
    }

    /// `loom` as the editor opens a new one.
    pub fn fresh(&self, loom: Loom) -> Loom {
        loom.join(self.joined.clone())
    }

    /// Loom `key` as it stands: its last save, else the shipped loom.
    fn current(&self, key: &str) -> Result<Loom, &'static str> {
        (self.files.read)(key)?.map_or_else(|| self.shipped(), Ok)
    }

    /// Loom `key` as the editor opens it, with the version a save must name.
    pub fn open(&self, key: &str) -> Result<(u64, Loom), &'static str> {
        self.revision.read(|| Ok(self.current(key)?.join(self.joined(key)?)))
    }

    /// The shipped loom's command documents: the user's own documents may go, these stay.
    pub fn fixed_docs(&self) -> Vec<String> {
        self.shipped().map(|d| command_docs(&d)).unwrap_or_default()
    }

    /// Stores `data` as loom `key` when its schema holds and `revision` is the version stored, then
    /// serves it to seats when it passes. Answers the new version and, when seats read this save, the
    /// nodes that reach them untranslated.
    pub fn save(&self, key: &str, revision: u64, data: &Loom) -> Result<(u64, Option<Vec<String>>), Refused> {
        if key == BUILTIN {
            return Err(Refused::Store("ARGS"));
        }
        let (own, joined) = data.clone().split();
        let data = &own;
        data.validate().map_err(Refused::Invalid)?;
        let revision = self.revision.commit(revision, || {
            self.keeps_fixed_docs(key, data)?;
            let current = self.current(key).ok();
            let matched = data.matched(&self.matched(key, current.as_ref().unwrap_or(data))?);
            (self.files.write)(key, data)?;
            (self.files.write_joined)(key, &joined)?;
            (self.files.write_matched)(key, &matched)
        });
        let revision = revision.map_err(|code| match code {
            "FIXED_DOC" => Refused::Invalid(Invalid { code, at: String::new() }),
            code => Refused::Store(code),
        })?;
        Ok((revision, self.serve(key, data).ok()))
    }

    /// `Err` when `data` drops a shipped command document that loom `key`'s last save holds.
    fn keeps_fixed_docs(&self, key: &str, data: &Loom) -> Result<(), &'static str> {
        let Ok(Some(before)) = (self.files.read)(key) else { return Ok(()) };
        let kept = command_docs(data);
        let fixed = self.fixed_docs();
        let dropped = command_docs(&before).into_iter().any(|id| fixed.contains(&id) && !kept.contains(&id));
        if dropped { Err("FIXED_DOC") } else { Ok(()) }
    }

    /// Serves `data` as loom `key` when it passes; seats go on reading the version before when it
    /// does not. Passed: the nodes whose words bake from their text though the loom has English
    /// elsewhere, so the app can say which parts reach agents untranslated.
    pub fn serve(&self, key: &str, data: &Loom) -> Result<Vec<String>, &'static str> {
        let (served, read) = self.as_read(key, data)?;
        let served = Arc::new(served);
        let before = self.served.lock().unwrap_or_else(PoisonError::into_inner).insert(key.to_owned(), served.clone());
        if let Some(before) = before {
            let rebaked: Vec<String> = served.texts.iter().filter(|(path, text)| before.texts.get(*path) != Some(*text)).map(|(path, _)| path.clone()).collect();
            (self.changed)(key, &rebaked);
        }
        Ok(untranslated(data, &read))
    }

    /// The plugins a node can stand for.
    pub fn plugins(&self) -> Vec<Listed> {
        listed((self.files.plugins)())
    }

    /// The user approved a plugin: every loom seats read is served again with its guide.
    pub fn refresh(&self) {
        let keys: Vec<String> = self.served.lock().unwrap_or_else(PoisonError::into_inner).keys().cloned().collect();
        for key in keys {
            // A save that does not pass leaves seats on the one before, as when it was made.
            let _ = self.current(&key).and_then(|data| self.serve(&key, &data));
        }
    }

    fn joined(&self, key: &str) -> Result<Joined, &'static str> {
        Ok((self.files.read_joined)(key)?.unwrap_or_else(|| self.joined.clone()))
    }

    /// Loom `key`'s English with the texts each was translated from: as kept, else as `now` holds them.
    fn matched(&self, key: &str, now: &Loom) -> Result<Matched, &'static str> {
        Ok((self.files.read_matched)(key)?.unwrap_or_else(|| now.matched(&Matched::new())))
    }

    /// Node `path` of `data`, unsaved edits of loom `key`, as seats would read it once saved: words
    /// whose text moved past their English bake from the text, and the output names their fields.
    pub fn preview(&self, key: &str, data: &Loom, path: &str) -> Result<Output, &'static str> {
        if is_system(path) {
            return Ok(bake(&self.files.system, path));
        }
        let (own, joined) = data.clone().split();
        let data = &own;
        let matched = data.matched(&self.matched(key, data)?);
        let stale = data.node(path).map(|node| crate::english::stale(&node, &matched)).unwrap_or_default();
        let mut read = data.clone();
        read.drop_moved(&matched);
        read.fill_plugins((self.files.plugins)());
        read.fill_system(&self.files.system, joined);
        Ok(Output { stale, ..bake(&read, path) })
    }

    /// `data` as seats of loom `key` read it, baked, when it passes.
    fn as_read(&self, key: &str, data: &Loom) -> Result<(Served, Loom), &'static str> {
        data.check()?;
        let mut read = data.clone();
        read.drop_moved(&self.matched(key, data)?);
        let written = read.fill_plugins((self.files.plugins)());
        read.fill_system(&self.files.system, self.joined(key)?);
        Ok((Served { written, ..passed(&read)? }, read))
    }

    fn served(&self, key: &str) -> Result<Arc<Served>, &'static str> {
        if key == BUILTIN {
            return Ok(Arc::new(crate::builtin::roles()));
        }
        let mut served = self.served.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(loom) = served.get(key) {
            return Ok(loom.clone());
        }
        // Why it did not pass is the user's to see in the editor, not the seat's.
        let data = self.current(key).map_err(|_| "UNAVAILABLE")?;
        let loom = Arc::new(self.as_read(key, &data).map_err(|_| "UNAVAILABLE")?.0);
        served.insert(key.to_owned(), loom.clone());
        Ok(loom)
    }
}

impl ServedLooms {
    /// The system loom, for the editor to show.
    pub fn system(&self) -> &Loom {
        &self.files.system
    }

    /// What seats of `role` in loom `preset` read from.
    fn read_from(&self, preset: &str, role: &str) -> Result<Arc<Served>, &'static str> {
        if is_system(role) { Ok(self.system.clone()) } else { self.served(preset) }
    }
}

impl SeatLoom for ServedLooms {
    type Text = String;
    type Docs = Vec<String>;
    type Wiring = LoomWiring;

    fn list(&self, preset: &str, role: &str) -> Result<Self::Docs, &'static str> {
        self.read_from(preset, role)?.reads.get(role).cloned().ok_or("UNAVAILABLE")
    }

    fn read(&self, preset: &str, role: &str, tab: &str, id: &str) -> Result<String, &'static str> {
        let served = self.read_from(preset, role)?;
        let docs = served.reads.get(role).ok_or("UNAVAILABLE")?;
        if !docs.iter().any(|d| d == id) {
            // The model preferences of a role it can open that has none: a model node to attach.
            let opens = |other: &str| served.wiring.peers.get(role).is_some_and(|peers| peers.contains_key(other));
            let unattached = id.strip_suffix(&format!(".{MODELS}")).is_some_and(opens);
            return Err(if unattached { "NO_MODELS" } else { "UNKNOWN_ID" });
        }
        let mut text = served.texts.get(id).cloned().ok_or("UNKNOWN_ID")?;
        if let Some(form) = served.written.get(id) {
            text.push_str(&format!("\n{}\n", seat_file(tab, id, form)));
        }
        Ok(text)
    }

    fn entry(&self, preset: &str, role: &str) -> Result<Option<String>, &'static str> {
        let served = self.read_from(preset, role)?;
        served.reads.get(role).ok_or("UNAVAILABLE")?;
        Ok(served.entries.get(role).and_then(|path| served.texts.get(path)).cloned())
    }

    fn wiring(&self, preset: &str) -> Option<LoomWiring> {
        let mut wiring = self.served(preset).ok()?.wiring.clone();
        if preset != BUILTIN {
            // Its roles are the user's to open in any loom; they talk to those an edge joins them to.
            wiring.seats.extend(self.system.wiring.seats.iter().cloned());
            for (role, peers) in &self.system.wiring.peers {
                wiring.peers.entry(role.clone()).or_default().extend(peers.clone());
            }
        }
        Some(wiring)
    }
}

/// The ids of the command documents.
fn command_docs(p: &Loom) -> Vec<String> {
    p.commands.keys().cloned().collect()
}

/// `data`, a loom whose schema held, as seats read it, when every document bakes with no issue.
fn passed(data: &Loom) -> Result<Served, &'static str> {
    let mut texts = IndexMap::new();
    for node in data.nodes() {
        let out = bake_node(data, &node.path);
        if !out.issues.is_empty() {
            return Err("INVALID");
        }
        texts.insert(node.path, out.text);
    }
    let reads = data.roles().filter_map(|(role, _)| Some((role.clone(), read_by(data, &role)?.into_iter().map(|n| n.path).collect()))).collect();
    let entries = data.roles().filter_map(|(role, _)| Some((role.clone(), entry_of(data, &role)?.path))).collect();
    Ok(Served { texts, reads, entries, wiring: wiring(data), written: HashMap::new() })
}

/// The command seats read document `path` of `p` by, when some role's seats read it.
pub(crate) fn read_command(p: &Loom, path: &str) -> Option<String> {
    let read = p.roles().any(|(role, _)| read_by(p, &role).is_some_and(|docs| docs.iter().any(|d| d.path == path)));
    read.then(|| format!("{READ} {path}"))
}

/// The entry that enters role `key`, when one does.
fn entry_of<'a>(p: &'a Loom, key: &str) -> Option<Node<'a>> {
    let rules = graph_rules();
    p.edges.iter().filter(|e| e.to == key && rules.link_of(p, e) == Some(Link::Enter)).find_map(|e| p.node(&e.from))
}

/// What seats of role `key` read: the entry that enters the role, the role, and what each of them
/// reads as its own, and so on, each once. `None` when no role has that key.
fn read_by<'a>(p: &'a Loom, key: &str) -> Option<Vec<Node<'a>>> {
    let role = p.node(key).filter(|n| n.kind == Kind::Role)?;
    let mut read: Vec<Node> = entry_of(p, key).into_iter().chain([role]).collect();
    let mut at = 0;
    while let Some(host) = read.get(at).cloned() {
        for node in attached(p, &host) {
            if !read.iter().any(|r| r.path == node.path) {
                read.push(node);
            }
        }
        at += 1;
    }
    Some(read)
}

/// The nodes of `read` with words that bake from their text, when any words of `written` (the loom as
/// saved) have English: words never translated, and words whose text moved past their English.
fn untranslated(written: &Loom, read: &Loom) -> Vec<String> {
    fn english(w: &Words) -> bool {
        w.en.as_deref().is_some_and(|en| !en.trim().is_empty())
    }
    fn texts<'a>(n: &Node<'a>) -> impl Iterator<Item = &'a Words> + 'a {
        n.words().map(|(_, w)| w).filter(|w| !w.text.trim().is_empty())
    }
    if !written.nodes().any(|n| texts(&n).any(english)) {
        return Vec::new();
    }
    // A plugin's words are its author's to translate, a system role's the app's.
    read.nodes().filter(|n| n.kind != Kind::Plugin && !is_system(&n.path) && texts(n).any(|w| !english(w))).map(|n| n.path).collect()
}
