//! Resolves an ACP tool call's target path against known OS roots (published skills, message
//! folder, workspace) and the preset's published manifest (FSA Channel 6-5), without regexes.

use loom_contract::{PublishedDoc, PublishedManifest, ToolTarget};
use loom_storage_io::{AppData, default_message_directory};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

type Manifest = PublishedManifest<BTreeMap<String, PublishedDoc<String>>, PathBuf>;

pub(crate) struct Resolver {
    data: AppData,
    default_msg_dir: PathBuf,
    manifests: HashMap<String, (Option<SystemTime>, Manifest)>,
}

impl Resolver {
    pub fn new(root: PathBuf) -> Self {
        Self {
            data: AppData(root),
            default_msg_dir: default_message_directory(),
            manifests: HashMap::new(),
        }
    }

    /// Resolves the structured target of a merged ACP tool call, if it touches a known root.
    pub fn resolve(
        &mut self,
        call: &Value,
        workspace: &Path,
        seat_preset: Option<&str>,
    ) -> Option<ToolTarget<String>> {
        if let Some(locations) = call.get("locations").and_then(Value::as_array) {
            for loc in locations {
                if let Some(path) = loc.get("path").and_then(Value::as_str)
                    && let Some(target) = self.classify(path, workspace, seat_preset)
                {
                    return Some(target);
                }
            }
        }
        let title = call.get("title").and_then(Value::as_str)?;
        self.resolve_from_title(title, workspace, seat_preset)
    }

    fn manifest(&mut self, preset: &str) -> Option<Manifest> {
        let path = self.data.preset_manifest(preset);
        let mtime = std::fs::metadata(&path).ok().and_then(|m| m.modified().ok());
        if let Some((cached_mtime, cached)) = self.manifests.get(preset)
            && *cached_mtime == mtime
        {
            return Some(cached.clone());
        }
        let bytes = std::fs::read(&path).ok()?;
        let parsed: Manifest = serde_json::from_slice(&bytes).ok()?;
        self.manifests.insert(preset.to_owned(), (mtime, parsed.clone()));
        Some(parsed)
    }

    fn custom_msg_dir(&mut self, seat_preset: Option<&str>) -> Option<PathBuf> {
        seat_preset.and_then(|preset| self.manifest(preset)).and_then(|m| m.message_dir)
    }

    fn classify(
        &mut self,
        raw: &str,
        workspace: &Path,
        seat_preset: Option<&str>,
    ) -> Option<ToolTarget<String>> {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            return None;
        }
        let norm = norm_slashes(trimmed);

        // 1. Published skills root (covers any preset, seated or standalone).
        let pub_root = norm_slashes(&self.data.published_root().to_string_lossy());
        if let Some(rest) = strip_root(&norm, &pub_root)
            && !rest.is_empty()
        {
            let mut parts = rest.splitn(2, '/');
            let preset = parts.next().unwrap_or_default().to_owned();
            let rel = parts.next().unwrap_or_default().trim_matches('/').to_owned();
            if rel.is_empty() {
                return Some(ToolTarget::PublishedRoot { preset });
            }
            if let Some(manifest) = self.manifest(&preset)
                && let Some(doc) = manifest.docs.get(&rel.to_lowercase())
            {
                return Some(ToolTarget::PublishedDoc {
                    preset,
                    doc_kind: doc.kind,
                    name: doc.name.clone(),
                    rel,
                });
            }
            return Some(ToolTarget::PublishedPath { preset, rel });
        }

        // 2. Inter-agent message folder (custom project messageDirectory, then default TEMP folder).
        if let Some(custom) = self.custom_msg_dir(seat_preset) {
            let custom_norm = norm_slashes(&custom.to_string_lossy());
            if let Some(rel) = strip_root(&norm, &custom_norm)
                && !rel.is_empty()
            {
                return Some(ToolTarget::Message { rel });
            }
        }
        let default_msg = norm_slashes(&self.default_msg_dir.to_string_lossy());
        if let Some(rel) = strip_root(&norm, &default_msg)
            && !rel.is_empty()
        {
            return Some(ToolTarget::Message { rel });
        }

        // 3. Session workspace root (Docs nodes first, then general workspace relative paths).
        let ws_norm = norm_slashes(&workspace.to_string_lossy());
        if !ws_norm.is_empty()
            && let Some(rel) = strip_root(&norm, &ws_norm)
            && !rel.is_empty()
        {
            if let Some(preset) = seat_preset
                && let Some(manifest) = self.manifest(preset)
                && let Some(doc) = manifest.project_docs.get(&rel.to_lowercase())
            {
                return Some(ToolTarget::WorkspaceDoc { name: doc.name.clone(), rel });
            }
            return Some(ToolTarget::WorkspacePath { rel });
        }

        None
    }

    fn resolve_from_title(
        &mut self,
        title: &str,
        workspace: &Path,
        seat_preset: Option<&str>,
    ) -> Option<ToolTarget<String>> {
        let mut roots = vec![norm_slashes(&self.data.published_root().to_string_lossy())];
        if let Some(custom) = self.custom_msg_dir(seat_preset) {
            roots.push(norm_slashes(&custom.to_string_lossy()));
        }
        roots.push(norm_slashes(&self.default_msg_dir.to_string_lossy()));
        let ws = norm_slashes(&workspace.to_string_lossy());
        if !ws.is_empty() {
            roots.push(ws);
        }

        let norm_title = norm_slashes(title);
        for root in &roots {
            if let Some(candidate) = extract_prefixed_path(&norm_title, root)
                && let Some(target) = self.classify(&candidate, workspace, seat_preset)
            {
                return Some(target);
            }
        }
        None
    }
}

fn norm_slashes(s: &str) -> String {
    s.replace('\\', "/").trim_end_matches('/').to_owned()
}

/// Strips `root` from `path` (case-insensitive on Windows) when `root` is a full path-segment prefix.
fn strip_root(path: &str, root: &str) -> Option<String> {
    if root.is_empty() || path.len() < root.len() {
        return None;
    }
    let matched = if cfg!(windows) {
        path.get(..root.len()).is_some_and(|head| head.eq_ignore_ascii_case(root))
    } else {
        path.starts_with(root)
    };
    if !matched {
        return None;
    }
    let rest = &path[root.len()..];
    if rest.is_empty() {
        return Some(String::new());
    }
    rest.strip_prefix('/').map(str::to_owned)
}

/// Finds a literal occurrence of `root` inside a normalized title string and slices out the path.
fn extract_prefixed_path(norm_title: &str, root: &str) -> Option<String> {
    if root.is_empty() || norm_title.len() < root.len() {
        return None;
    }
    let idx = if cfg!(windows) {
        find_ascii_ci(norm_title, root)?
    } else {
        norm_title.find(root)?
    };
    let prev = norm_title[..idx].chars().next_back();
    let quote = match prev {
        Some('`') => Some('`'),
        Some('"') => Some('"'),
        Some('\'') => Some('\''),
        None | Some(' ' | '\t' | '(' | '[') => None,
        _ => return None,
    };
    let after = &norm_title[idx..];
    let slice = match quote {
        Some(q) => after.split(q).next().unwrap_or(after),
        None => {
            let line = after.split(['\r', '\n']).next().unwrap_or(after);
            // Stop before a subsequent quoted/glob argument like `` `**/*` ``.
            line.split(" `").next().unwrap_or(line).trim_end_matches([' ', '\t', ')', ']', ',', ';'])
        }
    };
    Some(slice.to_owned())
}

fn find_ascii_ci(haystack: &str, needle: &str) -> Option<usize> {
    let n = needle.len();
    for (i, _) in haystack.char_indices() {
        if let Some(sub) = haystack.get(i..i + n)
            && sub.eq_ignore_ascii_case(needle)
        {
            return Some(i);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use loom_contract::DocKind;
    use serde_json::json;

    #[test]
    fn resolves_published_docs_messages_and_workspace_without_regex() {
        let tmp = std::env::temp_dir().join(format!("loom-target-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        let data = AppData(tmp.clone());

        let mut docs: BTreeMap<String, PublishedDoc<String>> = BTreeMap::new();
        docs.insert("skills.yaml".into(), PublishedDoc { kind: DocKind::Entry, name: "기본 파이프라인".into() });
        docs.insert("role/roleorchestrator.md".into(), PublishedDoc { kind: DocKind::Role, name: "오케스트레이터".into() });
        docs.insert("orchestrator-skills/delegate.md".into(), PublishedDoc { kind: DocKind::Skill, name: "작업 위임".into() });
        let mut project_docs: BTreeMap<String, PublishedDoc<String>> = BTreeMap::new();
        project_docs.insert("docs/architecture.md".into(), PublishedDoc { kind: DocKind::Docs, name: "아키텍처".into() });
        let custom_msg = tmp.join("my messages");
        let manifest = PublishedManifest { docs, project_docs, message_dir: Some(custom_msg.clone()) };
        let manifest_path = data.preset_manifest("p-1");
        loom_storage_io::replace(&manifest_path, &serde_json::to_vec(&manifest).unwrap()).unwrap();

        let ws = tmp.join("work project");
        let mut resolver = Resolver::new(tmp.clone());

        // 1. Baked skill via title (with spaces in root/temp path if any)
        let entry_path = data.preset_published("p-1").join(loom_contract::ENTRY_FILE);
        let call = json!({ "title": format!("Read {}", entry_path.display()), "kind": "read" });
        assert_eq!(
            resolver.resolve(&call, &ws, Some("p-1")),
            Some(ToolTarget::PublishedDoc {
                preset: "p-1".into(),
                doc_kind: DocKind::Entry,
                name: "기본 파이프라인".into(),
                rel: loom_contract::ENTRY_FILE.into(),
            })
        );

        // 2. Quoted published root in Find
        let pub_dir = data.preset_published("p-1");
        let find_call = json!({ "title": format!("Find `{}` `**/*`", pub_dir.display()), "kind": "search" });
        assert_eq!(
            resolver.resolve(&find_call, &ws, Some("p-1")),
            Some(ToolTarget::PublishedRoot { preset: "p-1".into() })
        );

        // 3. Missing path inside published folder
        let bad_path = data.preset_published("p-1").join("role").join("orchestrator-skills").join("delegate.md");
        let bad_call = json!({ "title": format!("Read {}", bad_path.display()), "kind": "read" });
        assert_eq!(
            resolver.resolve(&bad_call, &ws, Some("p-1")),
            Some(ToolTarget::PublishedPath { preset: "p-1".into(), rel: "role/orchestrator-skills/delegate.md".into() })
        );

        // 4. Custom message directory (with space in directory name!)
        let msg_file = custom_msg.join("pear-report.md");
        let msg_call = json!({ "title": format!("Read {}", msg_file.display()), "kind": "read" });
        assert_eq!(
            resolver.resolve(&msg_call, &ws, Some("p-1")),
            Some(ToolTarget::Message { rel: "pear-report.md".into() })
        );

        // 5. Workspace Docs node via locations
        let arch_path = ws.join("docs").join("architecture.md");
        let doc_call = json!({ "title": "Read", "locations": [{ "path": arch_path.to_string_lossy() }] });
        assert_eq!(
            resolver.resolve(&doc_call, &ws, Some("p-1")),
            Some(ToolTarget::WorkspaceDoc { name: "아키텍처".into(), rel: "docs/architecture.md".into() })
        );

        // 6. Regular workspace file (with space in workspace folder name!)
        let src_path = ws.join("ui").join("Message.tsx");
        let src_call = json!({ "title": format!("Read {}", src_path.display()) });
        assert_eq!(
            resolver.resolve(&src_call, &ws, Some("p-1")),
            Some(ToolTarget::WorkspacePath { rel: "ui/Message.tsx".into() })
        );

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
