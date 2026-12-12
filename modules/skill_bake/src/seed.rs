use super::routing;

pub type Templates = std::collections::BTreeMap<&'static str, String>;

const REFERENCES: &str = "{{#if references}}\n## Available skills\n{{#each references}}- {{name}} ({{path}}){{#if description}}: {{description}}{{/if}}\n{{/each}}{{/if}}";
const COMMUNICATION: &str = "{{#if links}}\n## Communication\n{{#each links}}- {{name}}{{#if description}} · {{description}}{{/if}} · Send in {{send}}, receive in {{receive}}.\n{{#each messages}}  - {{action}} {{kind}} {{tag}} · {{language}}{{#if skill}} · {{skill.path}}{{/if}}\n{{/each}}{{/each}}{{/if}}";
const MODELS: &str = "{{#if models}}\n## Model rules\n{{#each models}}- {{role}} · `{{name}}`{{#if when}}: {{when}}{{/if}}\n{{/each}}{{/if}}";
const INSTRUCTIONS: &str = "{{#if stack}}\n## Instructions\n{{#each stack}}- {{text}}\n{{/each}}{{/if}}";
const YAML_SECTIONS: &str = "{{#if references}}\ndocuments:{{yaml.documents}}{{/if}}{{#if links}}\ncommunication:{{yaml.communication}}{{/if}}{{#if stack}}\ninstructions:{{yaml.instructions}}{{/if}}";
const PRESET_ENTRY_ROLES: &str = "\nroles:{{yaml.roles}}\n{{#if links}}communication:{{yaml.communication}}\n{{/if}}{{#if stack}}instructions:{{yaml.instructions}}\n{{/if}}";
/// The bundled Paseo entry, whose role list the generated one replaces.
const PRESET_ENTRY: &str = "SKILLs.yaml";
/// Heading the bundled Paseo documents end with; the generated reference list replaces it.
const PRESET_REFERENCES: &str = "\n## Available skills";

fn markdown_sections(body: &str) -> String {
    // A document that already places its model rules keeps them where they are.
    let models = if body.contains("{{#if models}}") { "" } else { MODELS };
    [REFERENCES, COMMUNICATION, models, INSTRUCTIONS].concat()
}

/// Cuts `text` at the first `marker`, together with a carriage return right before it.
fn cut<'a>(text: &'a str, marker: &str) -> Option<&'a str> {
    let at = text.find(marker)?;
    Some(text[..at].strip_suffix('\r').unwrap_or(&text[..at]))
}

fn is_yaml(path: &str) -> bool {
    std::path::Path::new(path)
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("yaml") || ext.eq_ignore_ascii_case("yml"))
}

/// Body of a document made from an existing file: its text followed by the generated sections.
/// `preset` marks the bundled Paseo files, whose own generated tails are replaced.
pub fn seed_document(text: &str, path: &str, preset: bool) -> String {
    if preset && path == PRESET_ENTRY {
        return match cut(text, "\nroles:") {
            Some(head) => format!("{head}{PRESET_ENTRY_ROLES}"),
            None => text.to_owned(),
        };
    }
    if is_yaml(path) {
        return format!("{text}{YAML_SECTIONS}");
    }
    let body = match preset.then(|| cut(text, PRESET_REFERENCES)).flatten() {
        Some(head) => format!("{head}\n"),
        None => text.to_owned(),
    };
    let sections = markdown_sections(&body);
    body + &sections
}

/// Default body of a new node, by kind.
pub fn templates() -> Templates {
    let mut templates: Templates = [
        ("Entry", "# {{name}}\n\nRoute each task to the appropriate role.\n"),
        ("Role", "# {{name}}\n\n{{#if description}}{{description}}{{/if}}\n"),
        ("Agent", "# {{name}}\n\nModel: `{{model}}`\n"),
        ("Shared", "# {{name}}\n\n{{#if description}}{{description}}{{/if}}\n"),
    ]
    .into_iter()
    .map(|(kind, body)| (kind, format!("{body}{}", markdown_sections(body))))
    .collect();
    for kind in ["Skill", "SharedSkill"] {
        templates.insert(kind, templates["Shared"].clone());
    }
    templates.insert("YamlEntry", routing::ENTRY.into());
    templates
}
