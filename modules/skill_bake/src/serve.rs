//! Every preset by its key: as the editor opens and saves it, and as seats read it. A preset never saved
//! is the shipped one in the user's language. The editor's saves go to its files at once; seats read them once the
//! user next talks to an agent (`release`), baked once when it is served: its documents, what each role's seats read and how they are wired.
//! Words whose text moved past their English bake from the text (`english`).
use crate::english::Matched;
use crate::graph::Link;
use crate::model::{Kind, Preset, Node, Words};
use crate::plugins::{Listed, Offer, Placed, files, listed};
use crate::project_file::Invalid;
use crate::system_preset::{Joined, is_system};
use crate::slots::{attached, included};
use crate::wiring::{PresetWiring, wiring};
use crate::output::Output;
use crate::{bake, bake_node, default_preset, graph_rules};
use loom_contract::head::READ;
use loom_contract::{BUILTIN, PLUGINS, SeatPresets};
use crate::files::{Loom, Loose, NodeFile};
use loom_storage_io::Revision;
use indexmap::IndexMap;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::PathBuf;
use std::sync::{Arc, Mutex, PoisonError};

type Read = dyn Fn(&str) -> Result<Option<Preset>, &'static str> + Send + Sync;
type Write = dyn Fn(&str, &Preset) -> Result<(), &'static str> + Send + Sync;
type Decode = dyn Fn(crate::Shipped) -> Result<Preset, &'static str> + Send + Sync;
type ReadMatched = dyn Fn(&str) -> Result<Option<Matched>, &'static str> + Send + Sync;
type WriteMatched = dyn Fn(&str, &Matched) -> Result<(), &'static str> + Send + Sync;
type ReadJoined = dyn Fn(&str) -> Result<Option<Joined>, &'static str> + Send + Sync;
type WriteJoined = dyn Fn(&str, &Joined) -> Result<(), &'static str> + Send + Sync;

/// A save of the editor's: the new version, and the nodes that reach seats untranslated.
pub type Saved = (u64, Vec<String>);

/// How presets are kept as files: the app injects `local_files`'s.
pub struct PresetFiles {
    /// Preset `key` as stored; `None` when it never was.
    pub read: Box<Read>,
    /// Stores preset `key`.
    pub write: Box<Write>,
    /// A shipped preset's files, opened.
    pub decode: Box<Decode>,
    /// Preset `key`'s English with the texts each was translated from; `None` when none was kept.
    pub read_matched: Box<ReadMatched>,
    pub write_matched: Box<WriteMatched>,
    /// The edges the user drew from preset `key`'s roles to system roles; none when none was kept.
    pub read_joined: Box<ReadJoined>,
    pub write_joined: Box<WriteJoined>,
    /// The keys of the presets kept as files.
    pub keys: Box<dyn Fn() -> Vec<String> + Send + Sync>,
    /// The preset that stands in for one whose file is gone.
    pub stand_in: Box<dyn Fn() -> String + Send + Sync>,
    /// Where the file for docs node `id` is when it names none.
    pub document: Box<dyn Fn(&str) -> String + Send + Sync>,
    /// The system preset ([`crate::SYSTEM_PRESET`]).
    pub system: Preset,
    /// The plugins on this computer that have a guide.
    pub plugins: Box<dyn Fn() -> Vec<Offer> + Send + Sync>,
    /// The plugins on where the seat of a role on a tab is: `placed(tab, role)`.
    pub placed: Box<dyn Fn(&str, &str) -> Placed + Send + Sync>,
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

/// A preset by its key, and the plugins placed where its seats are: what one copy is baked of.
type Copy = (String, Placed);
type Changed = dyn Fn(&str, &[String]) + Send + Sync;

/// Every preset, by its key.
#[derive(Clone)]
pub struct ServedPresets {
    files: Arc<PresetFiles>,
    /// One version for all presets' files, as the editor holds them.
    revision: Arc<Revision>,
    changed: Arc<Changed>,
    served: Arc<Mutex<HashMap<Copy, Arc<Served>>>>,
    /// Each preset seats read, as it was last released to them.
    released: Arc<Mutex<HashMap<String, Released>>>,
    /// The presets saved since: seats do not read those saves yet.
    edited: Arc<Mutex<BTreeSet<String>>>,
    /// The system preset, baked once: beside every user's preset, and none of it.
    system: Arc<Served>,
    /// How a preset whose edges to system roles were never saved is joined to them.
    joined: Joined,
}

/// A preset as seats are to read it, with what is kept beside it.
#[derive(Clone)]
struct Released {
    preset: Preset,
    matched: Matched,
    joined: Joined,
}

/// A lock on what the presets share; `served` is taken before `released`.
fn lock<T>(shared: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    shared.lock().unwrap_or_else(PoisonError::into_inner)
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
    /// What each role's seats read, by the role's path: what they call each document, and its path.
    pub(crate) reads: HashMap<String, IndexMap<String, String>>,
    /// The documents that come with a role's own, by the role's path.
    pub(crate) included: HashMap<String, Vec<String>>,
    /// The entry each role's seats come in by, by the role's path; roles no entry enters have none.
    pub(crate) entries: HashMap<String, String>,
    pub(crate) wiring: PresetWiring,
}

impl Served {
    /// The document at `path`, with those that come with it.
    fn told(&self, path: &str) -> Option<String> {
        let mut text = self.texts.get(path)?.text.clone();
        for doc in self.included.get(path).into_iter().flatten().filter_map(|path| self.texts.get(path)) {
            text.push('\n');
            text.push_str(&doc.text);
        }
        Some(text)
    }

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
        let told = files.system.told_commands().clone();
        files.system.fill_commands(&told);
        let mut system = passed(&files.system).expect("system_preset");
        // Its role's own document is what comes ahead of the first prompt.
        for (role, docs) in &mut system.reads {
            docs.retain(|id, _| id != "entry");
            system.entries.insert(role.clone(), role.clone());
        }
        let system = Arc::new(system);
        Self { system, joined, files: Arc::new(files), revision: Arc::default(), changed: Arc::new(changed), served: Arc::default(), released: Arc::default(), edited: Arc::default() }
    }

    /// The preset the app ships, in the language set in the settings (else the first one shipped).
    pub fn shipped(&self) -> Result<Preset, &'static str> {
        (self.files.decode)(default_preset(loom_policy::store().current().language)).map(|preset| self.whole(preset))
    }

    /// `preset` as the editor opens a new one.
    pub fn fresh(&self, preset: Preset) -> Preset {
        self.whole(preset).join(self.joined.clone())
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

    /// Preset `key` as it stands: as stored, else the shipped preset.
    fn current(&self, key: &str) -> Result<Preset, &'static str> {
        (self.files.read)(key)?.map_or_else(|| self.shipped(), |preset| Ok(self.whole(preset)))
    }

    /// `preset`, from its files, with the words of the app's commands: files hold only what a list says otherwise, and
    /// everything else here and in the editor holds them all. A docs node with no `path` is given one.
    fn whole(&self, mut preset: Preset) -> Preset {
        preset.fill_commands(self.files.system.told_commands());
        for (id, doc) in &mut preset.docs {
            doc.path.get_or_insert_with(|| (self.files.document)(id));
        }
        preset
    }

    /// Preset `key` as its files hold it.
    #[cfg(test)]
    pub(crate) fn files_of(&self, key: &str) -> Option<Preset> {
        (self.files.read)(key).ok().flatten()
    }

    /// `preset` as its files hold it.
    fn lean(&self, mut preset: Preset) -> Preset {
        preset.drop_told(self.files.system.told_commands());
        preset
    }

    /// `preset` as files to hand on, without what holds on this computer alone.
    pub fn handed_on(&self, preset: Preset) -> Result<(Loom, Vec<(String, NodeFile)>), &'static str> {
        // Which roles are joined to the app's own stays on this computer.
        let (own, _) = preset.split();
        own.check()?;
        Ok(self.lean(own.shared()).files())
    }

    /// The node at `path` of `preset` as a file of its own to hand on, with a name for it.
    pub fn node_handed_on(&self, preset: Preset, path: &str) -> Result<(String, NodeFile), &'static str> {
        self.lean(preset).node_file(path)
    }

    /// A node's file from elsewhere, named `name`, as a node on its own.
    pub fn open_node(&self, name: &str, file: NodeFile) -> Result<Loose, &'static str> {
        crate::files::open_node(name, file, self.files.system.told_commands())
    }

    /// Preset `key` as it stands, drawn with its edges to system roles.
    fn drawn(&self, key: &str) -> Result<Preset, &'static str> {
        Ok(self.current(key)?.join(self.joined(key)?))
    }

    /// Preset `key` as the editor opens it, with the version a save must name.
    pub fn open(&self, key: &str) -> Result<(u64, Preset), &'static str> {
        self.revision.read(|| self.drawn(key))
    }

    /// Every command the app comes with, in its own words: what a new command list starts from.
    pub fn shipped_commands(&self) -> impl Serialize + use<> {
        self.files.system.told_commands().clone()
    }

    /// Stores `data` as preset `key` when it passes and `revision` is the version stored. Seats go on reading it as
    /// it was until the user next talks to an agent ([`Self::release`]).
    pub fn save(&self, key: &str, revision: u64, data: &Preset) -> Result<Saved, Refused> {
        if key == BUILTIN {
            return Err(Refused::Store("ARGS"));
        }
        let (own, joined) = data.clone().split();
        own.validate().map_err(Refused::Invalid)?;
        let mut left = Vec::new();
        let revision = self.revision.commit(revision, || {
            // One that cannot be read is written over: the editor holds what it was.
            let now = self.current(key).ok();
            if now.as_ref().is_none_or(|now| now.name != own.name) && self.taken(key, &own.name) {
                return Err("NAME");
            }
            let matched = own.matched(&self.matched(key, now.as_ref().unwrap_or(&own))?);
            let (_, read) = self.as_read(&own, &matched, joined.clone(), &Placed::default()).map_err(|_| "INVALID")?;
            left = untranslated(&own, &read);
            self.store(key, &own, &joined, &matched)
        }).map_err(Refused::Store)?;
        lock(&self.edited).insert(key.to_owned());
        Ok((revision, left))
    }

    /// The user talks to an agent: what they changed before it reaches seats now, each told of the documents its role
    /// reads that say otherwise than it last knew.
    pub fn release(&self) {
        for key in std::mem::take(&mut *lock(&self.edited)) {
            // No seat reads it yet: the first to do so reads it as it stands.
            if lock(&self.served).keys().any(|(held, _)| *held == key) {
                let _ = self.current(&key).and_then(|data| self.serve(&key, &data));
            }
        }
    }

    /// Keeps `data` as a new preset `key`, its name numbered when another goes by it. `ARGS` when there is one by that key.
    pub fn create(&self, key: &str, data: &Preset) -> Result<u64, Refused> {
        if key == BUILTIN || key == SHIPPED || (self.files.keys)().iter().any(|k| k == key) {
            return Err(Refused::Store("ARGS"));
        }
        let (mut own, joined) = data.clone().split();
        own.validate().map_err(Refused::Invalid)?;
        own.name = self.free_name(&own.name);
        self.revision.change(|| self.store(key, &own, &joined, &own.matched(&Matched::new()))).map_err(Refused::Store)
    }

    /// Writes what is new of the preset and of what is kept beside it.
    fn store(&self, key: &str, own: &Preset, joined: &Joined, matched: &Matched) -> Result<(), &'static str> {
        (self.files.write)(key, &self.lean(self.whole(own.clone())))?;
        if self.joined(key).map_or(true, |kept| kept != *joined) {
            (self.files.write_joined)(key, joined)?;
        }
        if (self.files.read_matched)(key).map_or(true, |kept| kept.unwrap_or_default() != *matched) {
            (self.files.write_matched)(key, matched)?;
        }
        Ok(())
    }

    /// Lists plugin `name` for `role` of preset `key`, or for all with none named, in the preset and in what seats
    /// read of it now. The new version, when that changed something.
    pub fn list_plugin(&self, key: &str, role: Option<&str>, name: &str) -> Result<Option<u64>, &'static str> {
        let key = &self.standing(key);
        let mut now = self.current(key)?;
        let revision = now.list_plugin(role, name).then(|| self.revision.change(|| {
            let (joined, matched) = (self.joined(key)?, self.matched(key, &now)?);
            self.store(key, &now, &joined, &matched)
        })).transpose()?;
        let released = lock(&self.released).get(key).cloned();
        if let Some(mut released) = released && released.preset.list_plugin(role, name) {
            self.put(key, released)?;
        }
        Ok(revision)
    }

    /// Serves `data` as preset `key` when it passes, wherever its seats are; they go on reading the version
    /// before when it does not.
    pub fn serve(&self, key: &str, data: &Preset) -> Result<(), &'static str> {
        self.put(key, Released { preset: data.clone(), matched: self.matched(key, data)?, joined: self.joined(key)? })
    }

    fn put(&self, key: &str, released: Released) -> Result<(), &'static str> {
        let mut served = lock(&self.served);
        let mut copies: Vec<Copy> = served.keys().filter(|(k, _)| k == key).cloned().collect();
        let first = copies.is_empty();
        if first {
            copies.push((key.to_owned(), Placed::default()));
        }
        let baked = copies.into_iter().map(|copy| Ok((Arc::new(self.baked(&released, &copy.1)?), copy))).collect::<Result<Vec<_>, &'static str>>()?;
        lock(&self.released).insert(key.to_owned(), released);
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

    /// Plugins say otherwise, or the user let one run: every preset seats read is served again with its guide, as it was
    /// last released.
    pub fn refresh(&self) {
        let released: Vec<_> = lock(&self.released).iter().map(|(key, released)| (key.clone(), released.clone())).collect();
        for (key, released) in released {
            // One that does not pass leaves seats on the one before.
            let _ = self.put(&key, released);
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
    pub fn preview(&self, key: &str, data: &Preset, path: &str, mut placed: Placed) -> Result<Output, &'static str> {
        if is_system(path) {
            return Ok(bake(&self.files.system, path));
        }
        let (own, joined) = data.clone().split();
        let data = &own;
        let before = self.matched(key, data)?;
        let matched = data.matched(&before);
        let stale = data.node(path).map(|node| crate::english::stale(&node, &matched)).unwrap_or_default();
        let mut read = self.whole(data.clone());
        read.drop_moved(&matched);
        placed.on.extend(path.strip_prefix(PLUGINS).map(str::to_owned));
        read.fill_plugins((self.files.plugins)(), &placed);
        read.fill_system(&self.files.system, joined);
        Ok(Output { stale, ..bake(&read, path) })
    }

    /// `released` as its seats read it where plugins `placed` are, when it passes.
    fn baked(&self, released: &Released, placed: &Placed) -> Result<Served, &'static str> {
        Ok(self.as_read(&released.preset, &released.matched, released.joined.clone(), placed)?.0)
    }

    fn as_read(&self, data: &Preset, matched: &Matched, joined: Joined, placed: &Placed) -> Result<(Served, Preset), &'static str> {
        data.check()?;
        let mut read = self.whole(data.clone());
        read.drop_moved(matched);
        read.fill_plugins((self.files.plugins)(), placed);
        read.fill_system(&self.files.system, joined);
        Ok((passed(&read)?, read))
    }

    /// Preset `key` as its seats read it where plugins `placed` are.
    fn served(&self, key: &str, mut placed: Placed) -> Result<Arc<Served>, &'static str> {
        if key == BUILTIN {
            // Its roles are system roles, read from the system preset ([`Self::read_from`]).
            return Err("UNAVAILABLE");
        }
        for names in [&mut placed.on, &mut placed.given] {
            names.sort();
            names.dedup();
        }
        let copy = (self.standing(key), placed);
        let mut served = lock(&self.served);
        if let Some(preset) = served.get(&copy) {
            return Ok(preset.clone());
        }
        // Why it did not pass is the user's to see in the editor, not the seat's.
        let kept = lock(&self.released).get(&copy.0).cloned();
        let released = match kept {
            Some(released) => released,
            None => {
                let preset = self.current(&copy.0).map_err(|_| "UNAVAILABLE")?;
                let matched = self.matched(&copy.0, &preset).map_err(|_| "UNAVAILABLE")?;
                Released { matched, joined: self.joined(&copy.0).map_err(|_| "UNAVAILABLE")?, preset }
            }
        };
        let preset = Arc::new(self.baked(&released, &copy.1).map_err(|_| "UNAVAILABLE")?);
        lock(&self.released).insert(copy.0.clone(), released);
        served.insert(copy, preset.clone());
        Ok(preset)
    }

    /// How preset `key` is wired as it stands, released or not: what the user starts a new chat by.
    pub fn latest_wiring(&self, key: &str) -> Option<PresetWiring> {
        let key = self.standing(key);
        if key == BUILTIN || !lock(&self.edited).contains(&key) {
            return self.wiring(&key);
        }
        let mut read = self.current(&key).ok()?;
        read.fill_system(&self.files.system, self.joined(&key).ok()?);
        Some(self.with_system(wiring(&read)))
    }

    /// Its roles are the user's to open in any preset; they talk to those an edge joins them to.
    fn with_system(&self, mut wiring: PresetWiring) -> PresetWiring {
        wiring.seats.extend(self.system.wiring.seats.iter().cloned());
        for (role, peers) in self.system.wiring.peers.iter().filter(|(role, _)| self.system.wiring.seats.contains(role)) {
            wiring.peers.entry(role.clone()).or_default().extend(peers.clone());
        }
        wiring
    }
}

impl ServedPresets {
    /// The system preset, for the editor to show.
    pub fn system(&self) -> Preset {
        self.files.system.drawn()
    }

    /// The roles of preset `key`, its own alone.
    pub fn roles(&self, key: &str) -> Vec<String> {
        self.served(key, Placed::default()).map(|preset| preset.wiring.peers.keys().filter(|role| !is_system(role)).cloned().collect()).unwrap_or_default()
    }

    /// What seats of `role` in the preset of key `preset` read from, where plugins `placed` are.
    fn read_from(&self, preset: &str, role: &str, placed: Placed) -> Result<Arc<Served>, &'static str> {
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
        self.seated(preset, role, tab)?.reads.get(role).map(|docs| docs.keys().cloned().collect()).ok_or("UNAVAILABLE")
    }

    fn read(&self, preset: &str, role: &str, tab: &str, id: &str) -> Result<String, &'static str> {
        let served = self.seated(preset, role, tab)?;
        let path = served.reads.get(role).ok_or("UNAVAILABLE")?.get(id).ok_or("UNKNOWN_ID")?;
        let mut text = served.told(path).ok_or("UNKNOWN_ID")?;
        if let Some(plugin) = id.strip_prefix(PLUGINS) {
            text.push_str(&files(&(self.files.copies)(tab, plugin)));
        }
        Ok(text)
    }

    type Versions = std::collections::BTreeMap<String, u64>;

    fn documents(&self, preset: &str, role: &str, tab: &str) -> Result<loom_contract::RoleDocuments<String, Self::Versions>, &'static str> {
        let served = self.seated(preset, role, tab)?;
        let ids = served.reads.get(role).ok_or("UNAVAILABLE")?;
        let mut versions = Self::Versions::new();
        for (id, path) in ids {
            versions.insert(id.clone(), served.texts.get(path).ok_or("UNKNOWN_ID")?.version);
        }
        Ok(loom_contract::RoleDocuments {
            entry: served.entries.get(role).and_then(|path| served.told(path)),
            role: served.told(role).ok_or("UNAVAILABLE")?,
            versions,
        })
    }


    fn wiring(&self, preset: &str) -> Option<PresetWiring> {
        // What the app opens for itself talks to no other seat.
        if preset == BUILTIN {
            return Some(PresetWiring::default());
        }
        Some(self.with_system(self.served(preset, Placed::default()).ok()?.wiring.clone()))
    }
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
    let reads = data.roles().filter_map(|(role, _)| Some((role.clone(), read_by(data, &role)?.into_iter().map(|n| (n.name, n.path)).collect()))).collect();
    let entries = data.roles().filter_map(|(role, _)| Some((role.clone(), entry_of(data, &role)?.path))).collect();
    let included = data.nodes().filter(|n| n.kind == Kind::Role).map(|n| (n.path.clone(), included(data, &n).into_iter().map(|d| d.path).collect())).collect();
    Ok(Served { texts, reads, included, entries, wiring: wiring(data) })
}

/// The command seats read document `path` of `p` by, when some role's seats read it.
pub(crate) fn read_command(p: &Preset, path: &str) -> Option<String> {
    let read = p.roles().filter_map(|(role, _)| read_by(p, &role)).flatten().find(|doc| doc.path == path);
    read.map(|doc| format!("{READ} {}", doc.name))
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
