mod project;
mod template;
pub use project::{Document, VERSION};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::PathBuf;
pub use template::Output;

pub type Templates = std::collections::BTreeMap<&'static str, String>;

pub fn templates() -> Templates {
    let sections = "{{#if links}}\n## Communication\n{{#each links}}- [{{name}}]({{path}}) · Send in {{send}}, receive in {{receive}}.\n{{/each}}{{/if}}{{#if stack}}\n## Instructions\n{{#each stack}}- {{text}}\n{{/each}}{{/if}}";
    [
        (
            "Entry",
            "# {{name}}\n\nRoute each task to the appropriate role.\n",
        ),
        (
            "Role",
            "# {{name}}\n\nReview the draft and report concrete changes.\n",
        ),
        ("Agent", "# {{name}}\n\nModel: `{{model}}`\n"),
        (
            "Shared",
            "# {{name}}\n\nKeep source citations with each finding.\n",
        ),
    ]
    .into_iter()
    .map(|(kind, body)| (kind, format!("{body}{sections}")))
    .collect()
}

#[derive(Deserialize, Serialize)]
pub struct Project {
    nodes: Vec<Node>,
    edges: Vec<Edge>,
    scripts: Vec<Script>,
}

#[derive(Deserialize, Serialize)]
struct Node {
    id: String,
    kind: String,
    name: String,
    path: PathBuf,
    model: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    stack: Vec<Item>,
}

#[derive(Deserialize, Serialize)]
struct Item {
    id: String,
    #[serde(flatten)]
    feature: Feature,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", content = "value")]
enum Feature {
    Thinking(String),
    Rule(String),
    Script(String),
}

#[derive(Deserialize, Serialize)]
struct Script {
    id: String,
    path: PathBuf,
}

#[derive(Deserialize, Serialize)]
struct Edge {
    id: String,
    from: String,
    to: String,
    request: String,
    response: String,
}

pub fn bake(project: &Project, id: &str) -> Output {
    let mut out = Output::default();
    let Some(node) = project.nodes.iter().find(|n| n.id == id) else {
        out.issue("NODE", id, 1, 1);
        return out;
    };
    let defaults = templates();
    let Some(source) = node
        .body
        .as_deref()
        .or_else(|| defaults.get(node.kind.as_str()).map(String::as_str))
    else {
        out.issue("TEMPLATE", &node.kind, 1, 1);
        return out;
    };
    let mut links = vec![];
    for (i, e) in project.edges.iter().enumerate() {
        let outgoing = e.from == id;
        if !outgoing && e.to != id {
            continue;
        }
        let peer = if outgoing { &e.to } else { &e.from };
        let Some(target) = project.nodes.iter().find(|n| n.id == *peer) else {
            out.issue("EDGE", peer, i + 1, 1);
            continue;
        };
        let (send, receive) = if outgoing {
            (&e.request, &e.response)
        } else {
            (&e.response, &e.request)
        };
        links.push(
            json!({"id":peer,"name":target.name,"path":target.path,"kind":target.kind,
            "outgoing":outgoing,"incoming":!outgoing,"send":send,"receive":receive,
            "request":e.request,"response":e.response}),
        );
    }
    let mut stack = vec![];
    let mut thinking = None;
    let mut script = None;
    for (i, item) in node.stack.iter().enumerate() {
        stack.push(match &item.feature {
            Feature::Thinking(lang) => {
                thinking.get_or_insert(lang);
                json!({"kind":"Thinking","value":lang,"text":format!("Think in {lang}.")})
            },
            Feature::Rule(text) => json!({"kind":"Rule","value":text,"text":text}),
            Feature::Script(key) => {
                let Some(entry) = project.scripts.iter().find(|s| s.id == *key) else {
                    out.issue("SCRIPT",key,i+1,1);
                    continue;
                };
                script.get_or_insert(&entry.path);
                json!({"kind":"Script","value":entry.path,"path":entry.path,"text":format!("Script: `{}`",entry.path.display())})
            }
        })
    }
    let vars: Value = json!({"id":id,"name":node.name,"kind":node.kind,"path":node.path,
        "model":node.model,"thinking":thinking,"script":script,"feature":!stack.is_empty(),
        "links":links,"stack":stack});
    out.render(source, &vars);
    out
}

#[cfg(test)]
mod tests;
