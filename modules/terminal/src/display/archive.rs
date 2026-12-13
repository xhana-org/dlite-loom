//! The chat history: turns classified once and frozen out of the terminal grid, shared with any
//! number of readers.
//!
//! One writer, many readers. The writer is the session's capture (`Console::frame`), which runs
//! under the session's lock, so turns freeze one capture at a time and in order. After each
//! capture it publishes a new immutable snapshot: the frozen turns (shared `Arc`s, never changed
//! once frozen) and the live tail. Publishing swaps one `Arc` under a lock held only for the
//! swap; a reader clones the `Arc` under the same short lock and builds its answer from the
//! snapshot afterwards. So a reader never waits on the shell or a capture, a capture never waits
//! on a reader, and a reader sees each turn either frozen (in the history, gone from the tail)
//! or live (in the tail), never half of it.
//!
//! The history is append-only: a frozen turn is never changed, replaced or redrawn, and only a
//! new agent launch clears it (a new epoch). A turn's words come from one source:
//!
//! - An agent that keeps a log (Claude Code, Codex): the submission log gives the user entry and
//!   the agent's own log gives the answer text and tool calls (`Logged`). The turn freezes when
//!   that log says it is finished, wherever its rows are on the screen, and the screen is never
//!   read for it. The screen shows it only while it is live, so a resize, a redraw or a narrow
//!   window cannot reach the record.
//! - Anything else (an agent without a log, a submission its log never recorded such as a slash
//!   command, output before an agent, a shell): the screen's rows. Such a turn freezes once it is
//!   closed (a later submission's echo is on the screen) and all its rows have scrolled off the
//!   screen, so the agent can no longer draw over it, or as it is when a later logged turn
//!   freezes, since turns freeze in order.
//!
//! An agent that redraws its conversation (after the terminal size setting changes, or a Windows console)
//! shows a submission's echo again. Each live submission keeps only its newest copy, and the
//! screen's copies of frozen submissions are ignored. Entries are classified when they freeze
//! (user, agent, fold, note, status; see `ChatEntryKind`) and kept until the frozen rows pass
//! `chat.historyLines`, oldest turn first.

use super::{Block, Frame, Row, Submission};
use loom_contract::{AgentItem, ChatCursor, ChatEntry, ChatEntryKind, ChatHistory, ChatInput, ChatTurn, ChatUpdate};
use std::collections::VecDeque;
use std::sync::{Arc, RwLock};

pub type Entry = ChatEntry<Vec<Row>, &'static str, Arc<str>>;
pub type Turn = ChatTurn<Vec<Entry>>;
/// What a chat reader gets: frozen turns it lacks, and the live tail (a frame holding only the
/// blocks not frozen) when that changed.
pub type ChatView = ChatUpdate<Vec<Arc<Turn>>, Arc<Frame>>;

/// What the running agent's own log holds about the submissions sent to it.
#[derive(Default, Clone)]
pub(crate) struct Logged {
    /// The agent run (its start, Unix milliseconds) this was read for.
    pub run: Option<i64>,
    /// The first submission its log can hold (the first one after the agent started); `None`
    /// when the agent keeps no log or it was not found.
    pub from: Option<u64>,
    /// The submissions found in the log, in send order, and what the agent did for each.
    pub turns: Vec<(u64, Arc<LogTurn>)>,
}

/// One submission as the agent's log recorded it: its answer and calls in order, and whether the
/// log says the answer is finished.
#[derive(Debug, PartialEq)]
pub(crate) struct LogTurn {
    pub items: Vec<AgentItem<Arc<str>>>,
    pub done: bool,
}

/// An immutable snapshot of a session's chat, replaced whole on every publish.
#[derive(Default)]
struct Published {
    epoch: u64,
    /// The id of the oldest turn kept (the next id when none is).
    first: u64,
    turns: Vec<Arc<Turn>>,
    /// Counts tails published; a reader already holding this one gets no tail.
    seq: u64,
    tail: Option<Arc<Frame>>,
}

/// The readers' side of a session's chat: its latest snapshot.
#[derive(Default)]
pub struct ChatStore(RwLock<Arc<Published>>);

impl ChatStore {
    fn snapshot(&self) -> Arc<Published> {
        self.0.read().unwrap().clone()
    }
    fn publish(&self, next: Published) {
        *self.0.write().unwrap() = Arc::new(next);
    }
    /// What a reader holding `cursor` lacks. Never waits on a capture.
    pub fn read(&self, cursor: ChatCursor) -> ChatView {
        let p = self.snapshot();
        let same = cursor.epoch == p.epoch;
        let held = cursor.turn.filter(|_| same);
        ChatUpdate {
            history: ChatHistory {
                epoch: p.epoch,
                first: p.first,
                turns: p.turns.iter().filter(|t| held.is_none_or(|newest| t.id > newest)).cloned().collect(),
            },
            seq: p.seq,
            tail: (!same || cursor.tail != p.seq).then(|| p.tail.clone()).flatten(),
        }
    }
}

/// The writer's side, owned by the session.
#[derive(Default)]
pub(crate) struct Archive {
    turns: VecDeque<Arc<Turn>>,
    next_id: u64,
    /// Submissions below this are frozen (or passed by a later frozen one).
    next_seq: u64,
    /// Something froze since the last clear: output before the first submission is history.
    opened: bool,
    /// Rows kept in frozen turns, held to `chat.historyLines`.
    lines: usize,
    epoch: u64,
    seq: u64,
}

impl Archive {
    /// Drops every frozen turn: the conversation started over (a new agent launch). The only
    /// change ever made to frozen turns.
    pub(crate) fn clear(&mut self) {
        if self.opened || !self.turns.is_empty() {
            self.turns.clear();
            self.lines = 0;
            self.next_seq = 0;
            self.opened = false;
            self.epoch += 1;
        }
    }

    /// Freezes what can be frozen and publishes the new snapshot: the history and a tail holding
    /// the blocks of `frame` still live. `log` is what was sent, for user entries; `logged` what
    /// the agent's own log holds; `cap` the rows to keep.
    pub(crate) fn publish(&mut self, frame: &Frame, log: &[Submission], logged: &Logged, cap: usize, store: &ChatStore) {
        let live = self.update(frame, log, logged, cap);
        let mut tail = frame.clone();
        // Each block belongs to the echo above it, so a reader can ask what its turn did.
        let mut owner = None;
        for block in &mut tail.blocks {
            if block.kind == "input" && block.turn.is_some() {
                owner = block.turn;
            }
            block.owner = owner;
        }
        tail.blocks = live.into_iter().map(|i| tail.blocks[i].clone()).collect();
        self.seq += 1;
        store.publish(Published {
            epoch: self.epoch,
            first: self.turns.front().map_or(self.next_id, |t| t.id),
            turns: self.turns.iter().cloned().collect(),
            seq: self.seq,
            tail: Some(Arc::new(tail)),
        });
    }

    /// The first submission not frozen yet.
    pub(crate) fn pending(&self) -> u64 {
        self.next_seq
    }

    fn push(&mut self, seq: Option<u64>, entries: Vec<Entry>) {
        let turn = Turn { id: self.next_id, seq, entries };
        self.lines += rows(&turn);
        self.turns.push_back(Arc::new(turn));
        self.next_id += 1;
        self.opened = true;
        if let Some(seq) = seq {
            self.next_seq = self.next_seq.max(seq + 1);
        }
    }

    /// Freezes submission `seq` from the logs: what was sent, then what the agent's log says it
    /// did. Never reads the screen.
    fn push_logged(&mut self, seq: u64, turn: &LogTurn, log: &[Submission]) {
        let mut entries: Vec<Entry> = log.iter().rfind(|s| s.turn == seq).map(|sent| user(seq, sent)).into_iter().collect();
        entries.extend(turn.items.iter().map(|item| match item {
            AgentItem::Text(text) => Entry { text: Some(text.clone()), ..empty(ChatEntryKind::Agent, "markdown", seq) },
            AgentItem::Call(call) => Entry { call: Some(call.clone()), ..empty(ChatEntryKind::Fold, "call", seq) },
        }));
        self.push(Some(seq), entries);
    }

    /// The blocks of `frame` that stay live, by index, after freezing the turns that are done.
    fn update(&mut self, frame: &Frame, log: &[Submission], logged: &Logged, cap: usize) -> Vec<usize> {
        let blocks = &frame.blocks;
        // Every echo of a submission, and which one is its newest copy.
        let echoes: Vec<(usize, u64)> = blocks
            .iter()
            .enumerate()
            .filter(|(_, b)| b.kind == "input")
            .filter_map(|(i, b)| b.turn.map(|seq| (i, seq)))
            .collect();
        let newest = |seq: u64| echoes.iter().rev().find(|e| e.1 == seq).map(|e| e.0);
        // Each block belongs to the echo above it.
        let mut owner = vec![None; blocks.len()];
        let mut current = None;
        for (i, slot) in owner.iter_mut().enumerate() {
            if let Some(&(_, seq)) = echoes.iter().find(|e| e.0 == i) {
                current = Some((i, seq));
            }
            *slot = current;
        }
        // Live blocks: those of the newest copy of each submission not frozen yet. Before the
        // first echo, output is live until something froze (it froze with it, or is a redraw).
        let is_live = |i: usize, next: u64, opened: bool| match owner[i] {
            None => !opened || echoes.is_empty(),
            Some((at, seq)) => newest(seq) == Some(at) && seq >= next,
        };
        let live: Vec<usize> = (0..blocks.len()).filter(|&i| is_live(i, self.next_seq, self.opened)).collect();
        // Turns in order: a run of live blocks with the same owner.
        let mut segments: Vec<(Option<u64>, Vec<usize>)> = Vec::new();
        let mut by = None;
        for &i in &live {
            let at = owner[i].map(|o| o.0);
            match segments.last_mut() {
                Some((_, members)) if by == Some(at) => members.push(i),
                _ => segments.push((owner[i].map(|o| o.1), vec![i])),
            }
            by = Some(at);
        }
        let found = |seq: u64| logged.turns.iter().find(|t| t.0 == seq).map(|t| t.1.clone());
        // The log finished a submission after `seq` (any, for `None`): everything before it is
        // closed and freezes first, as it is.
        let finished_after = |seq: Option<u64>| logged.turns.iter().any(|t| t.1.done && seq.is_none_or(|s| t.0 > s));
        let shown: Vec<u64> = segments.iter().filter_map(|s| s.0).collect();
        let count = segments.len();
        for (k, (seq, members)) in segments.iter().enumerate() {
            if seq.is_some_and(|s| s < self.next_seq) {
                continue;
            }
            // Turns the log finished whose echo is not on the screen go in order first.
            if !self.freeze_logged(seq.unwrap_or(0), log, logged, &shown) {
                break;
            }
            if let Some(turn) = seq.and_then(found) {
                if !turn.done {
                    break;
                }
                self.push_logged(seq.unwrap(), &turn, log);
                continue;
            }
            let forced = finished_after(*seq);
            let closed = k + 1 < count || forced;
            let settled = members.iter().all(|&i| blocks[i].end <= frame.history);
            if !closed || !(settled || forced) {
                break;
            }
            let entries = members.iter().filter_map(|&i| entry(frame, &blocks[i], log)).collect();
            self.push(*seq, entries);
        }
        self.freeze_logged(u64::MAX, log, logged, &shown);
        while self.lines > cap && self.turns.len() > 1 {
            let turn = self.turns.pop_front().unwrap();
            self.lines -= rows(&turn);
        }
        // The editor and the agent's state under it stay, though the turn above them froze.
        let last_echo = echoes.last().map(|e| e.0);
        (0..blocks.len())
            .filter(|&i| {
                is_live(i, self.next_seq, self.opened)
                    || last_echo.is_some_and(|e| i > e) && matches!(blocks[i].entry(), None | Some(ChatEntryKind::Status))
            })
            .collect()
    }

    /// Freezes, in order, each submission below `until` that the log finished; false when one
    /// the log still answers holds back what comes after it. A submission the log never recorded (a slash command, a menu
    /// answer) is the screen's while the screen shows it (`shown`); otherwise, once the log went
    /// on past it, only what was sent is kept.
    fn freeze_logged(&mut self, until: u64, log: &[Submission], logged: &Logged, shown: &[u64]) -> bool {
        let Some(from) = logged.from else { return true };
        let mut seq = self.next_seq.max(from);
        while seq < until {
            match logged.turns.iter().find(|t| t.0 == seq) {
                Some((_, turn)) if turn.done => {
                    let turn = turn.clone();
                    self.push_logged(seq, &turn, log);
                }
                Some(_) => return false,
                None if !shown.contains(&seq) && logged.turns.iter().any(|t| t.0 > seq && t.1.done) => {
                    let sent = log.iter().rfind(|s| s.turn == seq).map(|sent| user(seq, sent));
                    if let Some(entry) = sent {
                        self.push(Some(seq), vec![entry]);
                    }
                    self.next_seq = self.next_seq.max(seq + 1);
                }
                None => return true,
            }
            seq += 1;
        }
        true
    }
}

fn rows(turn: &Turn) -> usize {
    turn.entries.iter().map(|e| e.rows.len()).sum()
}

/// A block as a history entry, classified by `Block::entry`; spacing has none.
fn entry(frame: &Frame, block: &Block, log: &[Submission]) -> Option<Entry> {
    let input = block.turn.and_then(|turn| log.iter().rfind(|s| s.turn == turn)).map(|sent| ChatInput {
        origin: sent.origin,
        text: sent.text.clone(),
    });
    Some(Entry {
        kind: block.entry()?,
        shape: block.kind,
        turn: block.turn,
        line: Some((frame.first + block.start) as u64),
        rows: frame.rows[block.start..block.end].to_vec(),
        heading: (block.heading_end - block.start) as u32,
        input,
        text: None,
        call: None,
    })
}

/// An entry from the logs, with nothing from the screen.
fn empty(kind: ChatEntryKind, shape: &'static str, seq: u64) -> Entry {
    Entry { kind, shape, turn: Some(seq), line: None, rows: Vec::new(), heading: 0, input: None, text: None, call: None }
}

/// What was sent for submission `seq`, as a user entry.
fn user(seq: u64, sent: &Submission) -> Entry {
    Entry { input: Some(ChatInput { origin: sent.origin, text: sent.text.clone() }), ..empty(ChatEntryKind::User, "input", seq) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::display::chat::tests::{log, with_turns};
    use loom_contract::{ChatEntryKind, ChatOrigin};

    fn line(row: &Row) -> String {
        row.runs.iter().map(|run| run.text.as_str()).collect::<String>().trim_end().to_owned()
    }
    fn turns(view: &ChatView) -> Vec<(Option<u64>, Vec<(ChatEntryKind, String)>)> {
        view.history
            .turns
            .iter()
            .map(|t| (t.seq, t.entries.iter().map(|e| (e.kind, e.rows.iter().map(line).collect::<Vec<_>>().join("/"))).collect()))
            .collect()
    }
    fn tail(view: &ChatView) -> Vec<String> {
        let frame = view.tail.as_ref().unwrap();
        frame
            .blocks
            .iter()
            .filter(|b| b.kind != "gap")
            .map(|b| frame.rows[b.start..b.end].iter().map(line).collect::<Vec<_>>().join("/"))
            .collect()
    }
    fn sent(texts: &[&str]) -> Vec<Submission> {
        let mut log = log(texts);
        for (i, s) in log.iter_mut().enumerate() {
            s.turn = i as u64;
        }
        log
    }
    fn read(archive: &mut Archive, frame: &Frame, texts: &[&str], cursor: ChatCursor) -> ChatView {
        let store = ChatStore::default();
        archive.publish(frame, &sent(texts), &Logged::default(), 5000, &store);
        store.read(cursor)
    }

    #[test]
    fn closed_turns_freeze_classified_once_they_scroll_off_and_the_tail_keeps_the_rest() {
        use ChatEntryKind::*;
        let rows = ["❯ a", "● one", "", "❯ b", "● two", "", "❯ c", "● three", "❯ "];
        // Rows 0..6 are in the scrollback: turns a and b are closed and off the screen.
        let mut frame = with_turns(&rows, &["a", "b", "c"]);
        frame.history = 6;
        let mut archive = Archive::default();
        let store = ChatStore::default();
        let mut log = sent(&["a", "b", "c"]);
        log[1].origin = ChatOrigin::Terminal;
        archive.publish(&frame, &log, &Logged::default(), 5000, &store);
        let out = store.read(ChatCursor::default());
        assert_eq!(
            turns(&out),
            [
                (Some(0), vec![(User, "❯ a".into()), (Agent, "● one".into())]),
                (Some(1), vec![(User, "❯ b".into()), (Agent, "● two".into())]),
            ]
        );
        // A user entry keeps exactly what was sent and where from.
        let input = out.history.turns[1].entries[0].input.clone().unwrap();
        assert_eq!((input.origin, &*input.text), (ChatOrigin::Terminal, "b"));
        assert_eq!(tail(&out), ["❯ c", "● three", "❯"]);
        // What a client gets over the wire: typed entries, the raw input and its origin.
        let json = serde_json::to_value(&out).unwrap();
        let entry = &json["history"]["turns"][1]["entries"][0];
        assert_eq!(entry["kind"], "user");
        assert_eq!(entry["input"], serde_json::json!({"origin": "terminal", "text": "b"}));
        assert_eq!(json["history"]["turns"][1]["entries"][1]["kind"], "agent");
        assert_eq!(json["tail"]["blocks"][0]["entry"], "user");
        // Each live block names the turn it belongs to, for asking what that turn did.
        assert_eq!(json["tail"]["blocks"][1]["owner"], 2);
        // A reader holding all of it gets nothing again, not even the tail.
        let cursor = ChatCursor { epoch: out.history.epoch, turn: Some(1), tail: out.seq };
        let again = store.read(cursor);
        assert!(again.history.turns.is_empty());
        assert!(again.tail.is_none());
    }

    #[test]
    fn a_redrawn_conversation_keeps_one_copy_of_each_turn() {
        // A resize made the agent print its last two turns again below the old ones, the first
        // of them cut off at the top.
        let rows = [
            "❯ a", "● old one", "", "❯ b", "● old two", "", "● one, wrapped again", "❯ a", "● new one", "", "❯ b",
            "● new two", "❯ ",
        ];
        let frame = with_turns(&rows, &["a", "b"]);
        let out = read(&mut Archive::default(), &frame, &["a", "b"], ChatCursor::default());
        assert!(out.history.turns.is_empty());
        assert_eq!(tail(&out), ["❯ a", "● new one", "❯ b", "● new two", "❯"]);
    }

    #[test]
    fn a_frozen_turn_drawn_again_is_never_rewritten() {
        let rows = ["❯ a", "● one", "", "❯ b", "● two", "❯ "];
        let mut frame = with_turns(&rows, &["a", "b"]);
        frame.history = 3;
        let mut archive = Archive::default();
        let first = read(&mut archive, &frame, &["a", "b"], ChatCursor::default());
        assert_eq!(first.history.turns.len(), 1);
        let cursor = ChatCursor { epoch: first.history.epoch, turn: Some(first.history.turns[0].id), tail: first.seq };
        // The agent redraws turn a at the top of the screen after a resize, broken by the new
        // width: the record keeps what it froze, and the redraw is not shown again.
        let rows = ["❯ a", "● one", "", "❯ b", "● two", "❯ a", "● o", "ne", "", "❯ b", "● two", "❯ "];
        let mut frame = with_turns(&rows, &["a", "b"]);
        frame.history = 5;
        let out = read(&mut archive, &frame, &["a", "b"], cursor);
        assert_eq!(out.history.epoch, cursor.epoch);
        assert!(out.history.turns.is_empty());
        assert_eq!(tail(&out), ["❯ b", "● two", "❯"]);
        assert_eq!(turns(&store_of(&mut archive, &frame, &["a", "b"])).len(), 1);
    }

    fn store_of(archive: &mut Archive, frame: &Frame, texts: &[&str]) -> ChatView {
        read(archive, frame, texts, ChatCursor::default())
    }

    fn logged(from: u64, turns: &[(u64, &[&str], bool)]) -> Logged {
        Logged {
            run: Some(1),
            from: Some(from),
            turns: turns
                .iter()
                .map(|&(seq, texts, done)| {
                    let items = texts.iter().map(|t| AgentItem::Text(Arc::from(*t))).collect();
                    (seq, Arc::new(LogTurn { items, done }))
                })
                .collect(),
        }
    }

    fn publish_logged(archive: &mut Archive, frame: &Frame, texts: &[&str], logged: &Logged) -> ChatView {
        let store = ChatStore::default();
        archive.publish(frame, &sent(texts), logged, 5000, &store);
        store.read(ChatCursor::default())
    }

    #[test]
    fn a_turn_its_agents_log_finished_freezes_from_the_log_while_still_on_the_screen() {
        use ChatEntryKind::*;
        // The whole conversation is still on the screen, drawn at a width that broke the table.
        let rows = ["❯ 표 그려줘", "● | a |", "  | b |", "", "❯ ", "  ? for shortcuts"];
        let mut frame = with_turns(&rows, &["표 그려줘"]);
        // The agent's state under its editor (the layout says so on a real screen).
        frame.blocks.last_mut().unwrap().kind = "status";
        let mut archive = Archive::default();
        // The log has not finished it: it stays live, from the screen.
        let out = publish_logged(&mut archive, &frame, &["표 그려줘"], &logged(0, &[(0, &["| a | b |"], false)]));
        assert!(out.history.turns.is_empty());
        assert_eq!(tail(&out)[..2], ["❯ 표 그려줘", "● | a |/  | b |"]);
        // Finished: frozen from the logs alone, the model's own markdown with no screen rows.
        let out = publish_logged(&mut archive, &frame, &["표 그려줘"], &logged(0, &[(0, &["| a | b |"], true)]));
        assert_eq!(turns(&out), [(Some(0), vec![(User, String::new()), (Agent, String::new())])]);
        let entries = &out.history.turns[0].entries;
        assert_eq!(entries[0].input.as_ref().map(|i| &*i.text), Some("표 그려줘"));
        assert_eq!(entries[1].text.as_deref(), Some("| a | b |"));
        assert_eq!(entries[1].line, None);
        // The editor and the agent's state under it stay live; the screen's copy of the turn does not.
        assert!(tail(&out).iter().all(|b| !b.contains("표") && !b.contains("| a")));
        assert!(tail(&out).iter().any(|b| b.contains("for shortcuts")));
        // Whatever the screen shows of it later, a resize's redraw included, changes nothing.
        let rows = ["❯ 표 그려줘", "● | a |", "", "❯ 표 그려줘", "● |", "a", "|", "", "❯ "];
        let redrawn = with_turns(&rows, &["표 그려줘"]);
        let out = publish_logged(&mut archive, &redrawn, &["표 그려줘"], &logged(0, &[(0, &["| a | b |"], true)]));
        assert_eq!(out.history.turns.len(), 1);
        assert_eq!(out.history.turns[0].entries[1].text.as_deref(), Some("| a | b |"));
        assert!(tail(&out).iter().all(|b| !b.contains("표") && !b.contains('|')));
    }

    #[test]
    fn turns_freeze_in_order_and_one_the_log_never_recorded_keeps_its_screen_rows() {
        use ChatEntryKind::*;
        // `ls` went to the shell before the agent started (seq 0); `/status` is the agent's own
        // command, not in its log (seq 2).
        let rows = ["$ ls", "a.txt", "❯ 안녕", "● 안녕하세요", "❯ /status", "  Model: x", "❯ 고마워", "● 네", "❯ "];
        let texts = ["ls", "안녕", "/status", "고마워"];
        let frame = with_turns(&rows, &texts);
        let mut archive = Archive::default();
        let out = publish_logged(&mut archive, &frame, &texts, &logged(1, &[(1, &["안녕하세요"], true), (3, &["네"], false)]));
        // `ls` freezes from the screen as it is, though on the screen still, because a turn
        // after it is done; `/status` waits for the turn after it.
        let seqs: Vec<_> = out.history.turns.iter().map(|t| t.seq).collect();
        assert_eq!(seqs, [Some(0), Some(1)]);
        let out = publish_logged(&mut archive, &frame, &texts, &logged(1, &[(1, &["안녕하세요"], true), (3, &["네"], true)]));
        let got = turns(&out);
        assert_eq!(got.iter().map(|t| t.0).collect::<Vec<_>>(), [Some(0), Some(1), Some(2), Some(3)]);
        assert_eq!(got[2].1, [(User, "❯ /status".into()), (Agent, "  Model: x".into())]);
        assert_eq!(got[3].1.iter().map(|e| e.0).collect::<Vec<_>>(), [User, Agent]);
    }

    #[test]
    fn without_a_log_the_screen_is_the_source() {
        // An agent with no log (or none found): the same rows freeze from the screen once closed
        // and scrolled off.
        let rows = ["❯ a", "● one", "❯ b", "● two", "❯ "];
        let mut frame = with_turns(&rows, &["a", "b"]);
        frame.history = 2;
        let none = Logged { run: Some(1), from: None, turns: Vec::new() };
        let out = publish_logged(&mut Archive::default(), &frame, &["a", "b"], &none);
        assert_eq!(turns(&out).len(), 1);
        assert_eq!(out.history.turns[0].entries[1].line, Some(1));
    }

    #[test]
    fn the_cap_drops_the_oldest_turns() {
        let mut frame = with_turns(&["❯ a", "● one", "❯ b", "● two", "❯ c", "❯ "], &["a", "b", "c"]);
        frame.history = 4;
        let log = sent(&["a", "b", "c"]);
        let mut archive = Archive::default();
        let store = ChatStore::default();
        archive.publish(&frame, &log, &Logged::default(), 5000, &store);
        assert_eq!(store.read(ChatCursor::default()).history.turns.len(), 2);
        archive.publish(&frame, &log, &Logged::default(), 2, &store);
        let out = store.read(ChatCursor::default());
        assert_eq!(out.history.turns.len(), 1);
        assert_eq!(out.history.first, 1);
    }

    #[test]
    fn readers_on_other_threads_never_see_half_a_turn() {
        // A writer freezes turns one capture at a time while readers read: every snapshot a
        // reader takes has each turn exactly once, either in the history or in the tail.
        let store = Arc::new(ChatStore::default());
        let names: Vec<String> = (0..30).map(|i| format!("q{i}")).collect();
        let readers: Vec<_> = (0..4)
            .map(|_| {
                let store = store.clone();
                std::thread::spawn(move || {
                    for _ in 0..3000 {
                        let view = store.read(ChatCursor::default());
                        let Some(tail) = &view.tail else { continue };
                        let mut seen: Vec<u64> = view.history.turns.iter().filter_map(|t| t.seq).collect();
                        seen.extend(tail.blocks.iter().filter(|b| b.kind == "input").filter_map(|b| b.turn));
                        let count = seen.len();
                        seen.sort();
                        seen.dedup();
                        assert_eq!(seen.len(), count, "a turn was in both the history and the tail");
                        assert!(seen.iter().enumerate().all(|(i, &s)| s == i as u64), "a turn was missing: {seen:?}");
                    }
                })
            })
            .collect();
        let mut archive = Archive::default();
        for n in 1..=names.len() {
            let echoes: Vec<String> = names[..n].iter().map(|s| format!("❯ {s}")).collect();
            let mut rows: Vec<&str> = Vec::new();
            for echo in &echoes {
                rows.push(echo);
                rows.push("● reply");
            }
            rows.push("❯ ");
            let texts: Vec<&str> = names[..n].iter().map(String::as_str).collect();
            let mut frame = with_turns(&rows, &texts);
            frame.history = rows.len().saturating_sub(6);
            archive.publish(&frame, &sent(&texts), &Logged::default(), 5000, &store);
        }
        for reader in readers {
            reader.join().unwrap();
        }
    }
}
