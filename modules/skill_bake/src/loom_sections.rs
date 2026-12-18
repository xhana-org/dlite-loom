//! How a `.loom` file writes a document: four sections read top to bottom. `definitions` says which nodes
//! exist, `edges` what joins them and what is stacked on what, `nodes` what each holds and `layout` where
//! each sits. The editor and the bake work on [`Document`]; this is only its text form.
use crate::model::{Block, Choice, Edge, Item, Node, Project, Provider, Script, Words};
use crate::project_file::{Document, Invalid, Point};
use serde::de::{MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::HashMap;
use std::marker::PhantomData;
use std::path::PathBuf;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct LoomFile {
    /// The highest number an id has taken, so a new node never reuses one.
    serial: u64,
    #[serde(rename = "messageDirectory", default, skip_serializing_if = "Option::is_none")]
    message_directory: Option<PathBuf>,
    definitions: Vec<Definition>,
    #[serde(default, skip_serializing_if = "Edges::is_empty")]
    edges: Edges,
    #[serde(default, skip_serializing_if = "Keyed::is_empty")]
    nodes: Keyed<Body>,
    #[serde(default, skip_serializing_if = "Keyed::is_empty")]
    layout: Keyed<Point>,
    /// Scripts the nodes' stacks run, shared by the whole project.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    scripts: Vec<Script>,
    /// Every model a model node may offer.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    catalog: Vec<Provider>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Definition {
    id: String,
    kind: String,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    name: Words,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Edges {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    links: Vec<Edge>,
    /// Each stacked node once, from its own side; nodes on one host stack in the order listed.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    stacked: Vec<Stacked>,
}

impl Edges {
    fn is_empty(&self) -> bool {
        self.links.is_empty() && self.stacked.is_empty()
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Stacked {
    node: String,
    host: String,
}

/// What a node holds besides its definition and its place.
#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Body {
    #[serde(default, skip_serializing_if = "String::is_empty")]
    key: String,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    description: Words,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    yaml: bool,
    #[serde(default, skip_serializing_if = "no_path")]
    path: PathBuf,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    model: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    blocks: Vec<Block>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    stack: Vec<Item>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    choices: Vec<Choice>,
    #[serde(rename = "peerRoundTrips", default, skip_serializing_if = "Option::is_none")]
    peer_round_trips: Option<u8>,
    #[serde(rename = "notifyDone", default, skip_serializing_if = "std::ops::Not::not")]
    notify_done: bool,
}

fn no_path(path: &PathBuf) -> bool {
    path.as_os_str().is_empty()
}

impl Body {
    fn is_empty(&self) -> bool {
        self.key.is_empty()
            && self.description.is_empty()
            && !self.yaml
            && no_path(&self.path)
            && self.model.is_empty()
            && self.blocks.is_empty()
            && self.stack.is_empty()
            && self.choices.is_empty()
            && self.peer_round_trips.is_none()
            && !self.notify_done
    }
}

/// A map written and read in its own order, keyed by node id.
struct Keyed<T>(Vec<(String, T)>);

impl<T> Default for Keyed<T> {
    fn default() -> Self {
        Self(Vec::new())
    }
}

impl<T> Keyed<T> {
    fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// The entries by id; `None` when an id is written twice.
    fn into_map(self) -> Result<HashMap<String, T>, String> {
        let mut map = HashMap::with_capacity(self.0.len());
        for (id, value) in self.0 {
            if map.contains_key(&id) {
                return Err(id);
            }
            map.insert(id, value);
        }
        Ok(map)
    }
}

impl<T: Serialize> Serialize for Keyed<T> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut map = s.serialize_map(Some(self.0.len()))?;
        for (k, v) in &self.0 {
            map.serialize_entry(k, v)?;
        }
        map.end()
    }
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Keyed<T> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Entries<T>(PhantomData<T>);
        impl<'de, T: Deserialize<'de>> Visitor<'de> for Entries<T> {
            type Value = Keyed<T>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a map keyed by node id")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut m: A) -> Result<Self::Value, A::Error> {
                let mut entries = Vec::new();
                while let Some(entry) = m.next_entry()? {
                    entries.push(entry);
                }
                Ok(Keyed(entries))
            }
        }
        d.deserialize_map(Entries(PhantomData))
    }
}

fn invalid(code: &'static str, at: impl Into<String>) -> Invalid {
    Invalid { code, at: at.into() }
}

impl From<&Document> for LoomFile {
    fn from(doc: &Document) -> Self {
        let p = &doc.project;
        let ids = || p.nodes.iter().map(|n| &n.id);
        LoomFile {
            serial: doc.serial,
            message_directory: p.message_directory.clone(),
            definitions: p.nodes.iter().map(|n| Definition { id: n.id.clone(), kind: n.kind.clone(), name: n.name.clone() }).collect(),
            edges: Edges {
                links: p.edges.clone(),
                stacked: p
                    .nodes
                    .iter()
                    .flat_map(|host| host.docked.iter().map(|child| Stacked { node: child.clone(), host: host.id.clone() }))
                    .collect(),
            },
            nodes: Keyed(
                p.nodes
                    .iter()
                    .map(|n| {
                        let body = Body {
                            key: n.key.clone(),
                            description: n.description.clone(),
                            yaml: n.yaml,
                            path: n.path.clone(),
                            model: n.model.clone(),
                            blocks: n.blocks.clone(),
                            stack: n.stack.clone(),
                            choices: n.choices.clone(),
                            peer_round_trips: n.peer_round_trips,
                            notify_done: n.notify_done,
                        };
                        (n.id.clone(), body)
                    })
                    .filter(|(_, body)| !body.is_empty())
                    .collect(),
            ),
            layout: Keyed(ids().filter_map(|id| Some((id.clone(), doc.positions.get(id)?.clone()))).collect()),
            scripts: p.scripts.clone(),
            catalog: p.catalog.clone(),
        }
    }
}

impl LoomFile {
    /// The document the sections describe. A body, a stack or a place for a node no definition names breaks it.
    pub fn into_document(self) -> Result<Document, Invalid> {
        let mut bodies = self.nodes.into_map().map_err(|id| invalid("ID", id))?;
        let positions = self.layout.into_map().map_err(|id| invalid("ID", id))?;
        let mut nodes: Vec<Node> = self
            .definitions
            .into_iter()
            .map(|d| {
                let b = bodies.remove(&d.id).unwrap_or_default();
                Node {
                    id: d.id,
                    kind: d.kind,
                    name: d.name,
                    key: b.key,
                    description: b.description,
                    yaml: b.yaml,
                    path: b.path,
                    model: b.model,
                    blocks: b.blocks,
                    stack: b.stack,
                    docked: Vec::new(),
                    choices: b.choices,
                    peer_round_trips: b.peer_round_trips,
                    notify_done: b.notify_done,
                }
            })
            .collect();
        if let Some(id) = bodies.into_keys().next() {
            return Err(invalid("REFERENCE", id));
        }
        for s in self.edges.stacked {
            let Some(host) = nodes.iter_mut().find(|n| n.id == s.host) else {
                return Err(invalid("REFERENCE", format!("{} · {}", s.host, s.node)));
            };
            host.docked.push(s.node);
        }
        let project = Project {
            message_directory: self.message_directory,
            nodes,
            edges: self.edges.links,
            scripts: self.scripts,
            catalog: self.catalog,
        };
        Ok(Document { project, positions: positions.into_iter().collect(), serial: self.serial })
    }
}
