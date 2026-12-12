mod bundle;
pub use bundle::{ExportPlan, export_bundle, plan_export};
mod external;
pub use external::{External, inspect_files, run_local};
mod project;
mod routing;
mod report;
mod template;
pub use project::{Document, Layout, Layouts, VERSION};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::path::PathBuf;
pub use template::Output;

pub type Templates = std::collections::BTreeMap<&'static str, String>;

pub fn templates() -> Templates {
    let sections = "{{#if references}}\n## Available documents\n{{#each references}}- [{{name}}]({{path}}){{#if description}} · {{description}}{{/if}}\n{{/each}}{{/if}}{{#if links}}\n## Communication\n{{#each links}}- [{{name}}]({{path}}){{#if description}} · {{description}}{{/if}} · Send in {{send}}, receive in {{receive}}.\n{{#each messages}}  - {{action}} {{kind}} {{tag}} · {{language}}{{#if skill}} · [{{skill.name}}]({{skill.path}}){{/if}}\n{{/each}}{{/each}}{{/if}}{{#if models}}\n## Model rules\n{{#each models}}- {{role}} · `{{name}}`{{#if when}}: {{when}}{{/if}}\n{{/each}}{{/if}}{{#if stack}}\n## Instructions\n{{#each stack}}- {{text}}\n{{/each}}{{/if}}";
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
    for kind in ["Skill", "SharedSkill"] {
        templates.insert(kind, templates["Shared"].clone());
    }
    templates.insert("YamlEntry", routing::ENTRY.into());
    templates
}

#[derive(Deserialize, Serialize)]
pub struct Project {
    #[serde(default, rename = "reportDirectory", skip_serializing_if = "Option::is_none")]
    report_directory: Option<PathBuf>,
    nodes: Vec<Node>,
    edges: Vec<Edge>,
    scripts: Vec<Script>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    catalog: Vec<Provider>,
}

#[derive(Deserialize, Serialize)]
struct Provider {
    name: String,
    models: Vec<CatalogModel>,
}

#[derive(Deserialize, Serialize)]
struct CatalogModel {
    name: String,
    #[serde(default)]
    efforts: Vec<Effort>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    when: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct Effort {
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    when: Option<String>,
}

#[derive(Deserialize, Serialize)]
struct Choice {
    provider: String,
    model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    effort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    when: Option<String>,
    /// Unchecked: the note is kept but the model is not offered.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    off: bool,
}

impl Choice {
    fn name(&self) -> String {
        [Some(&self.provider), Some(&self.model), self.effort.as_ref()]
            .into_iter()
            .flatten()
            .filter(|s| !s.is_empty())
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join("/")
    }

    // A note written on the choice wins; otherwise the catalog's note for that effort or model.
    fn when<'a>(&'a self, catalog: &'a [Provider]) -> Option<&'a str> {
        let note = |s: &'a Option<String>| s.as_deref().map(str::trim).filter(|s| !s.is_empty());
        note(&self.when).or_else(|| {
            let model = catalog
                .iter()
                .find(|p| p.name == self.provider)?
                .models
                .iter()
                .find(|m| m.name == self.model)?;
            let effort = self.effort.as_ref().and_then(|e| model.efforts.iter().find(|x| &x.name == e));
            effort.and_then(|e| note(&e.when)).or_else(|| note(&model.when))
        })
    }
}

fn children<'a>(project: &'a Project, host: &'a Node, kind: &'static str) -> impl Iterator<Item = &'a Node> + 'a {
    host.docked.iter().filter_map(move |id| {
        project.nodes.iter().find(|n| &n.id == id && n.kind == kind)
    })
}

fn docked_models<'a>(project: &'a Project, role: &'a Node) -> impl Iterator<Item = &'a Node> + 'a {
    children(project, role, "Model").filter(move |_| role.kind == "Role")
}

fn document_items<'a>(project: &'a Project, node: &'a Node) -> impl Iterator<Item = (&'a Item, Option<&'a str>)> + 'a {
    let mut seen = std::collections::HashSet::new();
    let sources = std::iter::once(node).chain(docked_models(project, node))
        .flat_map(move |host| std::iter::once(host).chain(children(project, host, "Script")));
    sources.flat_map(|source| source.stack.iter().map(move |item| (source,item)))
        .filter_map(move |(source,item)| {
            if let Feature::Script(key) = &item.feature {
                if matches!(node.kind.as_str(), "Model" | "Script") {
                    return None;
                }
                let first = seen.insert((key.as_str(),item.action.as_deref()));
                if !first && source.id != node.id {
                    return None;
                }
            } else if source.id != node.id {
                return None;
            }
            let origin = if source.kind == "Script" { Some(source.id.as_str()) } else { item.origin.as_deref() };
            Some((item,origin))
        })
}

fn role_models(p: &Project, role: &Node) -> Vec<Value> {
    docked_models(p, role)
        .flat_map(|n| n.choices.iter().filter(|c| !c.off).map(move |c| (n,c)))
        .map(|(n,c)| json!({"id":n.id,"role":role.name,"name":c.name(),"provider":c.provider,"model":c.model,
            "effort":c.effort,"when":c.when(&p.catalog)}))
        .collect()
}

#[derive(Deserialize, Serialize)]
struct Node {
    #[serde(default, rename = "promptDefaults", skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    prompt_defaults: std::collections::BTreeMap<String,String>,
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
    /// Child node IDs in display order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    docked: Vec<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    named: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    choices: Vec<Choice>,
}

fn is_skill(kind: &str) -> bool {
    matches!(kind, "Shared" | "Skill" | "SharedSkill")
}

#[derive(Deserialize, Serialize)]
struct Item {
    id: String,
    #[serde(flatten)]
    feature: Feature,
    #[serde(skip_serializing_if = "Option::is_none")]
    action: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    origin: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "kind", content = "value")]
enum Feature {
    Thinking(String),
    ReportLang(String),
    DelegateLang(String),
    ReportType(String),
    Rule(String),
    Script(String),
}

#[derive(Deserialize, Serialize)]
struct ScriptAction {
    id: String,
    name: String,
    #[serde(default)]
    command: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    notes: String,
    flags: String,
    args: String,
}

#[derive(Deserialize, Serialize)]
struct Script {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    actions: Vec<ScriptAction>,
    #[serde(default)]
    reference: bool,
    id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    body: Option<String>,
    path: PathBuf,
}

#[derive(Deserialize, Serialize)]
struct Edge {
    #[serde(rename = "targetPort", skip_serializing_if = "Option::is_none")]
    target_port: Option<u8>,
    #[serde(rename = "sourcePort", default, skip_serializing_if = "Option::is_none")]
    source_port: Option<u8>,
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
    let mut rules = vec![];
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
        let languages = if outgoing {
            routing::languages(node, target, e)
        } else {
            routing::languages(target, node, e)
        };
        let messages = routing::messages(project, e, outgoing, languages, &mut out);
        let (send, receive) = if outgoing { languages } else { (languages.1, languages.0) };
        // Model rules guide whoever hands work to a role; the entry routes, it never assigns.
        let models = if outgoing && node.kind != "Entry" { role_models(project, target) } else { vec![] };
        rules.extend(models.iter().cloned());
        links.push(
            json!({"id":peer,"name":target.name,"path":target.path,"kind":target.kind,
            "description":if outgoing && !e.reference {target.description.as_str()} else {""},
            "messages":messages,"models":models,"outgoing":outgoing,"incoming":!outgoing,"send":send,"receive":receive,
            "request":languages.0,"response":languages.1}),
        );
    }
    for (i, peer) in node.docked.iter().enumerate() {
        match project.nodes.iter().find(|n| n.id == *peer) {
            Some(target) if is_skill(&target.kind) => references.push(
                json!({"id":peer,"name":target.name,"path":target.path,"kind":target.kind,
                "description":target.description,"key":routing::role_key(target)}),
            ),
            Some(_) => {}
            None => out.issue("DOCK", peer, i + 1, 1),
        }
    }
    let mut stack = vec![];
    let report = report::inject(project, node, &mut stack);
    let mut thinking = None;
    let mut script = None;
    for (i, (item, owner)) in document_items(project, node).enumerate() {
        stack.push(match &item.feature {
            Feature::Thinking(lang) => {
                thinking.get_or_insert(lang);
                json!({"kind":"Thinking","value":lang,"text":format!("Think in {lang}.")})
            },
            Feature::DelegateLang(lang) => json!({"kind":"DelegateLang","value":lang,"text":format!("Delegate in {lang}.")}),
            Feature::ReportLang(lang) => json!({"kind":"ReportLang","value":lang,"text":format!("Report in {lang}.")}),
            Feature::ReportType(_) => continue,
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
                let text = if let Some(action_id) = &item.action {
                    let Some(action) = entry.actions.iter().find(|a| &a.id == action_id) else {
                        out.issue("SCRIPT_ACTION", action_id, i+1, 1);
                        continue;
                    };
                    let path = entry.path.to_string_lossy();
                    let quoted = if path.contains(char::is_whitespace) {
                        format!("\"{path}\"")
                    } else {
                        path.into_owned()
                    };
                    let call = [quoted.as_str(), action.command.trim(), action.flags.trim(), action.args.trim()]
                        .into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
                    format!("{}: `{call}` {}", action.name, action.notes).trim_end().to_owned()
                } else {
                    format!("{kind}: `{}`", entry.path.display())
                };
                json!({"id":owner,"kind":kind,"value":entry.path,"path":entry.path,"text":text})
            }
        })
    }
    let mut vars: Value = json!({"id":id,"description":node.description,"key":routing::role_key(node),"references":references,"name":node.name,"kind":node.kind,"path":node.path,
        "reportDirectory":report.directory,"reportExtension":report.extension,
        "reportFile":!report.extension.is_empty(),
        "model":node.model,"thinking":thinking,"script":script,"feature":!stack.is_empty(),
        "links":links,"stack":stack,"models":rules});
    if node.yaml || node.path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("yaml") || ext.eq_ignore_ascii_case("yml")) {
        routing::entry_vars(&mut vars, &mut out);
    }
    out.render(source, &vars);
    out
}

#[cfg(test)]
mod tests;
