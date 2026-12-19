//! How a `.loom` file writes a document: three sections read top to bottom. `definitions` says which nodes
//! exist and where each free one sits, `edges` what joins them and what is stacked on what, and `nodes`
//! what each holds. The editor and the bake work on [`Document`]; this is only its text form.
use crate::model::{Edge, Node, Project, Script, Words};
use crate::project_file::{Document, Invalid, Point};
use serde::de::{MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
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
    /// Scripts the nodes' stacks run, shared by the whole project.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    scripts: Vec<Script>,
}

/// A node that exists: what it is called and, when it stands free, where it sits. A stacked node sits
/// on its host, so it has no place of its own.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Definition {
    id: String,
    kind: String,
    #[serde(default, skip_serializing_if = "Words::is_empty")]
    name: Words,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    y: Option<f64>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Edges {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    links: Vec<Edge>,
    /// Each host's list of what stacks on it, in the order it stacks; a shared node is listed under each
    /// of its hosts.
    #[serde(default, skip_serializing_if = "Keyed::is_empty")]
    stacked: Keyed<Vec<Slot>>,
}

impl Edges {
    fn is_empty(&self) -> bool {
        self.links.is_empty() && self.stacked.is_empty()
    }
}

/// One place in a host's stack: a node by its id, or the shared skill with the documents this host reads.
#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum Slot {
    Node(String),
    Shared(Shared),
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Shared {
    sharedskill: Vec<String>,
}

/// What a node holds: its own fields as the editor sends them, less those `definitions` and `edges`
/// write, with every empty one left out.
type Body = Map<String, Value>;

/// A node's fields its definition or the edges hold, never its body.
const HEAD: [&str; 5] = ["id", "kind", "name", "docked", "picks"];
/// The kind every shared skill document has, so the file leaves it out.
const DOC_KIND: &str = "SharedSkill";

fn empty(v: &Value) -> bool {
    match v {
        Value::Null => true,
        Value::Bool(b) => !b,
        Value::Number(_) => false,
        Value::String(s) => s.is_empty(),
        Value::Array(a) => a.is_empty(),
        Value::Object(o) => o.is_empty(),
    }
}

fn body(node: &Node) -> Body {
    let Ok(Value::Object(mut fields)) = serde_json::to_value(node) else { return Body::new() };
    fields.retain(|k, v| !HEAD.contains(&k.as_str()) && !empty(v));
    // A shared skill document keeps its id and its words; its kind is always the same.
    if let Some(Value::Array(docs)) = fields.get_mut("docs") {
        for doc in docs.iter_mut().filter_map(Value::as_object_mut) {
            doc.retain(|k, v| k == "id" || (k != "kind" && !empty(v)));
        }
    }
    fields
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
        let shared = p.nodes.iter().find(|n| n.kind == "SharedSkill").map(|n| n.id.as_str());
        let on_host: HashSet<&str> = p.nodes.iter().flat_map(|n| n.docked.iter().map(String::as_str)).collect();
        let stacked = Keyed(
            p.nodes
                .iter()
                .filter(|host| !host.docked.is_empty())
                .map(|host| {
                    let slots = host.docked.iter().map(|id| match Some(id.as_str()) == shared {
                        true => Slot::Shared(Shared { sharedskill: host.picks.clone() }),
                        false => Slot::Node(id.clone()),
                    });
                    (host.id.clone(), slots.collect())
                })
                .collect(),
        );
        let definitions = p
            .nodes
            .iter()
            .map(|n| {
                let at = doc.positions.get(&n.id).filter(|_| !on_host.contains(n.id.as_str()));
                Definition { id: n.id.clone(), kind: n.kind.clone(), name: n.name.clone(), x: at.map(|a| a.x), y: at.map(|a| a.y) }
            })
            .collect();
        LoomFile {
            serial: doc.serial,
            message_directory: p.message_directory.clone(),
            definitions,
            edges: Edges { links: p.edges.clone(), stacked },
            nodes: Keyed(p.nodes.iter().map(|n| (n.id.clone(), body(n))).filter(|(_, b)| !b.is_empty()).collect()),
            scripts: p.scripts.clone(),
        }
    }
}

impl LoomFile {
    /// The document the sections describe. A body or a stack for a node no definition names, a place for
    /// a stacked node, or a body field that is not a node's breaks it.
    pub fn into_document(self) -> Result<Document, Invalid> {
        let mut bodies = self.nodes.into_map().map_err(|id| invalid("ID", id))?;
        let shared = self.definitions.iter().find(|d| d.kind == "SharedSkill").map(|d| d.id.clone());
        let on_host: HashSet<String> = self
            .edges
            .stacked
            .0
            .iter()
            .flat_map(|(_, slots)| slots)
            .filter_map(|slot| match slot {
                Slot::Node(id) => Some(id.clone()),
                Slot::Shared(_) => shared.clone(),
            })
            .collect();
        let mut positions = std::collections::BTreeMap::new();
        let mut nodes = Vec::with_capacity(self.definitions.len());
        for d in self.definitions {
            match (d.x, d.y) {
                (Some(x), Some(y)) if !on_host.contains(&d.id) => {
                    positions.insert(d.id.clone(), Point { x, y });
                }
                (None, None) => {}
                _ => return Err(invalid("FORMAT", d.id)),
            }
            let mut fields = bodies.remove(&d.id).unwrap_or_default();
            if let Some(field) = fields.keys().find(|k| HEAD.contains(&k.as_str())) {
                return Err(invalid("FORMAT", format!("{} · {field}", d.id)));
            }
            if let Some(Value::Array(docs)) = fields.get_mut("docs") {
                for doc in docs.iter_mut().filter_map(Value::as_object_mut) {
                    if doc.insert("kind".into(), DOC_KIND.into()).is_some() {
                        return Err(invalid("FORMAT", format!("{} · kind", d.id)));
                    }
                }
            }
            fields.insert("name".into(), serde_json::to_value(&d.name).map_err(|_| invalid("FORMAT", d.id.as_str()))?);
            fields.insert("kind".into(), d.kind.into());
            fields.insert("id".into(), d.id.clone().into());
            nodes.push(serde_json::from_value::<Node>(Value::Object(fields)).map_err(|_| invalid("FORMAT", d.id))?);
        }
        if let Some(id) = bodies.into_keys().next() {
            return Err(invalid("REFERENCE", id));
        }
        for (host_id, slots) in self.edges.stacked.into_map().map_err(|id| invalid("ID", id))? {
            let Some(host) = nodes.iter_mut().find(|n| n.id == host_id) else {
                return Err(invalid("REFERENCE", host_id));
            };
            for slot in slots {
                match slot {
                    // The shared skill stacks only with the documents its host reads.
                    Slot::Node(id) if Some(&id) == shared.as_ref() => return Err(invalid("FORMAT", format!("{host_id} · {id}"))),
                    Slot::Node(id) => host.docked.push(id),
                    Slot::Shared(Shared { sharedskill }) => {
                        let Some(id) = &shared else { return Err(invalid("REFERENCE", host_id)) };
                        host.docked.push(id.clone());
                        host.picks = sharedskill;
                    }
                }
            }
        }
        let project = Project {
            message_directory: self.message_directory,
            nodes,
            edges: self.edges.links,
            scripts: self.scripts,
        };
        Ok(Document { project, positions, serial: self.serial })
    }
}
