//! The commands entered at a terminal tab's prompt, oldest first, each kept once. Every terminal tab
//! and every device shares the one list.

use serde::{Deserialize, Serialize};

/// Commands kept; the oldest beyond this are dropped.
pub const MAX_COMMANDS: usize = 500;
const MAX_LENGTH: usize = 4096;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(transparent)]
pub struct History(Vec<String>);

/// The command as kept; None for what is not kept: nothing, more than one line, too long.
fn kept(command: &str) -> Option<&str> {
    let command = command.trim();
    (!command.is_empty() && command.chars().count() <= MAX_LENGTH && !command.chars().any(char::is_control)).then_some(command)
}

impl History {
    /// Adds a command as the newest. One typed after a space is the user's to keep out, as in a shell.
    /// False when the list stays as it was.
    pub fn add(&mut self, command: &str) -> bool {
        if command.starts_with(' ') {
            return false;
        }
        let Some(command) = kept(command) else { return false };
        if self.0.last().is_some_and(|last| last == command) {
            return false;
        }
        self.0.retain(|c| c != command);
        self.0.push(command.to_owned());
        if self.0.len() > MAX_COMMANDS {
            self.0.drain(..self.0.len() - MAX_COMMANDS);
        }
        true
    }

    /// Rewrites `from` where it stands. Another entry that already reads `to` gives way.
    pub fn edit(&mut self, from: &str, to: &str) -> Result<(), &'static str> {
        let to = kept(to).ok_or("COMMAND")?;
        if !self.0.iter().any(|c| c == from) {
            return Err("GONE");
        }
        self.0.retain(|c| c == from || c != to);
        if let Some(entry) = self.0.iter_mut().find(|c| *c == from) {
            to.clone_into(entry);
        }
        Ok(())
    }

    pub fn remove(&mut self, command: &str) {
        self.0.retain(|c| c != command);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn history(commands: &[&str]) -> History {
        let mut history = History::default();
        for command in commands {
            history.add(command);
        }
        history
    }

    #[test]
    fn a_command_entered_again_becomes_the_newest() {
        assert_eq!(history(&["a", "b", " a", "a "]), History(vec!["b".into(), "a".into()]));
    }

    #[test]
    fn what_is_no_command_is_left_out() {
        let mut h = history(&["ls"]);
        for command in ["", "  ", " secret", "two\nlines", "ls", &"x".repeat(MAX_LENGTH + 1)] {
            assert!(!h.add(command), "{command:?}");
        }
        assert_eq!(h, history(&["ls"]));
    }

    #[test]
    fn keeps_the_newest() {
        let mut h = History::default();
        for i in 0..MAX_COMMANDS + 3 {
            h.add(&format!("c{i}"));
        }
        assert_eq!((h.0.len(), h.0[0].as_str()), (MAX_COMMANDS, "c3"));
    }

    #[test]
    fn an_edit_stays_in_place_and_is_unique() {
        let mut h = history(&["a", "b", "c"]);
        h.edit("a", " c ").unwrap();
        assert_eq!(h, history(&["c", "b"]));
        h.edit("b", "b").unwrap();
        assert_eq!(h, history(&["c", "b"]));
        assert_eq!(h.edit("gone", "x"), Err("GONE"));
        assert_eq!(h.edit("b", " "), Err("COMMAND"));
        h.remove("c");
        assert_eq!(serde_json::to_string(&h).unwrap(), r#"["b"]"#);
    }
}
