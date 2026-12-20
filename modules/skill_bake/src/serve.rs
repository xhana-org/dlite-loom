//! Every loom by its key: as the editor opens and saves it, and as seats read it. A loom never saved
//! is the shipped one in the user's language. Seats read a loom's last save that passed the checks:
//! what each role's seats read of it and how they are wired.
use crate::graph::Link;
use crate::model::{Kind, Loom, Node};
use crate::project_file::Invalid;
use crate::slots::attached;
use crate::wiring::{LoomWiring, wiring};
use crate::{bake_node, default_preset, graph_rules};
use loom_contract::head::READ;
use loom_contract::SeatLoom;
use loom_storage_io::Revision;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

/// How looms are kept as files: the app injects `loom_file`'s.
pub struct LoomFiles {
    /// Loom `key` as last saved; `None` when it was never saved.
    pub read: Box<dyn Fn(&str) -> Result<Option<Loom>, &'static str> + Send + Sync>,
    /// Stores loom `key`.
    pub write: Box<dyn Fn(&str, &Loom) -> Result<(), &'static str> + Send + Sync>,
    /// A shipped `.loom` text, opened.
    pub decode: Box<dyn Fn(&str) -> Result<Loom, &'static str> + Send + Sync>,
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
    served: Arc<Mutex<HashMap<String, Arc<Loom>>>>,
}

impl ServedLooms {
    /// `changed(key, ids)` hears each newly served save of loom `key`, with the documents it bakes
    /// otherwise than the save served before (none for the first).
    pub fn new(files: LoomFiles, changed: impl Fn(&str, &[String]) + Send + Sync + 'static) -> Self {
        Self { files: Arc::new(files), revision: Arc::default(), changed: Arc::new(changed), served: Arc::default() }
    }

    /// The loom the app ships, in the language set in the settings (else the first one shipped).
    pub fn shipped(&self) -> Result<Loom, &'static str> {
        (self.files.decode)(default_preset(loom_policy::store().current().language))
    }

    /// Loom `key` as it stands: its last save, else the shipped loom.
    fn current(&self, key: &str) -> Result<Loom, &'static str> {
        (self.files.read)(key)?.map_or_else(|| self.shipped(), Ok)
    }

    /// Loom `key` as the editor opens it, with the version a save must name.
    pub fn open(&self, key: &str) -> Result<(u64, Loom), &'static str> {
        self.revision.read(|| self.current(key))
    }

    /// The shipped loom's command documents: the user's own documents may go, these stay.
    pub fn fixed_docs(&self) -> Vec<String> {
        self.shipped().map(|d| command_docs(&d)).unwrap_or_default()
    }

    /// Stores `data` as loom `key` when its schema holds and `revision` is the version stored, then
    /// serves it to seats when it passes. Answers the new version and, when seats read this save, the
    /// nodes that reach them untranslated.
    pub fn save(&self, key: &str, revision: u64, data: &Loom) -> Result<(u64, Option<Vec<String>>), Refused> {
        data.validate().map_err(Refused::Invalid)?;
        let revision = self.revision.commit(revision, || {
            self.keeps_fixed_docs(key, data)?;
            (self.files.write)(key, data)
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
        let loom = Arc::new(passed(data)?);
        let untranslated = untranslated(&loom);
        let before = self.served.lock().unwrap_or_else(PoisonError::into_inner).insert(key.to_owned(), loom.clone());
        if let Some(before) = before {
            (self.changed)(key, &rebaked(&before, &loom));
        }
        Ok(untranslated)
    }

    fn loom(&self, key: &str) -> Result<Arc<Loom>, &'static str> {
        let mut served = self.served.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(loom) = served.get(key) {
            return Ok(loom.clone());
        }
        // Why it did not pass is the user's to see in the editor, not the seat's.
        let data = self.current(key).map_err(|_| "UNAVAILABLE")?;
        let loom = Arc::new(passed(&data).map_err(|_| "UNAVAILABLE")?);
        served.insert(key.to_owned(), loom.clone());
        Ok(loom)
    }
}

impl SeatLoom for ServedLooms {
    type Text = String;
    type Docs = Vec<String>;
    type Wiring = LoomWiring;

    fn list(&self, preset: &str, role: &str) -> Result<Self::Docs, &'static str> {
        let loom = self.loom(preset)?;
        let docs = read_by(&loom, role).ok_or("UNAVAILABLE")?;
        Ok(docs.into_iter().map(|n| n.path).collect())
    }

    fn read(&self, preset: &str, role: &str, id: &str) -> Result<String, &'static str> {
        let loom = self.loom(preset)?;
        let docs = read_by(&loom, role).ok_or("UNAVAILABLE")?;
        if !docs.iter().any(|n| n.path == id) {
            return Err("UNKNOWN_ID");
        }
        Ok(bake_node(&loom, id).text)
    }

    fn wiring(&self, preset: &str) -> Option<LoomWiring> {
        self.loom(preset).ok().map(|loom| wiring(&loom))
    }
}

/// The ids of the command documents.
fn command_docs(p: &Loom) -> Vec<String> {
    p.commands.keys().cloned().collect()
}

/// `data` as seats read it, when its schema holds and every document bakes with no issue.
fn passed(data: &Loom) -> Result<Loom, &'static str> {
    data.check()?;
    let clean = data.nodes().all(|n| bake_node(data, &n.path).issues.is_empty());
    clean.then(|| data.clone()).ok_or("INVALID")
}

/// The command seats read document `path` of `p` by, when some role's seats read it.
pub(crate) fn read_command(p: &Loom, path: &str) -> Option<String> {
    let read = p.roles().any(|(role, _)| read_by(p, &role).is_some_and(|docs| docs.iter().any(|d| d.path == path)));
    read.then(|| format!("{READ} {path}"))
}

/// What seats of role `key` read: the entry that enters the role, the role, and what each of them
/// reads as its own, and so on, each once. `None` when no role has that key.
fn read_by<'a>(p: &'a Loom, key: &str) -> Option<Vec<Node<'a>>> {
    let rules = graph_rules();
    let role = p.node(key).filter(|n| n.kind == Kind::Role)?;
    let entries = p.edges.iter().filter(|e| e.to == key && rules.link_of(p, e) == Some(Link::Enter)).filter_map(|e| p.node(&e.from));
    let mut read: Vec<Node> = entries.chain([role]).collect();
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

/// The documents of `after` that bake otherwise than in `before`, or are new.
fn rebaked(before: &Loom, after: &Loom) -> Vec<String> {
    after.nodes().filter(|n| before.node(&n.path).is_none() || bake_node(before, &n.path).text != bake_node(after, &n.path).text).map(|n| n.path).collect()
}

/// The nodes with words that bake from their text, when any words of the loom have English.
fn untranslated(p: &Loom) -> Vec<String> {
    let written = |n: &Node| n.words().filter(|(_, w)| !w.text.trim().is_empty()).map(|(_, w)| w.en.as_deref().is_some_and(|en| !en.trim().is_empty())).collect::<Vec<_>>();
    let nodes: Vec<(Node, Vec<bool>)> = p.nodes().map(|n| { let w = written(&n); (n, w) }).collect();
    if !nodes.iter().any(|(_, w)| w.contains(&true)) {
        return Vec::new();
    }
    nodes.into_iter().filter(|(_, w)| w.contains(&false)).map(|(n, _)| n.path).collect()
}
