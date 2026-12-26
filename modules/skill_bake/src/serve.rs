//! Every preset by its key: as the editor opens and saves it, and as seats read it. A preset never saved
//! is the shipped one in the user's language. Seats read a preset's last save that passed the checks,
//! baked once when it is served: its documents, what each role's seats read and how they are wired.
//! Words whose text moved past their English bake from the text (`english`).
use crate::english::Matched;
use crate::graph::Link;
use crate::model::{Kind, Preset, Node, Words};
use crate::plugins::{Listed, Offer, files, listed};
use crate::project_file::Invalid;
use crate::extension_builder::{Joined, is_system};
use crate::slots::attached;
use crate::wiring::{PresetWiring, wiring};
use crate::output::Output;
use crate::records::keep_record;
use crate::{bake, bake_node, default_preset, graph_rules};
use loom_contract::head::READ;
use loom_contract::{BUILTIN, PLUGINS, SeatPresets};
use loom_storage_io::Revision;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};

type Read = dyn Fn(&str) -> Result<Option<Preset>, &'static str> + Send + Sync;
type Write = dyn Fn(&str, &Preset) -> Result<(), &'static str> + Send + Sync;
type Decode = dyn Fn(&str) -> Result<Preset, &'static str> + Send + Sync;
type ReadMatched = dyn Fn(&str) -> Result<Option<Matched>, &'static str> + Send + Sync;
type WriteMatched = dyn Fn(&str, &Matched) -> Result<(), &'static str> + Send + Sync;
type ReadJoined = dyn Fn(&str) -> Result<Option<Joined>, &'static str> + Send + Sync;
type WriteJoined = dyn Fn(&str, &Joined) -> Result<(), &'static str> + Send + Sync;

/// The user's edits of a preset, kept as made and read by no seat until they are finished.
#[derive(Clone, Deserialize, Serialize)]
pub struct Draft {
    /// The preset as the editor draws it, with its edges to system roles.
    preset: Preset,
    matched: Matched,
}

type ReadDraft = dyn Fn(&str) -> Result<Option<Draft>, &'static str> + Send + Sync;
type WriteDraft = dyn Fn(&str, Option<&Draft>) -> Result<(), &'static str> + Send + Sync;

/// A save of the editor's: the new version, the nodes that would reach seats untranslated once it is
/// finished (`None` when it does not pass, so cannot be), and whether it differs from the finished one.
pub type Saved = (u64, Option<Vec<String>>, bool);

/// How presets are kept as files: the app injects `local_files`'s.
pub struct PresetFiles {
    /// Preset `key` as last finished; `None` when it never was.
    pub read: Box<Read>,
    /// Stores preset `key`.
    pub write: Box<Write>,
    /// A shipped `.toml` text, opened.
    pub decode: Box<Decode>,
    /// Preset `key`'s English with the texts each was translated from; `None` when none was kept.
    pub read_matched: Box<ReadMatched>,
    pub write_matched: Box<WriteMatched>,
    /// The edges the user drew from preset `key`'s roles to system roles; none when none was kept.
    pub read_joined: Box<ReadJoined>,
    pub write_joined: Box<WriteJoined>,
    /// The edits of preset `key` not finished yet; none written, there are none.
    pub read_draft: Box<ReadDraft>,
    pub write_draft: Box<WriteDraft>,
    /// The keys of the presets kept as files.
    pub keys: Box<dyn Fn() -> Vec<String> + Send + Sync>,
    /// The preset that stands in for one whose file is gone.
    pub stand_in: Box<dyn Fn() -> String + Send + Sync>,
    /// The file agents keep docs node `id`'s records in: one for that id, whatever the preset.
    pub record: Box<dyn Fn(&str) -> PathBuf + Send + Sync>,
    /// The system preset ([`crate::extension_builder()`]).
    pub system: Preset,
    /// The plugins on this computer that have a guide.
    pub plugins: Box<dyn Fn() -> Vec<Offer> + Send + Sync>,
    /// The names of the plugins placed where the seat of a role on a tab is: `placed(tab, role)`.
    pub placed: Box<dyn Fn(&str, &str) -> Vec<String> + Send + Sync>,
    /// The data files of a plugin as the seat on a tab has them, each there to read and write: `copies(tab, plugin)`.
    pub copies: Box<dyn Fn(&str, &str) -> Vec<(String, PathBuf)> + Send + Sync>,
}
/// Why a save was not stored: the schema does not hold, or the store refused (`STALE`, `WRITE`, …).
#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Refused {
    Invalid(Invalid),
    Store(&'static str),
}

fn refused(code: &'static str) -> Refused {
    if code == "FIXED_DOC" { Refused::Invalid(Invalid { code, at: String::new() }) } else { Refused::Store(code) }
}

/// A preset by its key, and the plugins placed where its seats are: what one copy is baked of.
type Copy = (String, Vec<String>);
type Changed = dyn Fn(&str, &[String]) + Send + Sync;

/// Every preset, by its key.
#[derive(Clone)]
pub struct ServedPresets {
    files: Arc<PresetFiles>,
    /// One version for all presets' files, as the editor holds them.
    revision: Arc<Revision>,
    changed: Arc<Changed>,
    served: Arc<Mutex<HashMap<Copy, Arc<Served>>>>,
    /// The system preset, baked once: beside every user's preset, and none of it.
    system: Arc<Served>,
    /// How a preset whose edges to system roles were never saved is joined to them.
    joined: Joined,
}

/// The version is a change detector over baked text, independent of any session or file access.
#[derive(PartialEq, Eq)]
pub(crate) struct BakedDocument {
    pub(crate) text: String,
    version: u64,
}

impl From<String> for BakedDocument {
    fn from(text: String) -> Self {
        use std::hash::{DefaultHasher, Hasher};
        let mut hash = DefaultHasher::new();
        hash.write(text.as_bytes());
        Self { text, version: hash.finish() }
    }
}

/// A save that passed, as seats read it.
pub(crate) struct Served {
    /// Every node's document, by its path, in file order.
    pub(crate) texts: IndexMap<String, BakedDocument>,
    /// What each role's seats read, by the role's path.
    pub(crate) reads: HashMap<String, Vec<String>>,
    /// The entry each role's seats come in by, by the role's path; roles no entry enters have none.
    pub(crate) entries: HashMap<String, String>,
    pub(crate) wiring: PresetWiring,
}

impl Served {
    /// The documents that say otherwise than `before` does.
    fn rebaked<'a>(&'a self, before: &'a Served) -> impl Iterator<Item = String> + 'a {
        self.texts.iter().filter(|(path, text)| before.texts.get(*path) != Some(*text)).map(|(path, _)| path.clone())
    }
}

/// The key of the preset the app ships: there with no file of its own.
pub const SHIPPED: &str = "default";

impl ServedPresets {
    /// `changed(key, ids)` hears each newly served save of preset `key`, with the documents it bakes
    /// otherwise than the save served before (none for the first).
    pub fn new(mut files: PresetFiles, changed: impl Fn(&str, &[String]) + Send + Sync + 'static) -> Self {
        // It ships with the app, whose tests bake it.
        let joined = files.system.take_joined();
        // Its own documents are in this language.
        files.system.fill_commands(|| (files.decode)(default_preset("ko")).expect("default_preset"));
        let mut system = passed(&files.system).expect("extension_builder");
        // Its role's own document is what comes ahead of the first prompt.
        for (role, docs) in &mut system.reads {
            docs.retain(|id| id != "entry");
            system.entries.insert(role.clone(), role.clone());
        }
        let system = Arc::new(system);
        Self { system, joined, files: Arc::new(files), revision: Arc::default(), changed: Arc::new(changed), served: Arc::default() }
    }

    /// The preset the app ships, in the language set in the settings (else the first one shipped).
    pub fn shipped(&self) -> Result<Preset, &'static str> {
        (self.files.decode)(default_preset(loom_policy::store().current().language))
    }

    /// `preset` as the editor opens a new one.
    pub fn fresh(&self, preset: Preset) -> Preset {
        preset.join(self.joined.clone())
    }

    /// Every preset, the shipped one's first: its key, and its name, `None` when its file cannot be read.
    pub fn names(&self) -> Vec<(String, Option<String>)> {
        let others = (self.files.keys)().into_iter().filter(|key| key != SHIPPED);
        std::iter::once(SHIPPED.to_owned()).chain(others).map(|key| {
            let name = self.current(&key).ok().map(|preset| preset.name);
            (key, name)
        }).collect()
    }

    /// Whether a preset other than `key` goes by `name`; one with none goes by its key.
    fn taken(&self, key: &str, name: &str) -> bool {
        !name.is_empty() && self.names().iter().any(|(other, held)| other != key && held.as_deref() == Some(name))
    }

    /// `name` for a new preset, numbered when another goes by it.
    fn free_name(&self, name: &str) -> String {
        let numbered = (2..).map(|n| format!("{name} {n}"));
        std::iter::once(name.to_owned()).chain(numbered).find(|name| !self.taken("", name)).unwrap_or_default()
    }

    /// The preset seats of preset `key` read: itself, or while its file is gone the one that stands in.
    pub fn standing(&self, key: &str) -> String {
        let there = |key: &str| key == SHIPPED || key == BUILTIN || (self.files.keys)().iter().any(|k| k == key);
        if there(key) {
            return key.to_owned();
        }
        Some((self.files.stand_in)()).filter(|key| there(key)).unwrap_or_else(|| SHIPPED.to_owned())
    }

    /// Preset `key` as it stands: as last finished, else the shipped preset.
    fn current(&self, key: &str) -> Result<Preset, &'static str> {
        (self.files.read)(key)?.map_or_else(|| self.shipped(), Ok)
    }

    /// Preset `key` as it stands, drawn with its edges to system roles.
    fn drawn(&self, key: &str) -> Result<Preset, &'static str> {
        Ok(self.current(key)?.join(self.joined(key)?))
    }

    /// Preset `key` as the editor opens it, its edits when some are not finished (then true), with the
    /// version a save must name.
    pub fn open(&self, key: &str) -> Result<(u64, Preset, bool), &'static str> {
        let (revision, (preset, edited)) = self.revision.read(|| Ok::<_, &'static str>(match (self.files.read_draft)(key)? {
            Some(draft) => (draft.preset, true),
            None => (self.drawn(key)?, false),
        }))?;
        Ok((revision, preset, edited))
    }

    /// The shipped preset's command documents: the user's own documents may go, these stay.
    pub fn fixed_docs(&self) -> Vec<String> {
        self.shipped().map(|d| command_docs(&d)).unwrap_or_default()
    }

    /// Keeps `data` as the edits of preset `key` when its schema holds and `revision` is the version stored.
    /// Seats go on reading the preset as last finished. Edits that come back to that are none.
    pub fn save(&self, key: &str, revision: u64, data: &Preset) -> Result<Saved, Refused> {
        if key == BUILTIN {
            return Err(Refused::Store("ARGS"));
        }
        let (own, joined) = data.clone().split();
        own.validate().map_err(Refused::Invalid)?;
        let mut kept = None;
        let revision = self.revision.commit(revision, || {
            self.keeps_fixed_docs(key, &own)?;
            let before = match (self.files.read_draft)(key)? {
                Some(draft) => draft.matched,
                None => self.matched(key, self.current(key).as_ref().unwrap_or(&own))?,
            };
            let matched = own.matched(&before);
            let edited = !self.drawn(key).is_ok_and(|preset| preset.same_as(data));
            let draft = Draft { preset: data.clone(), matched };
            (self.files.write_draft)(key, Some(&draft).filter(|_| edited))?;
            kept = Some((draft.matched, edited));
            Ok(())
        }).map_err(refused)?;
        let (matched, edited) = kept.unwrap_or_default();
        let untranslated = self.as_read(&own, &matched, joined, &[]).ok().map(|(_, read)| untranslated(&own, &read));
        Ok((revision, untranslated, edited))
    }

    /// Finishes the edits of preset `key`: they become the preset, or with `new`, its key and name, a preset of
    /// its own that leaves this one as it was. Seats read it from here on. `INVALID` when it does not pass,
    /// `NAME` when another preset goes by its name; a new one is numbered instead.
    pub fn finish(&self, key: &str, revision: u64, new: Option<(&str, &str)>) -> Result<u64, Refused> {
        let target = new.map_or(key, |(key, _)| key);
        if new.is_some() && (self.files.keys)().iter().any(|k| k == target) {
            return Err(Refused::Store("ARGS"));
        }
        let mut finished = None;
        let revision = self.revision.commit(revision, || {
            let Some(Draft { preset, matched }) = (self.files.read_draft)(key)? else { return Err("ARGS") };
            let (mut own, joined) = preset.split();
            if let Some((_, name)) = new {
                own.name = self.free_name(name);
            } else if self.taken(key, &own.name) {
                return Err("NAME");
            }
            self.as_read(&own, &matched, joined.clone(), &[]).map_err(|_| "INVALID")?;
            self.store(target, &own, &joined, &matched)?;
            (self.files.write_draft)(key, None)?;
            finished = Some(own);
            Ok(())
        }).map_err(refused)?;
        if let Some(own) = finished {
            let _ = self.serve(target, &own);
        }
        Ok(revision)
    }

    /// Keeps `data` as a new preset `key`, finished as it is, its name numbered when another goes by it. `ARGS` when there is one by that key.
    pub fn create(&self, key: &str, data: &Preset) -> Result<u64, Refused> {
        if key == BUILTIN || key == SHIPPED || (self.files.keys)().iter().any(|k| k == key) {
            return Err(Refused::Store("ARGS"));
        }
        let (mut own, joined) = data.clone().split();
        own.validate().map_err(Refused::Invalid)?;
        own.name = self.free_name(&own.name);
        self.revision.change(|| self.store(key, &own, &joined, &own.matched(&Matched::new()))).map_err(refused)
    }

    fn store(&self, key: &str, own: &Preset, joined: &Joined, matched: &Matched) -> Result<(), &'static str> {
        (self.files.write)(key, own)?;
        (self.files.write_joined)(key, joined)?;
        (self.files.write_matched)(key, matched)
    }

    /// `Err` when `data` drops a shipped command document that preset `key` holds, as last finished.
    fn keeps_fixed_docs(&self, key: &str, data: &Preset) -> Result<(), &'static str> {
        let Ok(Some(before)) = (self.files.read)(key) else { return Ok(()) };
        let kept = command_docs(data);
        let fixed = self.fixed_docs();
        let dropped = command_docs(&before).into_iter().any(|id| fixed.contains(&id) && !kept.contains(&id));
        if dropped { Err("FIXED_DOC") } else { Ok(()) }
    }

    /// Serves `data` as preset `key` when it passes, wherever its seats are; they go on reading the version
    /// before when it does not.
    pub fn serve(&self, key: &str, data: &Preset) -> Result<(), &'static str> {
        let mut served = self.served.lock().unwrap_or_else(PoisonError::into_inner);
        let mut copies: Vec<Copy> = served.keys().filter(|(k, _)| k == key).cloned().collect();
        let first = copies.is_empty();
        if first {
            copies.push((key.to_owned(), Vec::new()));
        }
        let baked = copies.into_iter().map(|copy| Ok((Arc::new(self.read_as(key, data, &copy.1)?.0), copy))).collect::<Result<Vec<_>, &'static str>>()?;
        let mut rebaked: Vec<String> = Vec::new();
        for (now, copy) in baked {
            if let Some(before) = served.insert(copy, now.clone()) {
                rebaked.extend(now.rebaked(&before));
            }
        }
        drop(served);
        if !first {
            rebaked.sort();
            rebaked.dedup();
            (self.changed)(key, &rebaked);
        }
        Ok(())
    }

    /// The plugins a role can use.
    pub fn plugins(&self) -> Vec<Listed> {
        listed((self.files.plugins)())
    }

    /// Plugins say otherwise, or the user let one run: every preset seats read is served again with its guide.
    pub fn refresh(&self) {
        let keys: BTreeSet<String> = self.served.lock().unwrap_or_else(PoisonError::into_inner).keys().map(|(key, _)| key.clone()).collect();
        for key in keys {
            // A save that does not pass leaves seats on the one before, as when it was made.
            let _ = self.current(&key).and_then(|data| self.serve(&key, &data));
        }
    }

    fn joined(&self, key: &str) -> Result<Joined, &'static str> {
        Ok((self.files.read_joined)(key)?.unwrap_or_else(|| self.joined.clone()))
    }

    /// Preset `key`'s English with the texts each was translated from: as kept, else as `now` holds them.
    fn matched(&self, key: &str, now: &Preset) -> Result<Matched, &'static str> {
        Ok((self.files.read_matched)(key)?.unwrap_or_else(|| now.matched(&Matched::new())))
    }

    /// Node `path` of `data`, unsaved edits of preset `key`, as seats would read it once saved: words
    /// whose text moved past their English bake from the text, and the output names their fields. A role
    /// lists the plugins `placed`; a plugin's own document is there placed or not.
    pub fn preview(&self, key: &str, data: &Preset, path: &str, mut placed: Vec<String>) -> Result<Output, &'static str> {
        if is_system(path) {
            return Ok(bake(&self.files.system, path));
        }
        let (own, joined) = data.clone().split();
        let data = &own;
        let before = match (self.files.read_draft)(key)? {
            Some(draft) => draft.matched,
            None => self.matched(key, data)?,
        };
        let matched = data.matched(&before);
        let stale = data.node(path).map(|node| crate::english::stale(&node, &matched)).unwrap_or_default();
        let mut read = data.clone();
        read.drop_moved(&matched);
        placed.extend(path.strip_prefix(PLUGINS).map(str::to_owned));
        read.fill_plugins((self.files.plugins)(), &placed);
        read.fill_records(&self.files.record);
        read.fill_system(&self.files.system, joined);
        Ok(Output { stale, ..bake(&read, path) })
    }

    /// `data` as seats of preset `key` read it where plugins `placed` are, baked, when it passes.
    fn read_as(&self, key: &str, data: &Preset, placed: &[String]) -> Result<(Served, Preset), &'static str> {
        self.as_read(data, &self.matched(key, data)?, self.joined(key)?, placed)
    }

    fn as_read(&self, data: &Preset, matched: &Matched, joined: Joined, placed: &[String]) -> Result<(Served, Preset), &'static str> {
        data.check()?;
        let mut read = data.clone();
        read.drop_moved(matched);
        read.fill_plugins((self.files.plugins)(), placed);
        read.fill_records(&self.files.record);
        read.fill_system(&self.files.system, joined);
        Ok((passed(&read)?, read))
    }

    /// Preset `key` as its seats read it where plugins `placed` are.
    fn served(&self, key: &str, mut placed: Vec<String>) -> Result<Arc<Served>, &'static str> {
        if key == BUILTIN {
            return Ok(Arc::new(crate::builtin::roles()));
        }
        placed.sort();
        placed.dedup();
        let copy = (self.standing(key), placed);
        let mut served = self.served.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(preset) = served.get(&copy) {
            return Ok(preset.clone());
        }
        // Why it did not pass is the user's to see in the editor, not the seat's.
        let data = self.current(&copy.0).map_err(|_| "UNAVAILABLE")?;
        let preset = Arc::new(self.read_as(&copy.0, &data, &copy.1).map_err(|_| "UNAVAILABLE")?.0);
        served.insert(copy, preset.clone());
        Ok(preset)
    }
}

impl ServedPresets {
    /// The system preset, for the editor to show.
    pub fn system(&self) -> Preset {
        self.files.system.roles_alone()
    }

    /// The roles of preset `key`, its own alone.
    pub fn roles(&self, key: &str) -> Vec<String> {
        self.served(key, Vec::new()).map(|preset| preset.wiring.peers.keys().filter(|role| !is_system(role)).cloned().collect()).unwrap_or_default()
    }

    /// What seats of `role` in the preset of key `preset` read from, where plugins `placed` are.
    fn read_from(&self, preset: &str, role: &str, placed: Vec<String>) -> Result<Arc<Served>, &'static str> {
        if is_system(role) { Ok(self.system.clone()) } else { self.served(preset, placed) }
    }

    /// What the seat of `role` on `tab` reads from.
    fn seated(&self, preset: &str, role: &str, tab: &str) -> Result<Arc<Served>, &'static str> {
        self.read_from(preset, role, (self.files.placed)(tab, role))
    }
}

impl SeatPresets for ServedPresets {
    type Text = String;
    type Docs = Vec<String>;
    type Wiring = PresetWiring;

    fn list(&self, preset: &str, role: &str, tab: &str) -> Result<Self::Docs, &'static str> {
        self.seated(preset, role, tab)?.reads.get(role).cloned().ok_or("UNAVAILABLE")
    }

    fn read(&self, preset: &str, role: &str, tab: &str, id: &str) -> Result<String, &'static str> {
        let served = self.seated(preset, role, tab)?;
        let docs = served.reads.get(role).ok_or("UNAVAILABLE")?;
        if !docs.iter().any(|d| d == id) {
            return Err("UNKNOWN_ID");
        }
        let mut text = served.texts.get(id).ok_or("UNKNOWN_ID")?.text.clone();
        if let Some(plugin) = id.strip_prefix(PLUGINS) {
            text.push_str(&files(&(self.files.copies)(tab, plugin)));
        }
        if let Some(doc) = id.strip_prefix("docs.").filter(|_| !is_system(id)) {
            keep_record(&(self.files.record)(doc));
        }
        Ok(text)
    }

    type Versions = std::collections::BTreeMap<String, u64>;

    fn documents(&self, preset: &str, role: &str, tab: &str) -> Result<loom_contract::RoleDocuments<String, Self::Versions>, &'static str> {
        let served = self.seated(preset, role, tab)?;
        let ids = served.reads.get(role).ok_or("UNAVAILABLE")?;
        let mut versions = Self::Versions::new();
        for id in ids {
            versions.insert(id.clone(), served.texts.get(id).ok_or("UNKNOWN_ID")?.version);
        }
        Ok(loom_contract::RoleDocuments {
            entry: served.entries.get(role).and_then(|path| served.texts.get(path)).map(|doc| doc.text.clone()),
            role: served.texts.get(role).ok_or("UNAVAILABLE")?.text.clone(),
            versions,
        })
    }


    fn wiring(&self, preset: &str) -> Option<PresetWiring> {
        let mut wiring = self.served(preset, Vec::new()).ok()?.wiring.clone();
        if preset != BUILTIN {
            // Its roles are the user's to open in any preset; they talk to those an edge joins them to.
            wiring.seats.extend(self.system.wiring.seats.iter().cloned());
            for (role, peers) in &self.system.wiring.peers {
                wiring.peers.entry(role.clone()).or_default().extend(peers.clone());
            }
        }
        Some(wiring)
    }
}

/// The ids of the command documents.
fn command_docs(p: &Preset) -> Vec<String> {
    p.commands.keys().cloned().collect()
}

/// `data`, a preset whose schema held, as seats read it, when every document bakes with no issue.
fn passed(data: &Preset) -> Result<Served, &'static str> {
    let mut texts = IndexMap::new();
    for node in data.nodes() {
        let out = bake_node(data, &node.path);
        if !out.issues.is_empty() {
            return Err("INVALID");
        }
        texts.insert(node.path, out.text.into());
    }
    let reads = data.roles().filter_map(|(role, _)| Some((role.clone(), read_by(data, &role)?.into_iter().map(|n| n.path).collect()))).collect();
    let entries = data.roles().filter_map(|(role, _)| Some((role.clone(), entry_of(data, &role)?.path))).collect();
    Ok(Served { texts, reads, entries, wiring: wiring(data) })
}

/// The command seats read document `path` of `p` by, when some role's seats read it.
pub(crate) fn read_command(p: &Preset, path: &str) -> Option<String> {
    let read = p.roles().any(|(role, _)| read_by(p, &role).is_some_and(|docs| docs.iter().any(|d| d.path == path)));
    read.then(|| format!("{READ} {path}"))
}

/// The entry that enters role `key`, when one does.
fn entry_of<'a>(p: &'a Preset, key: &str) -> Option<Node<'a>> {
    let rules = graph_rules();
    p.edges.iter().filter(|e| e.to == key && rules.link_of(p, e) == Some(Link::Enter)).find_map(|e| p.node(&e.from))
}

/// What seats of role `key` read: the entry that enters the role, the role, and what each of them
/// reads as its own, and so on, each once. `None` when no role has that key.
fn read_by<'a>(p: &'a Preset, key: &str) -> Option<Vec<Node<'a>>> {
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

/// The nodes of `read` with words that bake from their text, when any words of `written` (the preset as
/// saved) have English: words never translated, and words whose text moved past their English.
fn untranslated(written: &Preset, read: &Preset) -> Vec<String> {
    fn english(w: &Words) -> bool {
        w.en.as_deref().is_some_and(|en| !en.trim().is_empty())
    }
    fn texts<'a>(n: &Node<'a>) -> impl Iterator<Item = &'a Words> + 'a {
        n.words().map(|(_, w)| w).filter(|w| !w.text.trim().is_empty())
    }
    if !written.nodes().any(|n| texts(&n).any(english)) {
        return Vec::new();
    }
    // A system role's words are the app's to translate.
    read.nodes().filter(|n| !is_system(&n.path) && texts(n).any(|w| !english(w))).map(|n| n.path).collect()
}
