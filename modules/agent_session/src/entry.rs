//! The conversation: what each turn holds, and how the agent's updates build it. One prompt is
//! one turn: it opens when the prompt is sent and freezes when the agent's answer ends.

use loom_contract::{head, ChatTurn, Content, Speaker, StopReason, ToolTarget, TurnUsage};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::VecDeque;
use std::sync::Arc;

/// One entry of a turn, as the module keeps and readers render it.
#[derive(Clone, PartialEq, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AgentEntry {
    /// What was sent: its text, the files attached by path, and who sent it.
    User {
        text: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        files: Vec<String>,
        #[serde(default, skip_serializing_if = "Origin::is_user")]
        origin: Origin,
    },
    /// The agent's reply (Markdown), its streamed pieces joined.
    Message { text: String },
    Thought { text: String },
    /// A content block other than text (an image, a resource), as the protocol writes it.
    Content { from: Source, block: Value },
    /// A tool call: the protocol's tool call fields, later changes merged over the first,
    /// plus its resolved target when it reads a seat's document or touches the message folder or workspace.
    Tool {
        id: String,
        call: Value,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        target: Option<ToolTarget<String, Vec<String>>>,
    },
    /// The agent's plan entries, as the protocol writes them; the latest replaces the one before.
    Plan { entries: Value },
    /// The agent's own session could not be resumed and a new one began here: the agent does not
    /// remember the turns above. Alone in a turn of its own.
    NewSession,
    /// How the turn ended. `stop` is None when it was cut off (the agent's process ended, the
    /// app quit or crashed) before the agent finished it.
    End {
        stop: Option<StopReason>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        usage: Option<TurnUsage>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        took_ms: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at_ms: Option<u64>,
    },
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    User,
    Agent,
    Thought,
}

/// Who a prompt came from: the user typing it, or another agent's seat (by its address) asking
/// something of this one or answering it. Its kind word (the serialized `kind`) is the one name
/// the letter's head, `peek` and the screen's badge all use.
#[derive(Clone, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Origin {
    #[default]
    User,
    Request {
        from: String,
        /// Names this one request while its sender waits for the answer.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        ticket: Option<String>,
    },
    Response { from: String },
    /// One of the agent's own commands (`/compact`), run by another seat; it goes as written.
    Command { from: String },
    /// The host waking a session that stopped (its usage limit reset): the one line that starts
    /// its next turn, since the prompt it stopped on is already in its conversation.
    Resume,
    /// What the host saw of a worker seat: it stopped (failed, hit its usage limit, its agent
    /// ended). Goes to the group's root.
    Notice { from: String },
    /// The user's answer to a questionnaire the agent put to them (`xhana askuser`), by its id.
    Answer { question: String },
}

impl Origin {
    pub fn is_user(&self) -> bool {
        *self == Origin::User
    }

    /// The user wrote it: typed it, or answered the agent's questions. It starts the group's
    /// exchanges over and sets aside a scheduled retry, as anything from the user does.
    pub fn by_user(&self) -> bool {
        matches!(self, Origin::User | Origin::Answer { .. })
    }

    /// Its kind word, as serialized.
    pub fn kind(&self) -> &'static str {
        match self {
            Origin::User => "user",
            Origin::Request { .. } => "request",
            Origin::Response { .. } => "response",
            Origin::Command { .. } => "command",
            Origin::Resume => "resume",
            Origin::Notice { .. } => head::NOTICE,
            Origin::Answer { .. } => "answer",
        }
    }

    /// What it names in its head: the seat, or the questionnaire it answers.
    pub fn from(&self) -> Option<&str> {
        match self {
            Origin::Request { from, .. } | Origin::Response { from } | Origin::Command { from } | Origin::Notice { from } => Some(from),
            Origin::Answer { question } => Some(question),
            Origin::User | Origin::Resume => None,
        }
    }

    /// What an answer to it is sent to, given back as it is; none when it asks for none.
    pub(crate) fn reply_to(&self) -> Option<String> {
        let Origin::Request { from, ticket } = self else { return None };
        Some(ticket.as_ref().map_or_else(|| from.clone(), |ticket| format!("{from}{}{ticket}", crate::talk::TICKET)))
    }

    /// A letter's label for what it names, in its head; None for a prompt that goes as it is
    /// written (the user's, a command, a resume).
    pub fn label(&self) -> Option<&'static str> {
        match self {
            Origin::Request { .. } => Some(head::REPLY_TO),
            Origin::Response { .. } | Origin::Notice { .. } => Some(head::FROM),
            Origin::Answer { .. } => Some(head::QUESTION),
            Origin::User | Origin::Command { .. } | Origin::Resume => None,
        }
    }
}

pub type Turn = ChatTurn<Vec<AgentEntry>>;

/// A part of a turn a transcript can hold. Which ones a reader gets is its table ([`PEEK`],
/// [`HANDOFF`]); what is left out of every table (other content blocks, plans) is never written.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Part {
    /// What was sent, and who sent it.
    Input,
    /// What the agent said.
    Reply,
    /// What the agent thought on the way.
    Thought,
    /// The tools it ran: each one's title and status, the line a folded tool shows. What a tool
    /// read or printed is never written.
    Tool,
    /// The changes its tools made to files, as lines removed and added.
    Diff,
    /// How the turn ended.
    End,
    /// Where the agent's own session began anew.
    NewSession,
}

/// What another seat reads with `xhana peek`: a glance at where the seat is, thoughts left out.
pub(crate) const PEEK: &[Part] = &[Part::Input, Part::Reply, Part::Tool, Part::End, Part::NewSession];
/// What a new agent session of the same conversation gets first (`meta.handoff` turns, within [`crate::handoff::HANDOFF_LINES`]): the
/// reasoning too, which carries the most of where the work stands.
pub(crate) const HANDOFF: &[Part] = &[Part::Input, Part::Reply, Part::Thought, Part::Tool, Part::Diff, Part::End];

/// A turn as lines another reader gets, only the parts in `parts`.
pub(crate) fn transcript(turn: &Turn, parts: &[Part], out: &mut Vec<String>) {
    for entry in &turn.entries {
        let part = match entry {
            AgentEntry::User { .. } => Part::Input,
            AgentEntry::Message { .. } => Part::Reply,
            AgentEntry::Thought { .. } => Part::Thought,
            // A tool is its line, then what it changed: each its own part.
            AgentEntry::Tool { call, .. } => {
                if parts.contains(&Part::Tool) {
                    let field = |name| call.get(name).and_then(Value::as_str).unwrap_or_default();
                    out.push(format!("· tool: {} ({})", field("title"), field("status")));
                }
                if parts.contains(&Part::Diff) {
                    diffs(call, out);
                }
                continue;
            }
            AgentEntry::End { .. } => Part::End,
            AgentEntry::NewSession => Part::NewSession,
            AgentEntry::Content { .. } | AgentEntry::Plan { .. } => continue,
        };
        if !parts.contains(&part) {
            continue;
        }
        match entry {
            AgentEntry::User { text, origin, .. } => {
                let who = match origin.from() {
                    Some(from) => format!("{} from {from}", origin.kind()),
                    None => origin.kind().to_owned(),
                };
                let mut lines = text.lines();
                out.push(format!("> [{who}] {}", lines.next().unwrap_or_default()));
                out.extend(lines.map(|l| format!("> {l}")));
            }
            AgentEntry::Message { text } => out.extend(text.lines().map(str::to_owned)),
            AgentEntry::Thought { text } => out.extend(text.lines().map(|l| format!("~ {l}"))),
            AgentEntry::Tool { .. } => {}
            AgentEntry::End { stop, .. } => {
                let why = stop.map_or("cut off".to_owned(), |s| serde_json::to_value(s).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default());
                out.push(format!("— end ({why})"));
            }
            AgentEntry::NewSession => out.push("— new agent session".to_owned()),
            AgentEntry::Content { .. } | AgentEntry::Plan { .. } => {}
        }
    }
}

/// Lines of context kept around a change.
const DIFF_CONTEXT: usize = 3;

/// The file changes in a tool call's content, each as its path, then the lines it changed between
/// the lines both versions share at the start and end, with a few unchanged ones around. No old
/// text: the whole file is new.
fn diffs(call: &Value, out: &mut Vec<String>) {
    let Some(content) = call.get("content").and_then(Value::as_array) else { return };
    for item in content.iter().filter(|c| c.get("type").and_then(Value::as_str) == Some("diff")) {
        let text = |name| item.get(name).and_then(Value::as_str);
        let Some(after) = text("newText") else { continue };
        out.push(format!("  --- {}", text("path").unwrap_or_default()));
        let after: Vec<&str> = after.split('\n').collect();
        let Some(before) = text("oldText") else {
            out.extend(after.iter().map(|l| format!("  +{l}")));
            continue;
        };
        let before: Vec<&str> = before.split('\n').collect();
        let start = before.iter().zip(&after).take_while(|(b, a)| b == a).count();
        let same_end = before[start..].iter().rev().zip(after[start..].iter().rev()).take_while(|(b, a)| b == a).count();
        let (end_before, end_after) = (before.len() - same_end, after.len() - same_end);
        let line = |mark: char| move |l: &&str| format!("  {mark}{l}");
        out.extend(before[start.saturating_sub(DIFF_CONTEXT)..start].iter().map(line(' ')));
        out.extend(before[start..end_before].iter().map(line('-')));
        out.extend(after[start..end_after].iter().map(line('+')));
        out.extend(before[end_before..(end_before + DIFF_CONTEXT).min(before.len())].iter().map(line(' ')));
    }
}

impl AgentEntry {
    /// Lines it takes, for `chat.historyLines`.
    fn lines(&self) -> usize {
        match self {
            AgentEntry::User { text, .. } | AgentEntry::Message { text } | AgentEntry::Thought { text } => text.lines().count().max(1),
            _ => 1,
        }
    }
}

pub(crate) fn lines(turn: &Turn) -> usize {
    turn.entries.iter().map(AgentEntry::lines).sum()
}

/// A session's conversation: frozen turns, shared with readers, and the one in progress.
#[derive(Default)]
pub(crate) struct History {
    /// Changes when the conversation is replaced by a new one; readers then drop what they hold.
    pub epoch: u64,
    pub turns: Arc<VecDeque<Arc<Turn>>>,
    pub live: Option<Turn>,
    // Last publication changing each live entry. Zero marks edits waiting for publication.
    versions: Vec<u64>,
    pub next_id: u64,
    /// The message id of the last piece, so pieces of one message join and the next starts anew.
    message: Option<String>,
}

impl History {
    pub fn restore(epoch: u64, turns: Vec<Turn>) -> Self {
        let next_id = turns.last().map_or(0, |t| t.id + 1);
        Self { epoch, turns: Arc::new(turns.into_iter().map(Arc::new).collect()), next_id, ..Self::default() }
    }

    /// When the last answer ended (Unix ms).
    pub fn answered_ms(&self) -> Option<u64> {
        self.turns.iter().rev().find_map(|t| match t.entries.last() {
            Some(AgentEntry::End { at_ms, .. }) => *at_ms,
            _ => None,
        })
    }

    /// A new conversation in place of this one.
    pub fn clear(&mut self) {
        *self = Self { epoch: self.epoch + 1, ..Self::default() };
    }

    /// Opens the turn of a prompt.
    pub fn begin(&mut self, text: &str, files: &[String], origin: &Origin) {
        let id = self.next();
        let user = AgentEntry::User { text: text.to_owned(), files: files.to_vec(), origin: origin.clone() };
        self.live = Some(Turn { id, seq: Some(id), entries: vec![user] });
    }

    pub fn versions(&mut self, seq: u64) -> Vec<u64> {
        let count = self.live.as_ref().map_or(0, |t| t.entries.len());
        self.versions.resize(count, seq);
        for version in &mut self.versions {
            if *version == 0 { *version = seq; }
        }
        self.versions.clone()
    }

    fn changed(&mut self, index: usize) {
        if let Some(version) = self.versions.get_mut(index) { *version = 0; }
    }

    fn next(&mut self) -> u64 {
        self.versions.clear();
        self.message = None;
        self.next_id += 1;
        self.next_id - 1
    }

    /// The turn in progress, opened without a prompt when the agent speaks first.
    fn live(&mut self) -> &mut Turn {
        if self.live.is_none() {
            let id = self.next();
            self.live = Some(Turn { id, seq: None, entries: Vec::new() });
        }
        self.live.as_mut().unwrap()
    }

    pub fn chunk(&mut self, speaker: Speaker, message: Option<&str>, content: Content<'_>) {
        // A replayed user message starts the next turn of the replayed history.
        if speaker == Speaker::User
            && self.live.as_ref().is_some_and(|t| !matches!(t.entries.last(), Some(AgentEntry::User { .. })))
        {
            self.freeze(None);
        }
        let joins = message.is_none() || message == self.message.as_deref();
        self.message = message.map(str::to_owned);
        let entries = &mut self.live().entries;
        let text = match content {
            Content::Text(text) => text,
            Content::Other(block) => {
                let from = match speaker {
                    Speaker::User => Source::User,
                    Speaker::Agent => Source::Agent,
                    Speaker::Thought => Source::Thought,
                };
                entries.push(AgentEntry::Content { from, block: serde_json::from_str(block).unwrap_or(Value::Null) });
                return;
            }
        };
        match (speaker, entries.last_mut()) {
            (Speaker::Agent, Some(AgentEntry::Message { text: last }))
            | (Speaker::Thought, Some(AgentEntry::Thought { text: last }))
            | (Speaker::User, Some(AgentEntry::User { text: last, .. }))
                if joins => {
                    last.push_str(text);
                    let index = entries.len() - 1;
                    self.changed(index);
                }
            (Speaker::Agent, _) => entries.push(AgentEntry::Message { text: text.to_owned() }),
            (Speaker::Thought, _) => entries.push(AgentEntry::Thought { text: text.to_owned() }),
            (Speaker::User, _) => entries.push(AgentEntry::User { text: text.to_owned(), files: Vec::new(), origin: Origin::User }),
        }
    }

    /// A tool call starts, or what changed in it is merged over what it had; returns the merged call.
    /// The running turn's tool call `id`, as last told.
    pub fn call(&self, id: &str) -> Option<&Value> {
        self.live.as_ref()?.entries.iter().rev().find_map(|e| match e {
            AgentEntry::Tool { id: known, call, .. } if known == id => Some(call),
            _ => None,
        })
    }

    pub fn tool(&mut self, id: &str, fields: &str, resolve: impl FnOnce(&Value) -> Option<ToolTarget<String, Vec<String>>>) {
        let fields: Value = serde_json::from_str(fields).unwrap_or(Value::Null);
        let entries = &mut self.live().entries;
        let known = entries.iter_mut().enumerate().rev().find_map(|(i, e)| match e {
            AgentEntry::Tool { id: known, call, target } if known == id => Some((i, call, target)),
            _ => None,
        });
        match (known, fields) {
            (Some((i, Value::Object(call), target)), Value::Object(change)) => {
                call.extend(change);
                let merged = Value::Object(call.clone());
                if let Some(resolved) = resolve(&merged) {
                    *target = Some(resolved);
                }
                self.changed(i);
            }
            (Some((i, call, target)), fields) => {
                *call = fields;
                *target = resolve(call);
                self.changed(i);
            }
            (None, call) => {
                let target = resolve(&call);
                entries.push(AgentEntry::Tool { id: id.to_owned(), call, target });
            }
        }
    }

    pub fn plan(&mut self, entries: &str) {
        let plan = AgentEntry::Plan { entries: serde_json::from_str(entries).unwrap_or(Value::Null) };
        let turn = self.live();
        match turn.entries.iter().position(|e| matches!(e, AgentEntry::Plan { .. })) {
            Some(i) => {
                turn.entries[i] = plan;
                self.changed(i);
            }
            None => turn.entries.push(plan),
        }
    }

    /// Freezes the turn in progress, closed with `end` when given, and returns it.
    pub fn freeze(&mut self, end: Option<AgentEntry>) -> Option<Arc<Turn>> {
        let mut turn = self.live.take()?;
        turn.entries.extend(end);
        let turn = Arc::new(turn);
        Arc::make_mut(&mut self.turns).push_back(turn.clone());
        self.message = None;
        Some(turn)
    }

    /// Marks where a new agent session takes over from one that could not be resumed.
    pub fn mark_new_session(&mut self) -> Arc<Turn> {
        let id = self.next();
        let turn = Arc::new(Turn { id, seq: None, entries: vec![AgentEntry::NewSession] });
        Arc::make_mut(&mut self.turns).push_back(turn.clone());
        turn
    }

    /// Drops the oldest turns past `max_lines`, keeping the newest. True when any went.
    pub fn evict(&mut self, max_lines: usize) -> bool {
        let mut total: usize = self.turns.iter().map(|t| lines(t)).sum();
        let mut gone = false;
        while total > max_lines && self.turns.len() > 1 {
            let turns = Arc::make_mut(&mut self.turns);
            total -= turns.pop_front().map_or(0, |t| lines(&t));
            gone = true;
        }
        gone
    }
}
