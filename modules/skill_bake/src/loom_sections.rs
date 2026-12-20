//! How a `.loom` file writes a document: sections read top to bottom. `definitions` says which nodes
//! exist: each free one with where it sits, and under it what is stacked on it. `edges` says what joins
//! the free ones, `nodes` what each holds, and `commands` the documents command nodes pick from. The
//! editor and the bake work on [`Document`]; this is only its text form.
use crate::model::{Edge, Node, Project, Script};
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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    edges: Vec<Edge>,
    #[serde(default, skip_serializing_if = "Keyed::is_empty")]
    nodes: Keyed<Body>,
    /// The command documents command nodes pick from, each by its id with its words.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    commands: Vec<Body>,
    /// Scripts the nodes' stacks run, shared by the whole project.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    scripts: Vec<Script>,
}

/// A node that exists: its id, which is its name; when it stands free, where it sits; and what is
/// stacked on it, in the order it stacks. A stacked node is defined under its host, so it has no place
/// of its own.
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Definition {
    id: String,
    kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    x: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    y: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    stacked: Vec<Stacked>,
}

/// One place in a host's stack: a node defined there, or, for a node shared by several hosts (a docs
/// node, a script), its id where it was defined before.
#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum Stacked {
    Again(String),
    Here(Definition),
}

/// What a node holds: its own fields as the editor sends them, less those `definitions` writes, with
/// every empty one left out.
type Body = Map<String, Value>;

/// A node's fields its definition holds, never its body.
const HEAD: [&str; 3] = ["id", "kind", "docked"];
/// The kind every command document has, so the file leaves it out.
const DOC_KIND: &str = "Command";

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
    fields
}

/// A command document keeps its id and its words; its kind is always the same.
fn doc_body(doc: &Node) -> Body {
    let Ok(Value::Object(mut fields)) = serde_json::to_value(doc) else { return Body::new() };
    fields.retain(|k, v| k == "id" || (k != "kind" && !empty(v)));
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
        let on_host: HashSet<&str> = p.nodes.iter().flat_map(|n| n.docked.iter().map(String::as_str)).collect();
        // Free nodes in the project's order, each followed by what stacks on it; a shared node is defined
        // where it first stacks and named by its id after. The bodies follow the same order.
        let mut order = Vec::with_capacity(p.nodes.len());
        let definitions = p
            .nodes
            .iter()
            .filter(|n| !on_host.contains(n.id.as_str()))
            .map(|n| {
                let at = doc.positions.get(&n.id);
                let mut d = define(p, n, &mut order);
                (d.x, d.y) = (at.map(|a| a.x), at.map(|a| a.y));
                d
            })
            .collect();
        LoomFile {
            serial: doc.serial,
            message_directory: p.message_directory.clone(),
            definitions,
            edges: p.edges.clone(),
            nodes: Keyed(order.iter().map(|n: &&Node| (n.id.clone(), body(n))).filter(|(_, b)| !b.is_empty()).collect()),
            commands: p.commands.iter().map(doc_body).collect(),
            scripts: p.scripts.clone(),
        }
    }
}

/// `n`'s definition with what stacks on it, every node it defines added to `order`.
fn define<'a>(p: &'a Project, n: &'a Node, order: &mut Vec<&'a Node>) -> Definition {
    order.push(n);
    let mut stacked = Vec::with_capacity(n.docked.len());
    for id in &n.docked {
        match p.node(id) {
            Some(child) if !order.iter().any(|o| o.id == child.id) => stacked.push(Stacked::Here(define(p, child, order))),
            _ => stacked.push(Stacked::Again(id.clone())),
        }
    }
    Definition { id: n.id.clone(), kind: n.kind.clone(), x: None, y: None, stacked }
}

impl LoomFile {
    /// The document the sections describe. A body for a node no definition names, a place for a stacked
    /// node, a stacked id naming no node defined before it or a node that is not shared, or a body field
    /// that is not a node's breaks it.
    pub fn into_document(self) -> Result<Document, Invalid> {
        let mut bodies = self.nodes.into_map().map_err(|id| invalid("ID", id))?;
        let mut positions = std::collections::BTreeMap::new();
        let mut nodes = Vec::with_capacity(self.definitions.len());
        for d in self.definitions {
            match (d.x, d.y) {
                (Some(x), Some(y)) => {
                    positions.insert(d.id.clone(), Point { x, y });
                }
                (None, None) => {}
                _ => return Err(invalid("FORMAT", d.id)),
            }
            read(d, &mut bodies, &mut nodes)?;
        }
        if let Some(id) = bodies.into_keys().next() {
            return Err(invalid("REFERENCE", id));
        }
        let mut commands = Vec::with_capacity(self.commands.len());
        for mut fields in self.commands {
            let at = fields.get("id").and_then(Value::as_str).unwrap_or_default().to_owned();
            if fields.insert("kind".into(), DOC_KIND.into()).is_some() {
                return Err(invalid("FORMAT", format!("{at} · kind")));
            }
            commands.push(serde_json::from_value::<Node>(Value::Object(fields)).map_err(|_| invalid("FORMAT", at))?);
        }
        let project = Project {
            message_directory: self.message_directory,
            nodes,
            edges: self.edges,
            scripts: self.scripts,
            commands,
        };
        Ok(Document { project, positions, serial: self.serial })
    }
}

/// Adds the node `d` defines to `nodes`, then what stacks on it, and gives it its `docked` list.
fn read(d: Definition, bodies: &mut HashMap<String, Body>, nodes: &mut Vec<Node>) -> Result<(), Invalid> {
    let mut fields = bodies.remove(&d.id).unwrap_or_default();
    if let Some(field) = fields.keys().find(|k| HEAD.contains(&k.as_str())) {
        return Err(invalid("FORMAT", format!("{} · {field}", d.id)));
    }
    fields.insert("kind".into(), d.kind.into());
    fields.insert("id".into(), d.id.clone().into());
    let at = nodes.len();
    nodes.push(serde_json::from_value::<Node>(Value::Object(fields)).map_err(|_| invalid("FORMAT", d.id.as_str()))?);
    let mut docked = Vec::with_capacity(d.stacked.len());
    for slot in d.stacked {
        match slot {
            Stacked::Here(child) => {
                // A stacked node sits on its host: it has no place of its own.
                if child.x.is_some() || child.y.is_some() {
                    return Err(invalid("FORMAT", format!("{} · {}", d.id, child.id)));
                }
                docked.push(child.id.clone());
                read(child, bodies, nodes)?;
            }
            // Only a node several hosts share is named again, and only once it is defined.
            Stacked::Again(id) => match nodes.iter().find(|n| n.id == id) {
                Some(n) if crate::graph_rules().is_shared(&n.kind) => docked.push(id),
                Some(_) => return Err(invalid("FORMAT", format!("{} · {id}", d.id))),
                None => return Err(invalid("REFERENCE", format!("{} · {id}", d.id))),
            },
        }
    }
    nodes[at].docked = docked;
    Ok(())
}
