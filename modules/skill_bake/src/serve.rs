//! Every loom by its key: as the editor opens and saves it, and as seats read it. A loom never saved
//! is the shipped one in the user's language. Seats read a loom's last save that passed the checks:
//! what each role's seats read of it and how they are wired.
use crate::model::{Node, Project};
use crate::project_file::Invalid;
use crate::wiring::{LoomWiring, wiring};
use crate::{Document, bake_node, default_preset, graph_rules};
use loom_contract::head::READ;
use loom_contract::{SeatDoc, SeatLoom};
use loom_storage_io::Revision;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

/// How looms are kept as files: the app injects `loom_file`'s.
pub struct LoomFiles<E> {
    /// Loom `key` as last saved; `None` when it was never saved.
    pub read: Box<dyn Fn(&str) -> Result<Option<Document>, E> + Send + Sync>,
    /// Stores loom `key`.
    pub write: Box<dyn Fn(&str, &Document) -> Result<(), &'static str> + Send + Sync>,
    /// A shipped `.loom` text, opened.
    pub decode: Box<dyn Fn(&str) -> Result<Document, E> + Send + Sync>,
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
pub struct ServedLooms<E> {
    files: Arc<LoomFiles<E>>,
    /// One version for all looms' files, as the editor holds them.
    revision: Arc<Revision>,
    changed: Arc<Changed>,
    served: Arc<Mutex<HashMap<String, Arc<Project>>>>,
}

impl<E> Clone for ServedLooms<E> {
    fn clone(&self) -> Self {
        Self { files: self.files.clone(), revision: self.revision.clone(), changed: self.changed.clone(), served: self.served.clone() }
    }
}

impl<E: From<&'static str>> ServedLooms<E> {
    /// `changed(key, ids)` hears each newly served save of loom `key`, with the documents it bakes
    /// otherwise than the save served before (none for the first).
    pub fn new(files: LoomFiles<E>, changed: impl Fn(&str, &[String]) + Send + Sync + 'static) -> Self {
        Self { files: Arc::new(files), revision: Arc::default(), changed: Arc::new(changed), served: Arc::default() }
    }

    /// The loom the app ships, in the language set in the settings (else the first one shipped).
    pub fn shipped(&self) -> Result<Document, E> {
        (self.files.decode)(default_preset(loom_policy::store().current().language))
    }

    /// Loom `key` as it stands: its last save, else the shipped loom.
    fn current(&self, key: &str) -> Result<Document, E> {
        (self.files.read)(key)?.map_or_else(|| self.shipped(), Ok)
    }

    /// Loom `key` as the editor opens it, with the version a save must name.
    pub fn open(&self, key: &str) -> Result<(u64, Document), E> {
        self.revision.read(|| self.current(key))
    }

    /// The shipped loom's shared skill documents: the user's own documents may go, these stay.
    pub fn fixed_docs(&self) -> Vec<String> {
        self.shipped().map(|d| shared_docs(&d.project)).unwrap_or_default()
    }

    /// Stores `data` as loom `key` when its schema holds and `revision` is the version stored, then
    /// serves it to seats when it passes. Answers the new version and, when seats read this save, the
    /// nodes that reach them untranslated.
    pub fn save(&self, key: &str, revision: u64, data: &Document) -> Result<(u64, Option<Vec<String>>), Refused> {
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

    /// `Err` when `data` drops a shipped shared document that loom `key`'s last save holds.
    fn keeps_fixed_docs(&self, key: &str, data: &Document) -> Result<(), &'static str> {
        let Ok(Some(before)) = (self.files.read)(key) else { return Ok(()) };
        let kept = shared_docs(&data.project);
        let fixed = self.fixed_docs();
        let dropped = shared_docs(&before.project).into_iter().any(|id| fixed.contains(&id) && !kept.contains(&id));
        if dropped { Err("FIXED_DOC") } else { Ok(()) }
    }

    /// Serves `data` as loom `key` when it passes; seats go on reading the version before when it
    /// does not. Passed: the nodes whose words bake from their text though the loom has English
    /// elsewhere, so the app can say which parts reach agents untranslated.
    pub fn serve(&self, key: &str, data: &Document) -> Result<Vec<String>, &'static str> {
        let project = Arc::new(passed(data)?);
        let untranslated = untranslated(&project);
        let before = self.served.lock().unwrap_or_else(PoisonError::into_inner).insert(key.to_owned(), project.clone());
        if let Some(before) = before {
            (self.changed)(key, &rebaked(&before, &project));
        }
        Ok(untranslated)
    }

    fn project(&self, key: &str) -> Result<Arc<Project>, &'static str> {
        let mut served = self.served.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(project) = served.get(key) {
            return Ok(project.clone());
        }
        // Why it did not pass is the user's to see in the editor, not the seat's.
        let data = self.current(key).map_err(|_| "UNAVAILABLE")?;
        let project = Arc::new(passed(&data).map_err(|_| "UNAVAILABLE")?);
        served.insert(key.to_owned(), project.clone());
        Ok(project)
    }
}

impl<E: From<&'static str> + 'static> SeatLoom for ServedLooms<E> {
    type Text = String;
    type Docs = Vec<SeatDoc<String>>;
    type Wiring = LoomWiring;

    fn list(&self, preset: &str, role: &str) -> Result<Self::Docs, &'static str> {
        let project = self.project(preset)?;
        let docs = read_by(&project, role).ok_or("UNAVAILABLE")?;
        Ok(docs.into_iter().map(|n| SeatDoc { id: n.id.clone(), name: n.title().to_owned() }).collect())
    }

    fn read(&self, preset: &str, role: &str, id: &str) -> Result<String, &'static str> {
        let project = self.project(preset)?;
        let docs = read_by(&project, role).ok_or("UNAVAILABLE")?;
        if !docs.iter().any(|n| n.id == id) {
            return Err("UNKNOWN_ID");
        }
        Ok(bake_node(&project, id).text)
    }

    fn wiring(&self, preset: &str) -> Option<LoomWiring> {
        self.project(preset).ok().map(|project| wiring(&project))
    }
}

/// The ids of the shared skill's documents.
fn shared_docs(p: &Project) -> Vec<String> {
    p.nodes.iter().filter(|n| n.kind == "SharedSkill").flat_map(|n| n.docs.iter().map(|d| d.id.clone())).collect()
}

/// `data` as seats read it, when its schema holds and every document bakes with no issue.
fn passed(data: &Document) -> Result<Project, &'static str> {
    data.check()?;
    let project = data.project.expanded();
    let rules = graph_rules();
    let clean = project.nodes.iter().filter(|n| rules.is_document(&n.kind)).all(|n| bake_node(&project, &n.id).issues.is_empty());
    clean.then_some(project).ok_or("INVALID")
}

/// The command seats read document `id` of `p` (expanded) by, when some role's seats read it.
pub(crate) fn read_command(p: &Project, id: &str) -> Option<String> {
    let read = p.nodes.iter().filter(|n| n.kind == "Role").any(|role| read_by(p, role.role_key()).is_some_and(|docs| docs.iter().any(|d| d.id == id)));
    read.then(|| format!("{READ} {id}"))
}

/// What seats of role `key` read: each entry that references the role, the role, and the documents
/// stacked under them and under those, each once. `None` when no role has that key.
fn read_by<'a>(p: &'a Project, key: &str) -> Option<Vec<&'a Node>> {
    let rules = graph_rules();
    let role = p.nodes.iter().find(|n| n.kind == "Role" && n.role_key() == key)?;
    let entries = p.edges.iter().filter(|e| e.to == role.id && rules.references(p, e)).filter_map(|e| p.node(&e.from));
    let mut read: Vec<&Node> = Vec::new();
    let add = |n: &'a Node, read: &mut Vec<&'a Node>| {
        if rules.is_document(&n.kind) && !read.iter().any(|r| r.id == n.id) {
            read.push(n);
        }
    };
    for host in entries.chain([role]) {
        add(host, &mut read);
        for child in host.docked.iter().filter_map(|id| p.node(id)) {
            add(child, &mut read);
            for doc in child.docked.iter().filter_map(|id| p.node(id)) {
                add(doc, &mut read);
            }
        }
    }
    Some(read)
}

/// The documents of `after` that bake otherwise than in `before`, or are new.
fn rebaked(before: &Project, after: &Project) -> Vec<String> {
    let rules = graph_rules();
    after
        .nodes
        .iter()
        .filter(|n| rules.is_document(&n.kind))
        .filter(|n| before.node(&n.id).is_none() || bake_node(before, &n.id).text != bake_node(after, &n.id).text)
        .map(|n| n.id.clone())
        .collect()
}

/// The nodes with words that bake from their text, when any words of the loom have English.
fn untranslated(p: &Project) -> Vec<String> {
    let written = |n: &Node| n.words().filter(|(_, w)| !w.text.trim().is_empty()).map(|(_, w)| w.en.as_deref().is_some_and(|en| !en.trim().is_empty())).collect::<Vec<_>>();
    let nodes: Vec<(&Node, Vec<bool>)> = p.nodes.iter().map(|n| (n, written(n))).collect();
    if !nodes.iter().any(|(_, w)| w.contains(&true)) {
        return Vec::new();
    }
    nodes.into_iter().filter(|(_, w)| w.contains(&false)).map(|(n, _)| n.id.clone()).collect()
}
