use super::{Feature, Node, Project, Direction};
use super::seed::{fill, phrases};
use serde_json::{Value, json};

// Every role but the orchestrator reports its results.
fn requires_report(project: &Project, node: &Node) -> bool {
    node.kind == "Role" && !super::graph_rules().is_orchestrator(project, &node.id)
}

/// How and where reports are written, as one instruction.
fn report_instruction(kind: &str, directory: &std::path::Path) -> Value {
    let words = phrases();
    let text = if kind == "inline" {
        words.report_inline.clone()
    } else {
        let format = words.report_formats.get(kind).map_or(kind, String::as_str);
        fill(&words.report_file, &[("format", format), ("directory", &directory.display().to_string())])
    };
    json!({"kind":"ReportType","value":kind,"text":text})
}

fn method(node: &Node) -> &str {
    node.stack.iter().find_map(|item| match &item.feature {
        Feature::ReportType(value) if !value.trim().is_empty() => Some(value.trim()),
        _ => None,
    }).unwrap_or("md")
}

/// The report instruction for a role that reports, and for a report skill: the writer's delivery settings.
/// Whoever receives a report is not told its form.
pub(super) fn inject(project: &Project, node: &Node, stack: &mut Vec<Value>) {
    let writer = if requires_report(project, node) {
        Some(node)
    } else {
        project.edges.iter().filter(|e| e.communicate).find_map(|edge| {
            let report_skill = edge.messages.iter().any(|m| {
                m.direction == Direction::Response && m.skill.as_ref() == Some(&node.id)
                    && (m.kind.eq_ignore_ascii_case("report") || m.tag.starts_with("[DONE"))
            });
            report_skill.then(|| project.nodes.iter().find(|n| n.id == edge.to && n.kind == "Role")).flatten()
        })
    };
    if let Some(writer) = writer {
        let directory = project.report_directory.clone().unwrap_or_else(loom_storage_io::default_report_directory);
        stack.push(report_instruction(method(writer), &directory));
    }
}
