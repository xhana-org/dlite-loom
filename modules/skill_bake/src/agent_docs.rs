//! The line in an agent's base documents (`CLAUDE.md`, `AGENTS.md`) that points it at the
//! installed entry document, so an agent started in a worktree reads the skill set first.
use std::path::{Path, PathBuf};

/// The base documents agent CLIs read at the root of a worktree.
pub const AGENT_DOCS: [&str; 2] = ["CLAUDE.md", "AGENTS.md"];
/// The installed entry document, relative to the user's home folder.
pub const ENTRY_INSTALL: [&str; 4] = [".xhana-labs", "d-light-paseo", "skills", "SKILLs.yaml"];
const MARKER: &str = "**BEFORE YOU OPERATE, MUST READ THIS SKILL FIRST**";

pub fn installed_entry(home: &Path) -> PathBuf {
    ENTRY_INSTALL.iter().fold(home.to_path_buf(), |path, part| path.join(part))
}

/// `text` with its entry line pointing at `entry`: the first marked line is replaced, else the
/// line goes on top. `None` when the text already points there. A missing document is `None` text.
pub fn point_to_entry(text: Option<&str>, entry: &str) -> Option<String> {
    let line = format!("{MARKER} {entry}");
    let Some(text) = text else { return Some(line + "\n") };
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut at = 0;
    for current in text.split_inclusive('\n') {
        let body = current.trim_end_matches(['\r', '\n']);
        if body.trim_start().starts_with(MARKER) {
            if body == line {
                return None;
            }
            return Some(format!("{}{line}{}", &text[..at], &text[at + body.len()..]));
        }
        at += current.len();
    }
    Some(format!("{line}{newline}{newline}{text}"))
}

/// Points every base document under `root` at `entry`, creating the missing ones. `read` gives
/// `None` for a missing file.
pub fn point_agent_docs<E>(
    root: &Path,
    entry: &Path,
    read: impl Fn(&Path) -> Result<Option<String>, E>,
    write: impl Fn(&Path, &str) -> Result<(), E>,
) -> Result<(), E> {
    let entry = entry.display().to_string();
    for name in AGENT_DOCS {
        let path = root.join(name);
        if let Some(next) = point_to_entry(read(&path)?.as_deref(), &entry) {
            write(&path, &next)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::point_to_entry;

    #[test]
    fn the_entry_line_is_replaced_inserted_or_created() {
        let entry = "C:\\skills\\SKILLs.yaml";
        let line = format!("{} {entry}", super::MARKER);
        assert_eq!(point_to_entry(None, entry), Some(line.clone() + "\n"));
        assert_eq!(point_to_entry(Some("# Title\r\nbody\r\n"), entry),
            Some(format!("{line}\r\n\r\n# Title\r\nbody\r\n")));
        let old = format!("# Title\n\n{} ~/old.yaml and follow it.\nrest\n", super::MARKER);
        assert_eq!(point_to_entry(Some(&old), entry), Some(format!("# Title\n\n{line}\nrest\n")));
        assert_eq!(point_to_entry(Some(&format!("# T\r\n{line}\r\n")), entry), None);
    }
}
