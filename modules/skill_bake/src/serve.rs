//! The looms seats read: per loom, its last save that passed the checks, what each role's seats
//! read of it and how they are wired. A loom no save has passed yet is read from its source once,
//! and served if it passes.
use crate::model::{Node, Project};
use crate::wiring::{LoomWiring, wiring};
use crate::{Document, bake_node, graph_rules};
use loom_contract::{SeatDoc, SeatLoom};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};

type Load = dyn Fn(&str) -> Option<Document> + Send + Sync;
type Changed = dyn Fn(&str, &[String]) + Send + Sync;

/// Every loom served to seats, by its key.
#[derive(Clone)]
pub struct ServedLooms {
    load: Arc<Load>,
    changed: Arc<Changed>,
    served: Arc<Mutex<HashMap<String, Arc<Project>>>>,
}

impl ServedLooms {
    /// `load(key)` reads loom `key` as last saved, for a loom no save has passed in this run.
    /// `changed(key, ids)` hears the documents a newly served save of loom `key` bakes otherwise.
    pub fn new(load: impl Fn(&str) -> Option<Document> + Send + Sync + 'static, changed: impl Fn(&str, &[String]) + Send + Sync + 'static) -> Self {
        Self { load: Arc::new(load), changed: Arc::new(changed), served: Arc::default() }
    }

    /// Serves `data` as loom `key` when it passes; seats go on reading the version before when it
    /// does not. Passed: the nodes whose words bake from their text though the loom has English
    /// elsewhere, so the app can say which parts reach agents untranslated.
    pub fn serve(&self, key: &str, data: &Document) -> Result<Vec<String>, &'static str> {
        let project = Arc::new(passed(data)?);
        let untranslated = untranslated(&project);
        let before = self.served.lock().unwrap_or_else(PoisonError::into_inner).insert(key.to_owned(), project.clone());
        let changed = before.map(|before| rebaked(&before, &project)).unwrap_or_default();
        if !changed.is_empty() {
            (self.changed)(key, &changed);
        }
        Ok(untranslated)
    }

    fn project(&self, key: &str) -> Result<Arc<Project>, &'static str> {
        let mut served = self.served.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(project) = served.get(key) {
            return Ok(project.clone());
        }
        // Why it did not pass is the user's to see in the editor, not the seat's.
        let data = (self.load)(key).ok_or("UNAVAILABLE")?;
        let project = Arc::new(passed(&data).map_err(|_| "UNAVAILABLE")?);
        served.insert(key.to_owned(), project.clone());
        Ok(project)
    }
}

impl SeatLoom for ServedLooms {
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

/// `data` as seats read it, when its schema holds and every document bakes with no issue.
fn passed(data: &Document) -> Result<Project, &'static str> {
    data.check()?;
    let project = data.project.expanded();
    let rules = graph_rules();
    let clean = project.nodes.iter().filter(|n| rules.is_document(&n.kind)).all(|n| bake_node(&project, &n.id).issues.is_empty());
    clean.then_some(project).ok_or("INVALID")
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
