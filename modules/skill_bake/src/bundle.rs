use crate::model::is_skill;
use crate::output::Issue;
use crate::{Document, bake};
use icu_normalizer::ComposingNormalizerBorrowed;
use loom_contract::{DocKind, PublishedDoc, PublishedManifest};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    path::{Component, Path, PathBuf},
};

pub type Manifest = PublishedManifest<BTreeMap<String, PublishedDoc<String>>, PathBuf>;

fn norm_rel_key(path: &Path) -> String {
    path.to_string_lossy()
        .replace('\\', "/")
        .trim_start_matches('/')
        .to_lowercase()
}

fn doc_kind(kind: &str) -> DocKind {
    match kind {
        "Entry" => DocKind::Entry,
        "Role" => DocKind::Role,
        "Agent" => DocKind::Agent,
        "Docs" => DocKind::Docs,
        "Script" => DocKind::Script,
        _ => DocKind::Skill,
    }
}

fn file_label(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

#[derive(Serialize)]
pub struct ExportPlan {
    entries: Vec<Entry>,
    error: Option<&'static str>,
}

#[derive(Serialize)]
struct Entry {
    id: String,
    path: PathBuf,
    script: bool,
    dataset: bool,
    issues: Vec<Issue>,
    #[serde(skip)]
    text: String,
}

fn invalid_name(part: &str) -> bool {
    let stem = part
        .split('.')
        .next()
        .unwrap_or_default()
        .trim_end()
        .to_uppercase();
    let device = matches!(
        stem.as_str(),
        "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
    ) || stem
        .strip_prefix("COM")
        .or_else(|| stem.strip_prefix("LPT"))
        .is_some_and(|n| {
            matches!(
                n,
                "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"
            )
        });
    device
        || part.ends_with(['.', ' '])
        || part.len() > 255
        || part.chars().any(|ch| {
            ch.is_control() || matches!(ch, '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\\')
        })
}

fn portable_components(path: &Path) -> Option<Vec<&str>> {
    let raw = path.to_str()?;
    if raw.is_empty()
        || raw
            .split(std::path::is_separator)
            .any(|part| part.is_empty() || matches!(part, "." | ".."))
    {
        return None;
    }
    path.components()
        .map(|part| match part {
            Component::Normal(s) => s.to_str().filter(|s| !invalid_name(s)),
            _ => None,
        })
        .collect()
}

fn path_issue(entries: &mut [Entry], index: usize, code: &'static str, key: String) {
    entries[index].issues.push(Issue {
        code,
        key,
        line: 0,
        column: 0,
    });
}

// Track directory prefixes as well as files so detection is independent of output order.
fn check_paths(entries: &mut [Entry]) {
    let nfc = ComposingNormalizerBorrowed::new_nfc();
    let mut seen: BTreeMap<PathBuf, (usize, PathBuf, bool)> = BTreeMap::new();
    for index in 0..entries.len() {
        let path = entries[index].path.clone();
        let Some(parts) = portable_components(&path) else {
            path_issue(entries, index, "PATH", path.display().to_string());
            continue;
        };
        let mut key = PathBuf::new();
        let mut actual = PathBuf::new();
        for (i, part) in parts.iter().enumerate() {
            let file = i + 1 == parts.len();
            key.push(nfc.normalize(&part.to_uppercase()).as_ref());
            actual.push(part);
            if let Some((prior, spelling, is_file)) = seen.get(&key) {
                let code = match (file, is_file) {
                    (true, true) => "DUPLICATE",
                    (false, false) if spelling == &actual => continue,
                    (false, false) => "ALIAS",
                    _ => "PREFIX",
                };
                let previous = entries[*prior].path.display().to_string();
                path_issue(entries, index, code, previous);
                path_issue(entries, *prior, code, path.display().to_string());
                break;
            }
            seen.insert(key.clone(), (index, actual.clone(), file));
        }
    }
}

/// What exporting writes for a user who works in `lang`, and what holds it back.
pub fn plan_export(data: &Document, lang: &str) -> ExportPlan {
    let p = &data.project;
    let mut entries = Vec::new();
    let mut emitted_skills = std::collections::HashSet::new();
    // Model, Script and Docs nodes do not have documents of their own; docked skills are isolated per host.
    for n in p.nodes.iter().filter(|n| !matches!(n.kind.as_str(), "Model" | "Script" | "Docs") && !is_skill(&n.kind)) {
        let result = bake(p, lang, &n.id);
        entries.push(Entry {
            id: n.id.clone(),
            path: n.path.clone(),
            script: false,
            dataset: false,
            issues: result.issues,
            text: result.text,
        });
        for child_id in &n.docked {
            let Some(skill) = p.nodes.iter().find(|s| &s.id == child_id && is_skill(&s.kind)) else {
                continue;
            };
            emitted_skills.insert(skill.id.as_str());
            let skill_res = bake(p, lang, &skill.id);
            entries.push(Entry {
                id: skill.id.clone(),
                path: n.skill_path(skill),
                script: false,
                dataset: false,
                issues: skill_res.issues,
                text: skill_res.text,
            });
        }
    }
    for skill in p.nodes.iter().filter(|n| is_skill(&n.kind) && !emitted_skills.contains(n.id.as_str())) {
        let result = bake(p, lang, &skill.id);
        entries.push(Entry {
            id: skill.id.clone(),
            path: skill.path.clone(),
            script: false,
            dataset: false,
            issues: result.issues,
            text: result.text,
        });
    }
    for script in &p.scripts {
        let Some(body) = &script.body else { continue };
        let mut issues = Vec::new();
        if body.trim().is_empty() {
            issues.push(Issue {
                code: "EMPTY_SCRIPT",
                key: script.id.clone(),
                line: 0,
                column: 0,
            });
        }
        entries.push(Entry {
            id: script.id.clone(),
            path: script.path.clone(),
            script: true,
            dataset: false,
            issues,
            text: body.clone(),
        });
    }
    if !entries.is_empty() {
        entries.push(Entry {
            id: String::new(),
            path: PathBuf::from("pipeline.loom"),
            script: false,
            dataset: true,
            issues: Vec::new(),
            text: String::new(),
        });
    }
    check_paths(&mut entries);
    // A node that writes no document of its own (a project document, a model) still bakes its name in English.
    let untranslated = p.nodes.iter().any(|n| n.words().any(|(_, w)| w.untranslated(lang == "en")));
    let error = if entries.is_empty() {
        Some("EMPTY")
    } else {
        data.check().err().or(untranslated.then_some("EN"))
    };
    ExportPlan { entries, error }
}

/// Builds the path-to-document manifest for a preset from the exact same export plan.
pub fn publish_manifest(data: &Document, lang: &str) -> Manifest {
    let plan = plan_export(data, lang);
    let mut docs = BTreeMap::new();
    for entry in plan.entries.iter().filter(|e| !e.dataset) {
        let key = norm_rel_key(&entry.path);
        if key.is_empty() {
            continue;
        }
        let doc = if entry.script {
            PublishedDoc { kind: DocKind::Script, name: file_label(&entry.path) }
        } else if let Some(node) = data.project.node(&entry.id) {
            let name = if node.title().is_empty() { file_label(&entry.path) } else { node.title().to_owned() };
            PublishedDoc { kind: doc_kind(&node.kind), name }
        } else {
            continue;
        };
        docs.insert(key, doc);
    }
    docs.insert(
        loom_contract::WIRING_FILE.to_lowercase(),
        PublishedDoc { kind: DocKind::Wiring, name: loom_contract::WIRING_FILE.to_owned() },
    );

    let mut project_docs = BTreeMap::new();
    for node in data.project.nodes.iter().filter(|n| n.kind == "Docs") {
        let key = norm_rel_key(&node.path);
        if key.is_empty() {
            continue;
        }
        let name = if node.title().is_empty() { file_label(&node.path) } else { node.title().to_owned() };
        project_docs.insert(key, PublishedDoc { kind: DocKind::Docs, name });
    }

    PublishedManifest {
        docs,
        project_docs,
        message_dir: data.project.message_directory.clone(),
    }
}

pub fn publish_entries(
    data: &Document,
    lang: &str,
) -> Result<Vec<loom_contract::BundleFile<PathBuf, Vec<u8>>>, &'static str> {
    let plan = plan_export(data, lang);
    if let Some(code) = plan.error {
        return Err(code);
    }
    if plan.entries.iter().any(|e| !e.issues.is_empty()) {
        return Err("INVALID");
    }
    // The wiring goes beside the skills, so what the documents say and what is enforced are one bake.
    let wiring = PathBuf::from(loom_contract::WIRING_FILE);
    if plan.entries.iter().any(|e| e.path == wiring) {
        return Err("PATH");
    }
    let wiring = loom_contract::BundleFile {
        relative: wiring,
        bytes: serde_json::to_vec_pretty(&crate::wiring::wiring(&data.project)).map_err(|_| "FORMAT")?,
    };
    Ok(plan
        .entries
        .into_iter()
        .filter(|entry| !entry.dataset)
        .map(|entry| loom_contract::BundleFile {
            relative: entry.path,
            bytes: entry.text.into_bytes(),
        })
        .chain([wiring])
        .collect())
}

pub fn export_bundle(
    data: &Document,
    lang: &str,
    encode: impl FnOnce(u32, &crate::LoomFile) -> Result<Vec<u8>, &'static str>,
    write: impl FnOnce(Vec<loom_contract::BundleFile<PathBuf, Vec<u8>>>) -> Result<Option<PathBuf>, &'static str>,
) -> Result<Option<PathBuf>, &'static str> {
    let plan = plan_export(data, lang);
    if let Some(code) = plan.error {
        return Err(code);
    }
    if plan.entries.iter().any(|e| !e.issues.is_empty()) {
        return Err("INVALID");
    }
    let mut project = encode(super::VERSION, &data.file())?;
    write(plan.entries.into_iter().map(|entry| loom_contract::BundleFile {
        relative: entry.path,
        bytes: if entry.dataset { std::mem::take(&mut project) } else { entry.text.into_bytes() },
    }).collect())
}
