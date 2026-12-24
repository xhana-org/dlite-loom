//! What the user last used: models, newest first, and the role of the last session they started. The
//! start panel, the model dialog and a question for a model open on it. Sessions agents open leave no trace here.

use crate::lock;
use loom_contract::BUILTIN;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

/// Models kept, besides the last one of each agent, which always stays.
const KEPT: usize = 8;
/// The role of a session with no seat.
const STANDALONE: &str = "standalone";

/// As kept on disk and as the app's screens read it.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub(crate) struct Used {
    /// Model keys, the last used first.
    pub models: Vec<String>,
    /// The role last started with; none until the user has started a session.
    pub role: Option<String>,
}

fn agent(key: &str) -> &str {
    key.split_once('/').map_or(key, |(agent, _)| agent)
}

impl Used {
    fn put(&mut self, key: String) {
        // The model just started on, now that its agent said at which effort: one use, not two.
        if self.models.first().is_some_and(|last| key.strip_prefix(last.as_str()).is_some_and(|rest| rest.starts_with('/'))) {
            self.models.remove(0);
        }
        self.models.retain(|k| *k != key);
        self.models.insert(0, key);
        while self.models.len() > KEPT {
            let spare = (0..self.models.len()).rev().find(|&at| self.models[..at].iter().any(|k| agent(k) == agent(&self.models[at])));
            let Some(at) = spare else { break };
            self.models.remove(at);
        }
    }
}

pub(crate) struct Recent {
    path: PathBuf,
    used: Mutex<Used>,
}

impl Recent {
    pub fn open(path: PathBuf) -> Self {
        let used = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Self { path, used: Mutex::new(used) }
    }

    pub fn used(&self) -> Used {
        lock(&self.used).clone()
    }

    fn change(&self, change: impl FnOnce(&mut Used)) -> bool {
        let mut used = lock(&self.used);
        let before = used.clone();
        change(&mut used);
        if *used == before {
            return false;
        }
        if let Ok(bytes) = serde_json::to_vec_pretty(&*used) {
            let _ = loom_storage_io::replace(&self.path, &bytes);
        }
        true
    }

    /// The user talks to an agent on model `key`; true when that is news.
    pub fn model(&self, key: String) -> bool {
        self.change(|used| used.put(key))
    }

    /// The user started a session in a seat of preset `preset` as `role`, or with no seat; true when that is news.
    pub fn role(&self, seat: Option<(&str, &str)>) -> bool {
        match seat {
            Some((BUILTIN, _)) => false,
            Some((_, role)) => self.change(|used| used.role = Some(role.to_owned())),
            None => self.change(|used| used.role = Some(STANDALONE.to_owned())),
        }
    }
}

/// The model to open on for a role that prefers `role`: the last used of those, else the role's first;
/// for one that prefers none, the last used of all.
pub(crate) fn pick<'a>(recent: &'a [String], role: &'a [String]) -> Option<&'a String> {
    recent.iter().find(|key| role.contains(key)).or(role.first()).or(recent.first())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn keys(all: &[&str]) -> Vec<String> {
        all.iter().map(|k| (*k).to_owned()).collect()
    }

    #[test]
    fn a_role_opens_on_the_last_used_of_its_models() {
        let recent = keys(&["codex/sol/high", "claude/opus/high", "claude/sonnet"]);
        let picked = |recent: &[String], role: &[&str]| pick(recent, &keys(role)).cloned();
        assert_eq!(picked(&recent, &["claude/sonnet", "claude/opus/high"]).as_deref(), Some("claude/opus/high"));
        assert_eq!(picked(&recent, &["agy/neon", "agy/carbon"]).as_deref(), Some("agy/neon"), "none of them used yet");
        assert_eq!(picked(&recent, &[]).as_deref(), Some("codex/sol/high"), "a role that prefers none");
        assert_eq!(picked(&[], &["agy/neon"]).as_deref(), Some("agy/neon"));
        assert_eq!(picked(&[], &[]), None);
    }

    #[test]
    fn every_agent_keeps_its_last_model() {
        let mut used = Used::default();
        used.put("codex/sol/high".into());
        for n in 0..20 {
            used.put(format!("claude/m{n}"));
        }
        assert_eq!(used.models.len(), KEPT);
        assert_eq!(used.models[0], "claude/m19");
        assert_eq!(used.models[KEPT - 1], "codex/sol/high");
        used.put("claude/m18".into());
        assert_eq!((used.models[0].as_str(), used.models.len()), ("claude/m18", KEPT), "used again, it moves up");
        used.put("claude/m18/high".into());
        assert_eq!((used.models[0].as_str(), used.models[1].as_str()), ("claude/m18/high", "claude/m19"), "its effort comes with the first answer");
    }
}
