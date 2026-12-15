mod agent_docs;
pub use agent_docs::point_agent_docs;
mod bundle;
pub use bundle::{ExportPlan, export_bundle, plan_export, publish_entries};
mod external;
pub use external::{External, inspect_files, run_local};
mod graph;
pub use graph::{GraphRules, graph_rules};
mod project;
mod report;
mod routing;
mod seed;
mod template;
pub use project::{Document, Layout, Layouts, VERSION};
pub use seed::{Templates, default_blocks, templates};
pub use template::{Output, SlotItem};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AutoSlot {
    Roles,
    References,
    Communication,
    Models,
    Instructions,
}

impl AutoSlot {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Roles => "roles",
            Self::References => "references",
            Self::Communication => "communication",
            Self::Models => "models",
            Self::Instructions => "instructions",
        }
    }

    fn yaml_key(self) -> &'static str {
        match self {
            Self::Roles => "roles",
            Self::References => "documents",
            Self::Communication => "communication",
            Self::Models => "models",
            Self::Instructions => "instructions",
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Block {
    Text {
        id: String,
        #[serde(default)]
        heading: String,
        #[serde(default)]
        body: String,
    },
    Auto {
        id: String,
        slot: AutoSlot,
        #[serde(default)]
        heading: String,
        #[serde(default)]
        description: String,
    },
}

impl Block {
    pub fn id(&self) -> &str {
        match self {
            Self::Text { id, .. } | Self::Auto { id, .. } => id,
        }
    }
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
    let mut seen = HashSet::new();
    let sources = std::iter::once(node).chain(docked_models(project, node))
        .flat_map(move |host| std::iter::once(host).chain(children(project, host, "Script")));
    sources.flat_map(|source| source.stack.iter().map(move |item| (source, item)))
        .filter_map(move |(source, item)| {
            if let Feature::Script(key) = &item.feature {
                if matches!(node.kind.as_str(), "Model" | "Script") {
                    return None;
                }
                let first = seen.insert((key.as_str(), item.action.as_deref()));
                if !first && source.id != node.id {
                    return None;
                }
            } else if source.id != node.id {
                return None;
            }
            let origin = if source.kind == "Script" { Some(source.id.as_str()) } else { item.origin.as_deref() };
            Some((item, origin))
        })
}

fn role_models(p: &Project, role: &Node) -> Vec<Value> {
    docked_models(p, role)
        .flat_map(|n| n.choices.iter().filter(|c| !c.off).map(move |c| (n, c)))
        .map(|(n, c)| json!({"id":n.id,"role":role.name,"name":c.name(),"provider":c.provider,"model":c.model,
            "effort":c.effort,"when":c.when(&p.catalog)}))
        .collect()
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
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    blocks: Vec<Block>,
    stack: Vec<Item>,
    /// Child node IDs in display order.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    docked: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    choices: Vec<Choice>,
}

pub(crate) fn host_skill_path(host: &Node, skill: &Node) -> PathBuf {
    let raw = if host.kind == "Role" { routing::role_key(host) } else { "entry" };
    let slug: String = raw
        .trim()
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    let folder = if slug.is_empty() { "role".to_owned() } else { slug };
    let file = skill
        .path
        .file_name()
        .map(PathBuf::from)
        .unwrap_or_else(|| skill.path.clone());
    PathBuf::from(format!("{folder}-skills")).join(file)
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

fn is_yaml_node(node: &Node) -> bool {
    node.yaml
        || node
            .path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("yaml") || ext.eq_ignore_ascii_case("yml"))
}

fn yaml_scalar(s: &str) -> String {
    json!(s).to_string()
}

fn indent_lines(text: &str, prefix: &str) -> String {
    text.lines()
        .map(|line| {
            if line.trim().is_empty() {
                String::new()
            } else {
                format!("{prefix}{line}")
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn bake(project: &Project, id: &str) -> Output {
    let mut out = Output::default();
    let Some(node) = project.nodes.iter().find(|n| n.id == id) else {
        out.issue("NODE", id, 1, 1);
        return out;
    };
    let yaml = is_yaml_node(node);
    let fallback;
    let blocks: &[Block] = if node.blocks.is_empty() {
        fallback = default_blocks(&node.kind, yaml);
        &fallback
    } else {
        &node.blocks
    };

    let mut role_items: Vec<SlotItem> = Vec::new();
    let mut ref_items: Vec<SlotItem> = Vec::new();
    let mut comm_items: Vec<SlotItem> = Vec::new();
    let mut model_items: Vec<SlotItem> = Vec::new();
    let mut inst_items: Vec<SlotItem> = Vec::new();
    let mut role_keys = HashSet::new();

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
            let path = target.path.display().to_string();
            if target.kind == "Role" {
                let key = routing::role_key(target);
                if key.trim().is_empty() || !role_keys.insert(key.to_owned()) {
                    out.issue("ROLE_KEY", key, i + 1, 1);
                } else {
                    let text = if yaml {
                        format!(
                            "  {}:\n    name: {}\n    description: {}\n    path: {}",
                            yaml_scalar(key),
                            yaml_scalar(&target.name),
                            yaml_scalar(&target.description),
                            yaml_scalar(&path)
                        )
                    } else if target.description.trim().is_empty() {
                        format!("- {} ({})", target.name, path)
                    } else {
                        format!("- {} ({}): {}", target.name, path, target.description.trim())
                    };
                    role_items.push(SlotItem {
                        text,
                        target: Some(target.id.clone()),
                        kind: Some(target.kind.clone()),
                        delivery: None,
                    });
                }
            } else {
                let text = if yaml {
                    format!(
                        "  - name: {}\n    description: {}\n    path: {}",
                        yaml_scalar(&target.name),
                        yaml_scalar(&target.description),
                        yaml_scalar(&path)
                    )
                } else if target.description.trim().is_empty() {
                    format!("- {} ({})", target.name, path)
                } else {
                    format!("- {} ({}): {}", target.name, path, target.description.trim())
                };
                ref_items.push(SlotItem {
                    text,
                    target: Some(target.id.clone()),
                    kind: Some(target.kind.clone()),
                    delivery: None,
                });
            }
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
        if outgoing && node.kind != "Entry" {
            for m in role_models(project, target) {
                let role = m["role"].as_str().unwrap_or_default();
                let name = m["name"].as_str().unwrap_or_default();
                let when = m["when"].as_str().unwrap_or_default();
                let text = if when.is_empty() {
                    format!("- {role} · `{name}`")
                } else {
                    format!("- {role} · `{name}`: {when}")
                };
                model_items.push(SlotItem {
                    text,
                    target: m["id"].as_str().map(str::to_owned),
                    kind: None,
                    delivery: None,
                });
            }
        }
        let desc = if outgoing && !e.reference { target.description.trim() } else { "" };
        let path = target.path.display().to_string();
        let text = if yaml {
            format!(
                "  - name: {}\n    path: {}\n    description: {}\n    send: {}\n    receive: {}\n    messages: {}",
                yaml_scalar(&target.name),
                yaml_scalar(&path),
                yaml_scalar(desc),
                yaml_scalar(send),
                yaml_scalar(receive),
                Value::Array(messages)
            )
        } else {
            let mut head = if desc.is_empty() {
                format!("- {} · Send in {send}, receive in {receive}.", target.name)
            } else {
                format!("- {} · {desc} · Send in {send}, receive in {receive}.", target.name)
            };
            for m in &messages {
                let action = m["action"].as_str().unwrap_or_default();
                let kind = m["kind"].as_str().unwrap_or_default();
                let tag = m["tag"].as_str().unwrap_or_default();
                let lang = m["language"].as_str().unwrap_or_default();
                let skill_path = m["skill"]["path"].as_str().unwrap_or_default();
                head.push_str(&format!("\n  - {action} {kind} {tag} · {lang}"));
                if !skill_path.is_empty() {
                    head.push_str(&format!(" · {skill_path}"));
                }
            }
            head
        };
        comm_items.push(SlotItem {
            text,
            target: Some(target.id.clone()),
            kind: Some(target.kind.clone()),
            delivery: None,
        });
    }

    for (i, peer) in node.docked.iter().enumerate() {
        match project.nodes.iter().find(|n| &n.id == peer) {
            Some(target) if is_skill(&target.kind) => {
                let path = host_skill_path(node, target).display().to_string().replace('\\', "/");
                let text = if yaml {
                    format!(
                        "  - name: {}\n    description: {}\n    path: {}",
                        yaml_scalar(&target.name),
                        yaml_scalar(&target.description),
                        yaml_scalar(&path)
                    )
                } else if target.description.trim().is_empty() {
                    format!("- {} ({})", target.name, path)
                } else {
                    format!("- {} ({}): {}", target.name, path, target.description.trim())
                };
                ref_items.push(SlotItem {
                    text,
                    target: Some(target.id.clone()),
                    kind: Some(target.kind.clone()),
                    delivery: None,
                });
            }
            Some(_) => {}
            None => out.issue("DOCK", peer, i + 1, 1),
        }
    }

    let mut stack = vec![];
    routing::entry_rule(node, &mut stack);
    report::inject(project, node, &mut stack);
    for (i, (item, owner)) in document_items(project, node).enumerate() {
        stack.push(match &item.feature {
            Feature::Thinking(lang) => json!({"kind":"Thinking","value":lang,"text":format!("Think in {lang}.")}),
            Feature::DelegateLang(lang) => json!({"kind":"DelegateLang","value":lang,"text":format!("Delegate in {lang}.")}),
            Feature::ReportLang(lang) => json!({"kind":"ReportLang","value":lang,"text":format!("Report in {lang}.")}),
            Feature::ReportType(_) => continue,
            Feature::Rule(text) => json!({"kind":"Rule","value":text,"text":text}),
            Feature::Script(key) => {
                let Some(entry) = project.scripts.iter().find(|s| s.id == *key) else {
                    out.issue("SCRIPT", key, i + 1, 1);
                    continue;
                };
                if entry.path.as_os_str().to_string_lossy().trim().is_empty() {
                    out.issue("SCRIPT_PATH", key, i + 1, 1);
                    continue;
                }
                let kind = if entry.reference { "Reference" } else { "Script" };
                let text = if let Some(action_id) = &item.action {
                    let Some(action) = entry.actions.iter().find(|a| &a.id == action_id) else {
                        out.issue("SCRIPT_ACTION", action_id, i + 1, 1);
                        continue;
                    };
                    let path = entry.path.to_string_lossy();
                    let quoted = if path.contains(char::is_whitespace) {
                        format!("\"{path}\"")
                    } else {
                        path.into_owned()
                    };
                    let call = [quoted.as_str(), action.command.trim(), action.flags.trim(), action.args.trim()]
                        .into_iter()
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(" ");
                    format!("{}: `{call}` {}", action.name, action.notes).trim_end().to_owned()
                } else {
                    format!("{kind}: `{}`", entry.path.display())
                };
                json!({"id":owner,"kind":kind,"value":entry.path,"path":entry.path,"text":text})
            }
        });
    }

    for row in &stack {
        let raw = row["text"].as_str().unwrap_or_default();
        if raw.trim().is_empty() {
            continue;
        }
        let text = if yaml {
            format!("  - {}", yaml_scalar(raw))
        } else {
            format!("- {raw}")
        };
        let kind = row["kind"].as_str().map(str::to_owned);
        let delivery = if kind.as_deref() == Some("ReportType") {
            row["value"].as_str().map(str::to_owned)
        } else {
            None
        };
        inst_items.push(SlotItem {
            text,
            target: row["id"].as_str().map(str::to_owned),
            kind,
            delivery,
        });
    }

    let mut slots: BTreeMap<String, Vec<SlotItem>> = BTreeMap::new();
    slots.insert(AutoSlot::Roles.as_str().into(), role_items);
    slots.insert(AutoSlot::References.as_str().into(), ref_items);
    slots.insert(AutoSlot::Communication.as_str().into(), comm_items);
    slots.insert(AutoSlot::Models.as_str().into(), model_items);
    slots.insert(AutoSlot::Instructions.as_str().into(), inst_items);

    let mut sections: Vec<String> = Vec::new();
    if yaml {
        if !node.name.trim().is_empty() {
            sections.push(format!("name: {}", yaml_scalar(node.name.trim())));
        }
        for block in blocks {
            match block {
                Block::Text { heading, body, .. } => {
                    let body = body.trim();
                    if body.is_empty() {
                        continue;
                    }
                    let key = heading.trim().trim_end_matches(':');
                    if key.is_empty() {
                        sections.push(body.to_owned());
                    } else {
                        sections.push(format!("{key}:\n{}", indent_lines(body, "  ")));
                    }
                }
                Block::Auto { slot, heading, description, .. } => {
                    let Some(items) = slots.get(slot.as_str()).filter(|v| !v.is_empty()) else {
                        continue;
                    };
                    let key = heading.trim().trim_end_matches(':');
                    let key = if key.is_empty() { slot.yaml_key() } else { key };
                    let mut chunk = String::new();
                    let desc = description.trim();
                    if !desc.is_empty() {
                        chunk.push_str(&indent_lines(desc, "# "));
                        chunk.push('\n');
                    }
                    chunk.push_str(key);
                    chunk.push_str(":\n");
                    chunk.push_str(&items.iter().map(|i| i.text.as_str()).collect::<Vec<_>>().join("\n"));
                    sections.push(chunk);
                }
            }
        }
    } else {
        if !node.name.trim().is_empty() {
            sections.push(format!("# {}", node.name.trim()));
        }
        for block in blocks {
            match block {
                Block::Text { heading, body, .. } => {
                    let heading = heading.trim();
                    let body = body.trim();
                    if heading.is_empty() && body.is_empty() {
                        continue;
                    }
                    let mut chunk = String::new();
                    if !heading.is_empty() {
                        chunk.push_str("## ");
                        chunk.push_str(heading);
                        if !body.is_empty() {
                            chunk.push_str("\n\n");
                        }
                    }
                    chunk.push_str(body);
                    sections.push(chunk);
                }
                Block::Auto { slot, heading, description, .. } => {
                    let Some(items) = slots.get(slot.as_str()).filter(|v| !v.is_empty()) else {
                        continue;
                    };
                    let mut chunk = String::new();
                    let heading = heading.trim();
                    if !heading.is_empty() {
                        chunk.push_str("## ");
                        chunk.push_str(heading);
                        chunk.push_str("\n\n");
                    }
                    let desc = description.trim();
                    if !desc.is_empty() {
                        chunk.push_str(desc);
                        chunk.push_str("\n\n");
                    }
                    chunk.push_str(&items.iter().map(|i| i.text.as_str()).collect::<Vec<_>>().join("\n"));
                    sections.push(chunk);
                }
            }
        }
    }

    out.text = if sections.is_empty() {
        String::new()
    } else {
        sections.join("\n\n") + "\n"
    };
    out.slots = slots;
    out
}

#[cfg(test)]
mod tests;
