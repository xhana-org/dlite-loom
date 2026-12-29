//! A session on disk, so it outlives the app: `meta.json` (which agent, where, its session id),
//! `turns.jsonl` (frozen turns, one per line, appended as they freeze) and `pending.json` (the
//! turn in progress, rewritten as it grows). Written only under the session's lock.

use crate::{Seat, Setting};
use crate::ask::Questionnaire;
use crate::entry::{AgentEntry, Turn};
use loom_storage_io::{append_line, replace};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub(crate) struct Meta {
    pub agent: String,
    /// The account its agent signs in with: 0 for the agent's own (`loom_contract::Account`).
    #[serde(default, skip_serializing_if = "is_zero_u8")]
    pub account: u8,
    /// Where it goes on when its account stops at its usage limit, as its group's root set it.
    /// None: as the settings say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relay: Option<Relay>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub directory: PathBuf,
    /// The agent's own session id, to load it again.
    #[serde(default)]
    pub session: Option<String>,
    #[serde(default)]
    pub epoch: u64,
    /// Options chosen for this session (e.g. model, thought_level), re-applied on resume.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub settings: Vec<Setting>,
    /// Reattach only to the same execution generation on restore.
    pub binding: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub membership: Option<loom_contract::Membership<String>>,
    #[serde(default)]
    pub owner_device: Option<String>,
    #[serde(skip)]
    pub seat: Option<Seat>,
    /// The agent's current session received the seat's brief.
    #[serde(default)]
    pub briefed: bool,
    /// Seat-visible baked documents at the last brief or update notice.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub documents: super::DocumentVersions,
    /// Reapply a setup brief on load. A brief in conversation history stays there.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub system_brief: bool,
    /// The agent's current session is a new one on a conversation another session had: its first
    /// prompt starts with that conversation's last this many turns (0: none).
    #[serde(default, skip_serializing_if = "is_zero_u32")]
    pub handoff: u32,
    /// Questionnaires waiting on the user, oldest first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub questions: Vec<Questionnaire>,
    /// Questionnaires asked so far, for the next one's id.
    #[serde(default, skip_serializing_if = "is_zero")]
    pub asked: u64,
    /// Tokens in the context window, and its size, as the agent last reported them.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<(u64, u64)>,
    /// Its agent offers `/compact`, as last reported: known while the agent sleeps.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub compacts: bool,
}

/// A relay at the usage limit as set for one session: where it goes on, as a relay target word
/// (`crate::read_target`; None: nowhere), and how many of its last turns the new agent session
/// there gets (None: the settings').
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
pub(crate) struct Relay {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub turns: Option<u32>,
}


fn is_zero(n: &u64) -> bool {
    *n == 0
}

fn is_zero_u32(n: &u32) -> bool {
    *n == 0
}

fn is_zero_u8(n: &u8) -> bool {
    *n == 0
}

/// A session id the agent gave, safe to keep and send back: plain characters, bounded length.
pub(crate) fn valid_external_id(id: &str) -> bool {
    (1..=128).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.:".contains(&b))
}

pub(crate) struct Saved {
    dir: PathBuf,
    /// Turns in `turns.jsonl`, kept or not: past twice the kept ones, the file is rewritten.
    on_disk: usize,
}

type Result<T> = std::io::Result<T>;

impl Saved {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir, on_disk: 0 }
    }

    fn file(&self, name: &str) -> PathBuf {
        self.dir.join(name)
    }

    pub fn read_meta(&self) -> Option<Meta> {
        serde_json::from_slice(&std::fs::read(self.file("meta.json")).ok()?).ok()
    }

    /// The session saved in `dir`, its frozen turns in order, or None when there is none or its
    /// meta cannot be read. Repairs what a crash left: a torn or unreadable line is dropped, a turn
    /// written twice is kept once, and a turn left in progress becomes a frozen turn marked cut
    /// off, unless it was already frozen.
    pub fn restore(dir: &Path) -> Option<(Saved, Meta, Vec<Turn>)> {
        let mut saved = Saved::new(dir.to_path_buf());
        let mut meta = saved.read_meta()?;
        meta.session = meta.session.filter(|id| valid_external_id(id));

        let text = std::fs::read(saved.file("turns.jsonl")).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
        let mut turns = BTreeMap::new();
        let mut repaired = false;
        for line in text.lines().filter(|l| !l.trim().is_empty()) {
            match serde_json::from_str::<Turn>(line) {
                Ok(turn) if !turns.contains_key(&turn.id) => {
                    turns.insert(turn.id, turn);
                }
                _ => repaired = true,
            }
        }
        let pending = std::fs::read(saved.file("pending.json")).ok().and_then(|b| serde_json::from_slice::<Turn>(&b).ok());
        if let Some(mut turn) = pending
            && let std::collections::btree_map::Entry::Vacant(slot) = turns.entry(turn.id)
        {
            if !matches!(turn.entries.last(), Some(AgentEntry::End { .. })) {
                turn.entries.push(AgentEntry::End { stop: None, usage: None, took_ms: None, at_ms: None });
            }
            slot.insert(turn);
            repaired = true;
        }
        let turns: Vec<Turn> = turns.into_values().collect();
        if repaired {
            saved.rewrite(turns.iter()).ok()?;
        }
        saved.on_disk = turns.len();
        let _ = std::fs::remove_file(saved.file("pending.json"));
        Some((saved, meta, turns))
    }

    pub fn meta(&self, meta: &Meta) -> Result<()> {
        replace(&self.file("meta.json"), &serde_json::to_vec_pretty(meta)?)
    }

    /// Adds a frozen turn and drops the copy of it in progress.
    pub fn append(&mut self, turn: &Turn) -> Result<()> {
        append_line(&self.file("turns.jsonl"), &serde_json::to_vec(turn)?)?;
        self.on_disk += 1;
        self.clear_pending()
    }

    pub fn pending(&self, turn: &Turn) -> Result<()> {
        replace(&self.file("pending.json"), &serde_json::to_vec(turn)?)
    }

    fn clear_pending(&self) -> Result<()> {
        match std::fs::remove_file(self.file("pending.json")) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    /// Rewrites `turns.jsonl` once it holds over twice the turns kept.
    pub fn compact<'a>(&mut self, kept: impl ExactSizeIterator<Item = &'a Turn>) -> Result<()> {
        if self.on_disk > kept.len() * 2 + 8 {
            self.rewrite(kept)?;
        }
        Ok(())
    }

    /// Writes `turns.jsonl` anew with exactly `turns`.
    pub fn rewrite<'a>(&mut self, turns: impl Iterator<Item = &'a Turn>) -> Result<()> {
        let mut text = Vec::new();
        let mut count = 0;
        for turn in turns {
            text.extend(serde_json::to_vec(turn)?);
            text.push(b'\n');
            count += 1;
        }
        replace(&self.file("turns.jsonl"), &text)?;
        self.on_disk = count;
        Ok(())
    }

    /// Forgets the conversation for a new one.
    pub fn reset(&mut self) -> Result<()> {
        self.rewrite(std::iter::empty())?;
        self.clear_pending()
    }
}

/// Deletes a closed session's folder.
pub(crate) fn remove(dir: &Path) -> std::result::Result<(), &'static str> {
    match std::fs::remove_dir_all(dir) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(_) => Err("SESSION_REMOVE"),
    }
}
