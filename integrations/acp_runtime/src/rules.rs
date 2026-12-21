//! Where an agent keeps the command rules its own permission check reads, and the one rule the app
//! offers to add there: a single `xhana` call runs without asking, which also lets it out of the
//! agent's terminal sandbox (a sandboxed `xhana` cannot reach the host on loopback). The app adds
//! it only on the user's yes; the file and every other key in it are the user's.

use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

/// A rules file: its path under the home folder, and the keys down to its list of allow rules.
#[derive(PartialEq, Eq, Debug)]
pub struct CommandRules {
    file: &'static [&'static str],
    at: &'static [&'static str],
}

/// Antigravity's CLI settings, which `agy acp` sessions read too. The same path on every system.
pub(crate) const ANTIGRAVITY: CommandRules = CommandRules {
    file: &[".gemini", "antigravity-cli", "settings.json"],
    at: &["permissions", "allow"],
};

/// One `xhana` call and nothing else: the whole line must match, so no second command can ride
/// along (`;` `&` `|` newlines), no output can be redirected (`<` `>`), and nothing is expanded
/// (`$`, PowerShell's `(…)` and backtick). A call whose words hold any of these still asks.
pub const XHANA_RULE: &str = r"command(regex:xhana( [^;&|<>$()\x60\r\n]*)?)";

/// Why the rules could not be read or written.
#[derive(Debug, PartialEq, Eq)]
pub enum RulesError {
    /// The file is there but cannot be read or written.
    Io(String),
    /// It is not a JSON object with a list of rules where the rules go (comments, trailing commas,
    /// another shape). The app leaves such a file alone.
    Shape,
}

impl CommandRules {
    /// The rules file of the user whose home folder is `home`.
    pub fn path(&self, home: &Path) -> PathBuf {
        self.file.iter().fold(home.to_path_buf(), |path, part| path.join(part))
    }

    /// Whether the file holds [`XHANA_RULE`]. A missing file holds no rule.
    pub fn has_xhana(&self, home: &Path) -> Result<bool, RulesError> {
        Ok(self.holds(&self.read(home)?))
    }

    /// Adds [`XHANA_RULE`] to the file, keeping every other key and rule; nothing to do when it is
    /// there. The new file replaces the old in one rename, so a reader never sees half of it.
    pub fn add_xhana(&self, home: &Path) -> Result<(), RulesError> {
        let mut doc = self.read(home)?;
        if !self.with_xhana(&mut doc)? {
            return Ok(());
        }
        let path = self.path(home);
        let text = serde_json::to_string_pretty(&doc).map_err(|e| RulesError::Io(e.to_string()))? + "\n";
        let io = |e: std::io::Error| RulesError::Io(e.to_string());
        std::fs::create_dir_all(path.parent().expect("a file under home")).map_err(io)?;
        let temp = path.with_extension(format!("json.{}.tmp", std::process::id()));
        std::fs::write(&temp, text).and_then(|()| std::fs::rename(&temp, &path)).map_err(|e| {
            let _ = std::fs::remove_file(&temp);
            io(e)
        })
    }

    /// The file as JSON; an empty object when there is none.
    fn read(&self, home: &Path) -> Result<Value, RulesError> {
        match std::fs::read(self.path(home)) {
            Ok(bytes) => {
                let text = std::str::from_utf8(&bytes).map_err(|_| RulesError::Shape)?;
                let doc: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|_| RulesError::Shape)?;
                doc.is_object().then_some(doc).ok_or(RulesError::Shape)
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Value::Object(Map::new())),
            Err(e) => Err(RulesError::Io(e.to_string())),
        }
    }

    fn holds(&self, doc: &Value) -> bool {
        self.at.iter().try_fold(doc, |value, key| value.get(key))
            .and_then(Value::as_array)
            .is_some_and(|rules| rules.iter().any(|rule| rule == XHANA_RULE))
    }

    /// Puts the rule in `doc`, making the objects and list on its way when missing. True when it
    /// changed; [`RulesError::Shape`] when something on the way is not what it should be.
    pub(crate) fn with_xhana(&self, doc: &mut Value) -> Result<bool, RulesError> {
        if self.holds(doc) {
            return Ok(false);
        }
        let (list, objects) = self.at.split_last().expect("a path to the rules");
        let mut object = doc.as_object_mut().ok_or(RulesError::Shape)?;
        for key in objects {
            object = object.entry(*key).or_insert_with(|| Value::Object(Map::new())).as_object_mut().ok_or(RulesError::Shape)?;
        }
        let rules = object.entry(*list).or_insert_with(|| Value::Array(Vec::new())).as_array_mut().ok_or(RulesError::Shape)?;
        rules.push(Value::from(XHANA_RULE));
        Ok(true)
    }
}
