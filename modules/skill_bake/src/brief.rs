//! The brief a seated agent session's first prompt starts with: the line that points the agent at
//! its preset's entry document, then the role it plays there.
use std::path::Path;

const MARKER: &str = "**BEFORE YOU OPERATE, MUST READ THIS SKILL FIRST**";

/// The brief for playing `role` with the skills published at `entry`.
pub fn brief(entry: &Path, role: &str) -> String {
    format!("{MARKER} {}\nrole: {role}", entry.display())
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_brief_names_the_entry_then_the_role() {
        let entry = std::path::Path::new("skills").join("SKILLs.yaml");
        assert_eq!(super::brief(&entry, "modeling"), format!("{} {}\nrole: modeling", super::MARKER, entry.display()));
    }
}
