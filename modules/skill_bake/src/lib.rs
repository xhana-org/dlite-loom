mod bundle;
pub use bundle::{ExportPlan, export_bundle, plan_export};
mod external;
pub use external::{External, inspect_files};
mod project;
mod routing;
mod template;
pub use project::{Document, VERSION};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::PathBuf;
pub use template::Output;

pub type Templates = std::collections::BTreeMap<&'static str, String>;

pub fn templates() -> Templates {
    let sections = "{{#if references}}\n## Available documents\n{{#each references}}- [{{name}}]({{path}}){{#if description}} · {{description}}{{/if}}\n{{/each}}{{/if}}{{#if links}}\n## Communication\n{{#each links}}- [{{name}}]({{path}}) · Send in {{send}}, receive in {{receive}}.\n{{#each messages}}  - {{action}} {{kind}} {{tag}} · {{language}}{{#if skill}} · [{{skill.name}}]({{skill.path}}){{/if}}\n{{/each}}{{/each}}{{/if}}{{#if stack}}\n## Instructions\n{{#each stack}}- {{text}}\n{{/each}}{{/if}}";
    let mut templates: Templates = [
        (
            "Entry",
            "# {{name}}\n\nRoute each task to the appropriate role.\n",
        ),
        (
            "Role",
            "# {{name}}\n\n{{#if description}}{{description}}{{/if}}\n",
        ),
        ("Agent", "# {{name}}\n\nModel: `{{model}}`\n"),
        (
            "Shared",
            "# {{name}}\n\n{{#if description}}{{description}}{{/if}}\n",
        ),
    ]
    .into_iter()
    .map(|(kind, body)| (kind, format!("{body}{sections}")))
    .collect();
    templates.insert("YamlEntry", routing::ENTRY.into());
    templates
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
    #[serde(default)]
    key: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    yaml: bool,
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
    #[serde(default)]
    reference: bool,
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    path: PathBuf,
}

#[derive(Deserialize, Serialize)]
struct Edge {
    id: String,
    from: String,
    to: String,
    request: String,
    response: String,
    #[serde(default)]
    reference: bool,
    #[serde(default = "enabled")]
    communicate: bool,
    #[serde(default)]
    messages: Vec<Message>,
}

fn enabled() -> bool {
    true
}

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Direction {
    Request,
    Response,
}

#[derive(Deserialize, Serialize)]
struct Message {
    id: String,
    direction: Direction,
    kind: String,
    tag: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    skill: Option<String>,
}

pub fn bake(project: &Project, id: &str) -> Output {
    let mut out = Output::default();
    let Some(node) = project.nodes.iter().find(|n| n.id == id) else {
        out.issue("NODE", id, 1, 1);
        return out;
    };
    let defaults = templates();
    let Some(source) = node.body.as_deref().or_else(|| {
        defaults
            .get(if node.yaml {
                "YamlEntry"
            } else {
                node.kind.as_str()
            })
            .map(String::as_str)
    }) else {
        out.issue("TEMPLATE", &node.kind, 1, 1);
        return out;
    };
    let mut links = vec![];
    let mut references = vec![];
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
        if outgoing && e.reference {
            references.push(
                json!({"id":peer,"name":target.name,"path":target.path,"kind":target.kind,
                "description":target.description,"key":routing::role_key(target)}),
            );
        }
        if !e.communicate {
            continue;
        }
        let messages = routing::messages(project, e, outgoing, &mut out);
        let (send, receive) = if outgoing {
            (&e.request, &e.response)
        } else {
            (&e.response, &e.request)
        };
        links.push(
            json!({"id":peer,"name":target.name,"path":target.path,"kind":target.kind,
            "messages":messages,"outgoing":outgoing,"incoming":!outgoing,"send":send,"receive":receive,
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
                if entry.path.as_os_str().to_string_lossy().trim().is_empty(){
                    out.issue("SCRIPT_PATH",key,i+1,1);
                    continue;
                }
                let kind = if entry.reference {
                    "Reference"
                } else {
                    script.get_or_insert(&entry.path);
                    "Script"
                };
                json!({"kind":kind,"value":entry.path,"path":entry.path,"text":format!("{kind}: `{}`",entry.path.display())})
            }
        })
    }
    let mut vars: Value = json!({"id":id,"description":node.description,"key":routing::role_key(node),"references":references,"name":node.name,"kind":node.kind,"path":node.path,
        "model":node.model,"thinking":thinking,"script":script,"feature":!stack.is_empty(),
        "links":links,"stack":stack});
    if node.yaml {
        routing::entry_vars(&mut vars, &mut out);
    }
    out.render(source, &vars);
    out
}

#[cfg(test)]
mod tests;
