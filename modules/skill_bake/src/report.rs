use super::{Feature, Node, Project, Direction};
use serde_json::{Value, json};
use std::path::PathBuf;

fn requires_report(project: &Project, node: &Node) -> bool {
    if node.kind != "Role" {
        return false;
    }
    let role = |id: &str| project.nodes.iter().any(|n| n.id == id && n.kind == "Role");
    let sends = project.edges.iter().any(|e| e.communicate && e.from == node.id && role(&e.to));
    let receives = project.edges.iter().any(|e| e.communicate && e.to == node.id && role(&e.from));
    !sends || receives
}

fn report_instruction(kind: &str) -> Value {
    let label = match kind {
        "md" | "markdown" => "Markdown file",
        "inline" => "Include in the command (no file)",
        "yaml" => "YAML file",
        "txt" => "Plain text file",
        "json" => "JSON file",
        other => other,
    };
    json!({"kind":"ReportType","value":kind,"text":format!("Report format: {label}.")})
}


fn method(node: &Node) -> &str {
    node.stack.iter().find_map(|item| match &item.feature {
        Feature::ReportType(value) if !value.trim().is_empty() => Some(value.trim()),
        _ => None,
    }).unwrap_or("md")
}

pub(super) struct Report {
    pub directory: PathBuf,
    pub extension: String,
}

pub(super) fn inject(project: &Project, node: &Node, stack: &mut Vec<Value>) -> Report {
    let directory = project.report_directory.clone()
        .unwrap_or_else(loom_storage_io::default_report_directory);
    let mut file_method = None;
    if requires_report(project, node) {
        let kind = method(node);
        stack.push(report_instruction(kind));
        if kind != "inline" { file_method = Some(kind); }
    }

    // A report skill and the role receiving the response use the writer's delivery settings.
    for edge in project.edges.iter().filter(|e| e.communicate) {
        let recipient = node.kind == "Role" && edge.from == node.id;
        let report_skill = edge.messages.iter().any(|m| {
            m.direction == Direction::Response && m.skill.as_ref() == Some(&node.id)
                && (m.kind.eq_ignore_ascii_case("report") || m.tag.starts_with("[DONE"))
        });
        if !recipient && !report_skill { continue; }
        let Some(worker) = project.nodes.iter().find(|n| n.id == edge.to && n.kind == "Role") else { continue };
        let kind = method(worker);
        if kind != "inline" { file_method.get_or_insert(kind); }
        if recipient {
            let mut rule = report_instruction(kind);
            rule["id"] = json!(worker.id);
            rule["text"] = json!(format!("{} · {}", worker.name, rule["text"].as_str().unwrap_or_default()));
            stack.push(rule);
        }
    }

    if file_method.is_some() {
        stack.push(json!({"kind":"ReportDirectory","value":directory,
            "text":format!("Report directory: `{}`.", directory.display())}));
    }
    let extension = match file_method {
        None => "",
        Some("markdown") => "md",
        Some(value) if value.len() <= 16 && value.bytes().all(|b| b.is_ascii_alphanumeric()) => value,
        _ => "txt",
    };
    Report { directory, extension: extension.to_owned() }
}
