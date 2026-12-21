//! Resolves an ACP tool call's target: a document the seat reads with `xhana read`, else a path
//! under a known OS root (the message folder, the workspace), without regexes.

use loom_contract::{ToolTarget, head::READ};
use loom_storage_io::default_message_directory;
use serde_json::Value;
use std::path::{Path, PathBuf};

pub(crate) struct Resolver {
    default_msg_dir: PathBuf,
}

impl Resolver {
    pub fn new() -> Self {
        Self { default_msg_dir: default_message_directory() }
    }

    /// Resolves the structured target of a merged ACP tool call, if it reads one of `docs` (what the
    /// seat's role reads) or touches a known root. `messages` is the folder the seat's loom has file
    /// messages written in, when it names one.
    pub fn resolve(&self, call: &Value, workspace: &Path, messages: Option<&Path>, role: &str, docs: &[String]) -> Option<ToolTarget<String, Vec<String>>> {
        let title = call.get("title").and_then(Value::as_str);
        if let Some(ids) = title.and_then(|title| read_ids(title, role, docs)) {
            return Some(ToolTarget::Doc { ids });
        }
        if let Some(locations) = call.get("locations").and_then(Value::as_array) {
            for loc in locations {
                if let Some(path) = loc.get("path").and_then(Value::as_str)
                    && let Some(target) = self.classify(path, workspace, messages)
                {
                    return Some(target);
                }
            }
        }
        let title = title?;
        let roots = messages.into_iter().chain([self.default_msg_dir.as_path(), workspace]).map(|root| norm_slashes(&root.to_string_lossy()));
        let norm_title = norm_slashes(title);
        roots
            .filter(|root| !root.is_empty())
            .filter_map(|root| extract_prefixed_path(&norm_title, &root))
            .find_map(|candidate| self.classify(&candidate, workspace, messages))
    }

    /// The message folder (the loom's, then the default one), else the workspace.
    fn classify(&self, raw: &str, workspace: &Path, messages: Option<&Path>) -> Option<ToolTarget<String, Vec<String>>> {
        let norm = norm_slashes(raw.trim());
        if norm.is_empty() {
            return None;
        }
        let under = |root: &Path| strip_root(&norm, &norm_slashes(&root.to_string_lossy())).filter(|rel| !rel.is_empty());
        if let Some(rel) = messages.into_iter().chain([self.default_msg_dir.as_path()]).find_map(under) {
            return Some(ToolTarget::Message { rel });
        }
        under(workspace).map(|rel| ToolTarget::WorkspacePath { rel })
    }
}

/// The ids a command line reads with `xhana read <id>...`, when every one is a document of `docs`;
/// `xhana read` alone reads `role`'s document.
fn read_ids(title: &str, role: &str, docs: &[String]) -> Option<Vec<String>> {
    const ENDS: [char; 10] = ['`', '"', '\'', ';', '|', '&', ')', '<', '>', '\n'];
    let (_, rest) = title.split_once(READ)?;
    if !(rest.is_empty() || rest.starts_with(char::is_whitespace) || rest.starts_with(ENDS)) {
        return None;
    }
    let rest = rest.trim_start_matches(' ');
    let end = rest.find(ENDS).unwrap_or(rest.len());
    let mut words: Vec<&str> = rest[..end].split_whitespace().collect();
    // `2>&1`: the stream number before a redirect is no id.
    if rest[end..].starts_with(['<', '>']) && rest[..end].ends_with(|c: char| c.is_ascii_digit()) {
        words.pop();
    }
    if words.is_empty() {
        return docs.iter().any(|d| d == role).then(|| vec![role.to_owned()]);
    }
    words.iter().all(|id| docs.iter().any(|d| d == id)).then(|| words.into_iter().map(str::to_owned).collect())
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
    use serde_json::json;

    #[test]
    fn resolves_messages_and_workspace_without_regex() {
        let tmp = std::env::temp_dir().join(format!("loom-target-test-{}", std::process::id()));
        let custom_msg = tmp.join("my messages");
        let ws = tmp.join("work project");
        let resolver = Resolver::new();
        let docs = ["skills.delegate".to_owned(), "roles.lead".to_owned()];

        // Documents the seat's role reads, by the command that reads them, every one in order; a
        // line naming any other id is just a command.
        let read = json!({ "title": "`xhana read skills.delegate`", "kind": "execute" });
        assert_eq!(resolver.resolve(&read, &ws, None, "roles.lead", &docs), Some(ToolTarget::Doc { ids: vec!["skills.delegate".into()] }));
        let both = json!({ "title": "xhana read roles.lead skills.delegate 2>&1" });
        assert_eq!(resolver.resolve(&both, &ws, None, "roles.lead", &docs), Some(ToolTarget::Doc { ids: vec!["roles.lead".into(), "skills.delegate".into()] }));
        assert_eq!(resolver.resolve(&json!({ "title": "xhana read other" }), &ws, None, "roles.lead", &docs), None);
        assert_eq!(resolver.resolve(&json!({ "title": "xhana read roles.lead other" }), &ws, None, "roles.lead", &docs), None);
        let first = Some(ToolTarget::Doc { ids: vec!["roles.lead".into()] });
        assert_eq!(resolver.resolve(&json!({ "title": "`xhana read`" }), &ws, None, "roles.lead", &docs), first, "read alone reads the role's document");
        assert_eq!(resolver.resolve(&json!({ "title": "xhana read 2>&1" }), &ws, None, "roles.lead", &docs), first);
        assert_eq!(resolver.resolve(&json!({ "title": "xhana readme" }), &ws, None, "roles.lead", &docs), None);

        // The loom's message folder (with a space in its name).
        let msg_file = custom_msg.join("pear-report.md");
        let msg_call = json!({ "title": format!("Read {}", msg_file.display()), "kind": "read" });
        assert_eq!(resolver.resolve(&msg_call, &ws, Some(&custom_msg), "", &[]), Some(ToolTarget::Message { rel: "pear-report.md".into() }));
        assert_eq!(resolver.resolve(&msg_call, &ws, None, "", &[]), None, "a folder the loom does not name is no message folder");

        // A workspace file (with a space in the workspace folder's name), by title or by location.
        let src_path = ws.join("ui").join("Message.tsx");
        let src_call = json!({ "title": format!("Read {}", src_path.display()) });
        assert_eq!(resolver.resolve(&src_call, &ws, Some(&custom_msg), "", &[]), Some(ToolTarget::WorkspacePath { rel: "ui/Message.tsx".into() }));
        let located = json!({ "title": "Read", "locations": [{ "path": src_path.to_string_lossy() }] });
        assert_eq!(resolver.resolve(&located, &ws, None, "", &[]), Some(ToolTarget::WorkspacePath { rel: "ui/Message.tsx".into() }));

        // A quoted root followed by a glob, as a search titles it.
        let find_call = json!({ "title": format!("Find `{}` `**/*`", ws.join("ui").display()), "kind": "search" });
        assert_eq!(resolver.resolve(&find_call, &ws, None, "", &[]), Some(ToolTarget::WorkspacePath { rel: "ui".into() }));
    }
}
