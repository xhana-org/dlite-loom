//! What readers see of a session: an immutable snapshot replaced whole on each publish. A reader
//! clones the snapshot's `Arc` under a short lock and answers from it, so it never waits on the
//! agent or the session, and sees a turn either frozen or live, never half of each.

use crate::ask::Questionnaire;
use crate::entry::{AgentEntry, Origin, Turn};
use loom_contract::{AgentCapabilities, AgentError, ChatCursor, ChatHistory, ChatTextCursor, ChatTextKind, ChatUpdate, ChatWindow, PermissionKind, TurnUsage};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, VecDeque};
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

/// Active chat tabs on one connection. A reader may follow a draft before a session exists.
#[derive(Default)]
pub struct ChatReaders(std::sync::Mutex<HashMap<String, Option<Subscription>>>);

struct Subscription(Box<dyn Fn() + Send + Sync>);
impl Drop for Subscription {
    fn drop(&mut self) { (self.0)(); }
}

impl ChatReaders {
    const LIMIT: usize = 32;

    pub fn follow(&self, tab: String) -> Result<(), &'static str> {
        self.subscribe(tab, || None)
    }

    pub(super) fn subscribe(&self, tab: String, start: impl FnOnce() -> Option<Box<dyn Fn() + Send + Sync>>) -> Result<(), &'static str> {
        if tab.is_empty() || tab.len() > 256 { return Err("SIZE"); }
        let mut tabs = crate::lock(&self.0);
        if tabs.len() >= Self::LIMIT && !tabs.contains_key(&tab) { return Err("SIZE"); }
        tabs.entry(tab).or_insert_with(|| start().map(Subscription));
        Ok(())
    }

    pub fn release(&self, tab: &str) {
        crate::lock(&self.0).remove(tab);
    }

    pub fn follows(&self, tab: &str) -> bool {
        crate::lock(&self.0).contains_key(tab)
    }
}

/// Frozen turns a reader lacks, and the turn in progress when it changed since the reader's `tail`.
/// Interactive reads can replace `tail` with a patch against the reader’s live turn.
pub type ChatView = ChatUpdate<Vec<Arc<Turn>>, Arc<Turn>>;

/// One read: the conversation the reader lacks, and the session's status when it changed too.
#[derive(Clone, Debug, Serialize)]
pub struct Reading {
    #[serde(flatten)]
    pub chat: ChatView,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub patch: Option<LivePatch>,
    pub status: Option<Arc<Status>>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum State {
    /// Starting the agent and opening its session; prompts sent now wait in the queue.
    #[default]
    Starting,
    Idle,
    Running,
    /// A tool waits for the user to allow it.
    AwaitingPermission,
    Cancelling,
    /// The agent's process is gone; reopening the session reconnects it.
    Ended,
}

/// A session setting the agent offers, as last reported.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct OptionInfo {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// `model`, `thought_level`, `mode`, `speed`, … — what the option is, whatever its id.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub current: OptionValue,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub choices: Vec<ChoiceInfo>,
    /// IDs the picker must also omit when restoring a previously picked model.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub excluded: Vec<String>,
}

#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct ChoiceInfo {
    pub value: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// Typed in by the user and accepted by the agent, though the agent does not list it.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub custom: bool,
    /// On a model, for reading: the efforts it takes, as the agent said while on it (empty: none).
    /// None until the agent has been on it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub efforts: Option<Vec<ChoiceInfo>>,
}

/// A setting's value: one of its choices, or on/off.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(untagged)]
pub enum OptionValue {
    Choice(String),
    Flag(bool),
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct CommandInfo {
    pub name: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

/// A tool waiting for the user's answer.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
pub struct PermissionAsk {
    pub request: u64,
    /// The protocol's tool call, as the agent sent it.
    pub tool: Value,
    pub choices: Vec<PermissionChoiceInfo>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct PermissionChoiceInfo {
    pub id: String,
    pub name: String,
    pub kind: PermissionKind,
}

/// A worker seat's permission requests and questionnaires, shown with its group's root.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct SeatAsks {
    pub tab: String,
    pub role: String,
    pub address: String,
    pub permissions: Vec<PermissionAsk>,
    pub questions: Vec<Questionnaire>,
}

/// What the sidebar shows of a session without reading it: whether it works, whether it (or a
/// worker seat of its group) waits on the user, and when its last answer ended.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
pub struct Activity {
    pub busy: bool,
    pub waiting: bool,
    pub answered_ms: Option<u64>,
}

impl Activity {
    pub fn of(status: &Status) -> Self {
        Self {
            busy: matches!(status.state, State::Starting | State::Running | State::AwaitingPermission | State::Cancelling),
            waiting: !status.permissions.is_empty() || !status.questions.is_empty() || !status.workers.is_empty(),
            answered_ms: status.metrics.answered_ms,
        }
    }
}

/// A prompt waiting in the queue, or handed back unsent: its text and who sent it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Waiting {
    pub text: String,
    #[serde(skip_serializing_if = "Origin::is_user")]
    pub origin: Origin,
}

/// Prompts that never reached the agent (queued when the turn was cancelled or the agent ended),
/// for the user to take back. `seq` grows with each batch.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize)]
pub struct Unsent {
    pub seq: u64,
    pub prompts: Vec<Waiting>,
}

/// What is known of the session's use, only as the agent reports it (None: not reported).
#[derive(Clone, PartialEq, Debug, Default, Serialize)]
pub struct Metrics {
    /// Tokens in the context window, and its size.
    pub context: Option<(u64, u64)>,
    /// The session's cost so far: amount and currency.
    pub cost: Option<(f64, String)>,
    /// What the last finished turn used.
    pub last: Option<TurnUsage>,
    /// When the last prompt went out and its answer ended (Unix ms), and how long that took.
    pub sent_ms: Option<u64>,
    pub answered_ms: Option<u64>,
    pub took_ms: Option<u64>,
}

/// The session as a whole, apart from its conversation.
#[derive(Clone, PartialEq, Debug, Serialize)]
pub struct Status {
    pub agent: String,
    /// The account its agent signs in with: 0 for the agent's own.
    pub account: u8,
    pub directory: PathBuf,
    pub state: State,
    /// Idle with its agent's process let go; the next prompt starts it again. For its peers.
    #[serde(skip)]
    pub dormant: bool,
    pub error: Option<AgentError<String>>,
    pub capabilities: Option<AgentCapabilities>,
    /// After reopening: whether the agent's own session came back (false: a new one was started).
    pub resumed: Option<bool>,
    /// Unix seconds when a rate-limited prompt is scheduled to auto-retry.
    pub scheduled_at: Option<i64>,
    pub title: Option<String>,
    pub options: Vec<OptionInfo>,
    pub commands: Vec<CommandInfo>,
    pub permissions: Vec<PermissionAsk>,
    /// Questionnaires its agent put to the user, waiting on an answer.
    pub questions: Vec<Questionnaire>,
    /// The group's worker seats with something waiting on the user: a root shows them as its own.
    pub workers: Vec<SeatAsks>,
    /// Where the session sits among the agents that talk; None for a session on its own.
    pub role: Option<String>,
    pub address: Option<String>,
    pub queued: Vec<Waiting>,
    pub unsent: Unsent,
    pub metrics: Metrics,
}

/// Replacements by index, including any entries appended since `base`.
#[derive(Clone, Debug, Serialize)]
pub struct LivePatch {
    pub base: u64,
    pub id: u64,
    pub len: usize,
    pub entries: Vec<(usize, AgentEntry)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub append: Option<(ChatTextCursor, String)>,
}

fn text_cursor(turn: &Turn) -> Option<ChatTextCursor> {
    let (kind, bytes) = match turn.entries.last()? {
        AgentEntry::Message { text } => (ChatTextKind::Message, text.len()),
        AgentEntry::Thought { text } => (ChatTextKind::Thought, text.len()),
        _ => return None,
    };
    Some(ChatTextCursor { index: turn.entries.len() - 1, kind, bytes })
}

impl LivePatch {
    /// Only patches computed from this very snapshot can be applied here.
    fn apply(self, turn: &mut Turn) {
        debug_assert_eq!(turn.id, self.id);
        if let Some((at, suffix)) = self.append {
            match &mut turn.entries[at.index] {
                AgentEntry::Message { text } | AgentEntry::Thought { text } => text.push_str(&suffix),
                _ => unreachable!("text cursor on a non-text entry"),
            }
        }
        for (index, entry) in self.entries {
            if index == turn.entries.len() { turn.entries.push(entry); }
            else { turn.entries[index] = entry; }
        }
        debug_assert_eq!(turn.entries.len(), self.len);
    }

    fn since(live: &Turn, versions: &[u64], base: u64, text: Option<ChatTextCursor>) -> Self {
        let mut patch = Self { base, id: live.id, len: live.entries.len(), entries: Vec::new(), append: None };
        for (index, &version) in versions.iter().enumerate() {
            if version <= base { continue; }
            let entry = &live.entries[index];
            // History::chunk only extends the reader's final text entry. Later entries may
            // already exist if several publications passed between reads.
            if let Some(at) = text.filter(|at| at.index == index && at.bytes > 0) {
                let source = match (at.kind, entry) {
                    (ChatTextKind::Message, AgentEntry::Message { text })
                    | (ChatTextKind::Thought, AgentEntry::Thought { text }) => Some(text),
                    _ => None,
                };
                if let Some(suffix) = source.and_then(|s| s.get(at.bytes..)).filter(|s| !s.is_empty()) {
                    patch.append = Some((at, suffix.to_owned()));
                    continue;
                }
            }
            patch.entries.push((index, entry.clone()));
        }
        patch
    }
}

const PAGE_TURNS: usize = 8;

pub(crate) struct Published {
    pub versions: Vec<u64>,
    pub epoch: u64,
    pub turns: Arc<VecDeque<Arc<Turn>>>,
    /// The id the next frozen turn gets, which is `first` when none is kept.
    pub next_id: u64,
    pub seq: u64,
    pub live: Option<Arc<Turn>>,
    pub status: Arc<Status>,
    /// Where the snapshot this one replaced stood, for `ChatStore::step`; set by `ChatStore::publish`.
    pub base: Option<Base>,
}

/// What a reader caught up with a snapshot holds of it.
#[derive(Clone, Copy)]
pub(crate) struct Base {
    epoch: u64,
    seq: u64,
    /// The newest frozen turn.
    turn: Option<u64>,
    live: Option<(u64, Option<ChatTextCursor>)>,
}

/// The readers' side of a session.
pub(crate) struct ChatStore(RwLock<Arc<Published>>);

impl ChatStore {
    pub fn new(first: Published) -> Self {
        Self(RwLock::new(Arc::new(first)))
    }

    fn snapshot(&self) -> Arc<Published> {
        self.0.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// The session lock serializes writers. Reuse an unobserved live turn with the same
    /// delta as a remote reader. Never edit a turn still held by a reader.
    pub fn publish(&self, mut next: Published, live: Option<&Turn>) {
        next.base = {
            let p = self.snapshot();
            Some(Base { epoch: p.epoch, seq: p.seq, turn: p.turns.back().map(|t| t.id), live: p.live.as_ref().map(|t| (t.id, text_cursor(t))) })
        };
        if let Some(source) = live {
            let previous = self.snapshot();
            let prior = previous.live.as_ref().filter(|t| previous.epoch == next.epoch && t.id == source.id);
            if let Some(turn) = prior {
                if !next.versions.iter().any(|&v| v > previous.seq) {
                    next.live = Some(turn.clone());
                } else if Arc::strong_count(turn) == 1 {
                    let patch = LivePatch::since(source, &next.versions, previous.seq, text_cursor(turn));
                    drop(previous);
                    let mut slot = self.0.write().unwrap_or_else(|e| e.into_inner());
                    if let Some(old) = Arc::get_mut(&mut slot)
                        && let Some(turn) = old.live.as_mut().and_then(Arc::get_mut)
                    {
                        patch.apply(turn);
                        next.live = old.live.take();
                        let retired = std::mem::replace(&mut *slot, Arc::new(next));
                        drop(slot);
                        drop(retired);
                        return;
                    }
                }
            }
            if next.live.is_none() { next.live = Some(Arc::new(source.clone())); }
        }
        let mut slot = self.0.write().unwrap_or_else(|e| e.into_inner());
        let retired = std::mem::replace(&mut *slot, Arc::new(next));
        drop(slot);
        drop(retired);
    }

    pub fn status(&self) -> Arc<Status> {
        self.snapshot().status.clone()
    }

    /// The last publish as a step: what a reader caught up with the snapshot before it lacks, and that
    /// snapshot's `seq`. None when the conversation started over (a new epoch), which only a read can bring.
    pub fn step(&self) -> Option<(u64, Reading)> {
        let p = self.snapshot();
        let base = p.base.filter(|b| b.epoch == p.epoch)?;
        let first = p.turns.front().map_or(p.next_id, |t| t.id);
        let start = base.turn.map_or(0, |id| p.turns.partition_point(|t| t.id <= id));
        let mut tail = p.live.clone();
        let mut patch = None;
        if let (Some(live), Some((id, text))) = (&tail, base.live)
            && live.id == id
        {
            patch = Some(LivePatch::since(live, &p.versions, base.seq, text));
            tail = None;
        }
        Some((base.seq, Reading {
            chat: ChatUpdate {
                history: ChatHistory { epoch: p.epoch, first, turns: p.turns.range(start..).cloned().collect() },
                seq: p.seq,
                tail,
            },
            patch,
            status: Some(p.status.clone()),
        }))
    }

    /// What a reader holding `cursor` lacks.
    pub fn read(&self, cursor: ChatCursor) -> Reading {
        self.read_window(cursor, None)
    }

    pub fn read_window(&self, cursor: ChatCursor, window: Option<ChatWindow>) -> Reading {
        let p = self.snapshot();
        let first = p.turns.front().map_or(p.next_id, |t| t.id);
        let same = cursor.epoch == p.epoch;
        let before = window.and_then(|w| w.before);
        let end = before.map_or(p.turns.len(), |id| p.turns.partition_point(|t| t.id < id));
        let start = if before.is_some() {
            end.saturating_sub(PAGE_TURNS)
        } else if let Some(id) = cursor.turn.filter(|_| same) {
            p.turns.partition_point(|t| t.id <= id)
        } else if window.is_some() {
            end.saturating_sub(PAGE_TURNS)
        } else {
            0
        };
        let changed = before.is_none() && (!same || cursor.tail != p.seq);
        let mut tail = changed.then(|| p.live.clone()).flatten();
        let mut patch = None;
        if let (Some(live), Some(id)) = (&tail, window.and_then(|w| w.live))
            && same && id == live.id && cursor.tail < p.seq
        {
            patch = Some(LivePatch::since(live, &p.versions, cursor.tail, window.and_then(|w| w.text)));
            tail = None;
        }
        Reading {
            chat: ChatUpdate {
                history: ChatHistory { epoch: p.epoch, first, turns: p.turns.range(start..end).cloned().collect() },
                seq: p.seq,
                tail,
            },
            patch,
            status: changed.then(|| p.status.clone()),
        }
    }
}
