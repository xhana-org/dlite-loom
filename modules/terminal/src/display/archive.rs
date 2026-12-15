//! The chat history: turns classified once and frozen out of the terminal grid, shared with any
//! number of readers.
//!
//! One writer, many readers. The writer is the session's capture (`Console::capture`), which runs
//! under the session's lock, so turns freeze one capture at a time and in order. After each
//! capture it publishes a new immutable snapshot: the frozen turns (shared `Arc`s, never changed
//! once frozen) and the live tail. Publishing swaps one `Arc` under a lock held only for the
//! swap; a reader clones the `Arc` under the same short lock and builds its answer from the
//! snapshot afterwards. So a reader never waits on the shell or a capture, a capture never waits
//! on a reader, and a reader sees each turn either frozen (in the history, gone from the tail)
//! or live (in the tail), never half of it.
//!
//! Submission ids order the conversation independently of screen coordinates. Once a later
//! input closes a turn, readers keep its id even if the terminal redraws the whole screen.
//! The last live reply is shared with the writer in case the next paint replaces it outright.

use super::{Block, Frame, Row, Submission};
use loom_contract::{ChatCursor, ChatEntry, ChatHistory, ChatInput, ChatTurn, ChatUpdate};
use std::collections::{BTreeMap, VecDeque};
use std::sync::{Arc, RwLock};

pub type Entry = ChatEntry<Vec<Row>, &'static str, Arc<str>>;
pub type Turn = ChatTurn<Vec<Entry>>;
/// What a chat reader gets: frozen turns it lacks, and the live tail (a frame holding only the
/// blocks not frozen) when that changed.
pub type ChatView = ChatUpdate<Vec<Arc<Turn>>, Arc<Frame>>;

/// An immutable snapshot of a session's chat, replaced whole on every publish.
#[derive(Default)]
struct Published {
    epoch: u64,
    /// The id of the oldest turn kept (the next id when none is).
    first: u64,
    turns: Arc<VecDeque<Arc<Turn>>>,
    /// Counts tails published; a reader already holding this one gets no tail.
    seq: u64,
    content_seq: u64,
    tail: Option<Arc<Frame>>,
    interaction: Option<Arc<Frame>>,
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
        let start = cursor.turn.filter(|_| same).map_or(0, |id| {
            id.saturating_add(1).saturating_sub(p.first).min(p.turns.len() as u64) as usize
        });
        ChatUpdate {
            history: ChatHistory {
                epoch: p.epoch,
                first: p.first,
                turns: p.turns.range(start..).cloned().collect(),
            },
            seq: p.seq,
            tail: (!same || cursor.tail < p.content_seq || cursor.tail > p.seq).then(|| p.tail.clone()).flatten(),
            interaction: (!same || cursor.tail != p.seq).then(|| p.interaction.clone()).flatten(),
        }
    }
}

/// The writer's side, owned by the session.
#[derive(Default)]
pub(crate) struct Archive {
    turns: Arc<VecDeque<Arc<Turn>>>,
    /// At most one extra snapshot, shared with the published tail until the next repaint.
    reply: Option<Arc<Frame>>,
    next_id: u64,
    /// Rows kept in frozen turns, held to `chat.historyLines`.
    lines: usize,
    epoch: u64,
    seq: u64,
}

impl Archive {
    /// An erased echo can expose rows that were already above this turn. Those
    /// rows remain outside the reply even if the body moves or is being repainted.
    fn retained_separator(
        &self, frame: &Frame, turn: u64, candidate: usize, ceiling: usize,
    ) -> Option<std::ops::Range<usize>> {
        let prior = self.reply.as_deref()?;
        let input = prior.blocks.iter().find(|b| b.turn == Some(turn))?;
        let boundary = (prior.first + input.end).saturating_sub(frame.first);
        let previous_row = |i: usize| (frame.first + i).checked_sub(prior.first);
        if candidate < boundary && candidate < ceiling
            && let Some(old) = previous_row(candidate).filter(|&i| i < input.start)
            && super::chat::content(&prior.rows[old]) == super::chat::content(&frame.rows[candidate])
        {
            // Stop at the first new line, including a reply that moved up into
            // the old input's space. A cleared screen has no such line yet.
            let start = (candidate..ceiling).find(|&i| {
                let current = super::chat::content(&frame.rows[i]);
                current != 0 && previous_row(i).is_none_or(|j| {
                    j >= input.start || current != super::chat::content(&prior.rows[j])
                })
            }).unwrap_or(ceiling);
            return Some(if start == ceiling { start..start } else { boundary.min(start)..start });
        }
        let reply = prior.blocks.iter().find(|b| b.owner == Some(turn) && is_reply(b))?;
        let at = (prior.first + reply.start).checked_sub(frame.first)?;
        if candidate > at || at >= ceiling || boundary > at { return None; }
        let text = |row: &Row| row.runs.iter().map(|r| r.text.as_str()).collect::<String>();
        let old = text(&prior.rows[reply.start]);
        let old = old.trim_end();
        if old.is_empty() || !text(&frame.rows[at]).starts_with(old) { return None; }
        // A single flow can span the warning, blank separator and answer.
        let start = (boundary..=at).find(|&i| super::chat::content(&frame.rows[i]) != 0)?;
        Some(boundary..start)
    }

    /// A completed write exists even when the agent hides, clips or repaints its echo.
    /// Use a zero-row input so row numbers still address the original terminal grid.
    /// Without an echo it goes where its output begins: the first row painted after the
    /// write; until there is one, above the live composer.
    pub(crate) fn place_inputs(&self, frame: &mut Frame, log: &[Submission], first: u64) {
        let frozen = self.turns.back().and_then(|turn| turn.seq);
        let limit = frame.blocks.last().filter(|b| b.kind == "choice")
            .map_or(frame.rows.len(), |b| b.start);
        let mut floor = 0;
        for sent in log.iter().filter(|s| s.turn >= first
            && s.origin != loom_contract::ChatOrigin::Engine
            && frozen.is_none_or(|last| s.turn > last))
        {
            if let Some(echo) = frame.blocks.iter().rfind(|b| b.turn == Some(sent.turn)) {
                floor = echo.end;
                continue;
            }
            let ceiling = frame.blocks.iter().find(|b| b.turn.is_some_and(|t| t > sent.turn))
                .map_or(limit, |b| b.start);
            let open = |b: &&Block| b.end > floor && b.start < ceiling;
            let fresh = sent.before.fresh(frame.first, &frame.rows);
            let output = frame.blocks.iter().filter(open)
                .filter(|b| !matches!(b.kind, "gap" | "status"))
                .flat_map(|b| b.start.max(floor)..b.end.min(ceiling))
                .find(|&i| fresh(i));
            let mut at = output
                .or_else(|| frame.blocks.iter().filter(open).find(|b| b.kind == "prompt").map(|b| b.start))
                .unwrap_or(ceiling)
                .min(ceiling)
                .max(floor);
            let separator = self.retained_separator(frame, sent.turn, at, ceiling)
                .filter(|range| range.start >= floor && range.end >= at);
            if let Some(range) = &separator { at = range.start; }
            let mut i = frame.blocks.partition_point(|b| b.end <= at);
            if let Some(block) = frame.blocks.get_mut(i).filter(|b| b.start < at) {
                if matches!(block.kind, "flow" | "gap") || block.kind == "surface" && separator.is_some() {
                    let mut rest = block.clone();
                    rest.start = at;
                    block.end = at;
                    block.heading_end = at;
                    i += 1;
                    frame.blocks.insert(i, rest);
                } else {
                    at = block.start;
                }
            }
            if let Some(range) = separator.filter(|r| !r.is_empty() && r.start == at)
                && let Some(flow) = frame.blocks.get_mut(i)
                && flow.kind == "flow" && flow.start == at && range.end < flow.end
            {
                flow.start = range.end;
                frame.blocks.insert(i, Block {
                    start: at, end: range.end, heading_end: range.end, kind: "gap", percent: None,
                    turn: None, owner: None, submission: None,
                });
            }
            frame.blocks.insert(i, Block {
                start: at, end: at, heading_end: at, kind: "input", percent: None,
                turn: Some(sent.turn), owner: None, submission: Some(sent.text.clone()),
            });
            floor = at;
        }
    }

    /// Drops every frozen turn: the conversation started over (a new agent launch).
    pub(crate) fn clear(&mut self) {
        if self.reply.take().is_some() || !self.turns.is_empty() {
            self.turns = Default::default();
            self.lines = 0;
            self.epoch += 1;
        }
    }

    /// Changes to a full-screen control leave the last conversation snapshot in
    /// place. Readers joining during navigation receive both in a single read.
    pub(crate) fn publish_control(&mut self, frame: &Frame, store: &ChatStore) -> bool {
        let Some(control) = frame.blocks.last().filter(|b| b.kind == "choice") else { return false };
        let old = store.snapshot();
        if old.epoch != self.epoch || old.tail.is_none() || old.interaction.is_none()
            && has_reply(&frame.blocks[..frame.blocks.len()-1]) {
            return false;
        }
        self.seq += 1;
        store.publish(Published {
            epoch: self.epoch, first: old.first, turns: old.turns.clone(),
            seq: self.seq, content_seq: old.content_seq, tail: old.tail.clone(),
            interaction: Some(Arc::new(frame.control(control))),
        });
        true
    }

    pub(crate) fn publish(&mut self, frame: &Frame, log: &[Submission], cap: usize, store: &ChatStore, detail: bool) {
        let interaction = frame.blocks.last().filter(|b| b.kind == "choice" && frame.startup_menu.is_some());
        let members = &frame.blocks[..frame.blocks.len()-usize::from(interaction.is_some())];
        // An erase between two writes is not a replacement answer. Keep the
        // published turn only for a bare input or its unchanged progress line.
        if !detail && interaction.is_none() && !frame.ended && !frame.shell_prompt
            && let Some(prior) = &self.reply
            && let Some(turn) = prior.blocks.first().and_then(|b| b.turn)
            && prior.blocks.iter().all(|b| b.owner == Some(turn))
            && let Some(index) = members.iter().position(|b| b.turn.is_some())
            && members[index].turn == Some(turn)
            && members[index+1..].iter().all(|b| b.turn.is_none() && !is_reply(b))
            && !matches!(frame.activity.state, "prompt" | "editing")
            && frame.activity.line.is_none_or(|i| prior.activity.line.is_some_and(|j| frame.rows[i].runs == prior.rows[j].runs))
            && frame.reports == prior.reports && frame.unsent == prior.unsent
            && frame.agent == prior.agent && frame.agent_wait == prior.agent_wait
            && store.snapshot().tail.as_ref().is_some_and(|tail| Arc::ptr_eq(tail, prior))
        {
            return;
        }
        let mut tail = if let Some(control) = interaction {
            // A reply and its first question can arrive in the very same paint.
            let mut prefix = frame.section(0..control.start, members.to_vec());
            prefix.startup_menu = None;
            prefix.binary_choice = false;
            prefix.activity.state = "idle";
            prefix
        } else {
            frame.clone()
        };
        let overlay = interaction.map(|b| Arc::new(frame.control(b)));
        let last = self.turns.back().and_then(|t| t.seq);
        // Each input owns the following blocks up to the next input. Keep the newest
        // rendering of each open submission, even when a repaint repeats several turns.
        let mut ranges = BTreeMap::new();
        let mut end = members.len();
        for (i, block) in members.iter().enumerate().rev() {
            if let Some(seq) = block.turn {
                if last.is_none_or(|n| seq > n) {
                    ranges.entry(seq).or_insert(i..end);
                }
                end = i;
            }
        }
        if end < members.len() {
            tail.blocks.clear();
        }
        // A queued write can appear before the terminal finishes the previous answer.
        // Close it only when the next input or its output actually reaches the screen.
        let confirmed = ranges.iter().rev().find_map(|(&seq, range)| {
            let blocks = &members[range.clone()];
            (blocks[0].start < blocks[0].end || has_reply(blocks)).then_some(seq)
        });
        for (seq, range) in ranges {
            let blocks = &members[range];
            if detail || confirmed.is_none_or(|id| seq >= id) {
                tail.blocks.extend(blocks.iter().cloned().map(|mut b| {
                    b.owner = Some(seq);
                    b
                }));
                continue;
            }
            // A zero-row input came from the write log. Its original reply may already
            // be gone by the first capture of the next submission.
            let previous = self.reply.as_deref().filter(|p| {
                p.blocks.first().is_some_and(|b| b.turn == Some(seq))
                    && (blocks[0].start == blocks[0].end || !has_reply(blocks))
            });
            let (source, members) = previous.map_or((frame, blocks), |p| (p, p.blocks.as_slice()));
            let entries = members.iter().take_while(|b| b.turn.is_none_or(|id| id == seq))
                .filter_map(|b| entry(source, b, log)).collect();
            let turn = Turn { id: self.next_id, seq: Some(seq), entries };
            self.lines += rows(&turn);
            Arc::make_mut(&mut self.turns).push_back(Arc::new(turn));
            self.next_id += 1;
        }
        while self.lines > cap && self.turns.len() > 1 {
            self.lines -= rows(&Arc::make_mut(&mut self.turns).pop_front().unwrap());
        }
        let tail = Arc::new(tail);
        if !detail && has_reply(&tail.blocks) {
            self.reply = Some(tail.clone());
        }
        self.seq += 1;
        store.publish(Published {
            epoch: self.epoch,
            first: self.turns.front().map_or(self.next_id, |t| t.id),
            turns: self.turns.clone(),
            seq: self.seq,
            content_seq: self.seq,
            tail: Some(tail),
            interaction: overlay,
        });
    }
}

fn is_reply(block: &Block) -> bool {
    matches!(block.entry(), Some(loom_contract::ChatEntryKind::Agent
        | loom_contract::ChatEntryKind::Fold | loom_contract::ChatEntryKind::Note))
}

fn has_reply(blocks: &[Block]) -> bool {
    blocks.iter().any(is_reply)
}

fn rows(turn: &Turn) -> usize {
    turn.entries.iter().map(|e| e.rows.len().max(1)).sum()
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
        line: (frame.first + block.start) as u64,
        rows: frame.rows[block.start..block.end].to_vec(),
        heading: (block.heading_end - block.start) as u32,
        input,
    })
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
        archive.publish(frame, &sent(texts), 5000, &store, false);
        store.read(cursor)
    }

    #[test]
    fn menu_navigation_shares_the_live_reply_and_only_sends_changed_content() {
        use crate::display::startup::Startup;
        let store = ChatStore::default();
        let mut archive = Archive::default();
        let mut gate = Startup::default();
        gate.start(None);
        gate.begin_at(0);
        let mut paint = |rows: &[&str], revision| {
            let mut frame = with_turns(rows, &["ask"]);
            gate.observe(None, &frame, std::time::Instant::now());
            gate.present(&mut frame);
            frame.startup_menu = revision;
            if !archive.publish_control(&frame, &store) {
                archive.publish(&frame, &sent(&["ask"]), 5000, &store, false);
            }
        };
        paint(&["❯ ask", "first part", "Mode?", "◆ A", "◇ B"], Some(1));
        let first = store.read(ChatCursor::default());
        assert_eq!(tail(&first), ["❯ ask", "first part"]);
        let menu = first.interaction.unwrap();
        assert_eq!(menu.rows.len(), 3);
        assert_eq!(menu.blocks[0].start, 0);
        paint(&["Mode?", "◇ A", "◆ B"], Some(2));
        let delta = store.read(ChatCursor { tail: first.seq, ..Default::default() });
        assert!(delta.tail.is_none());
        assert_eq!(delta.interaction.unwrap().startup_menu, Some(2));
        let late = store.read(ChatCursor::default());
        assert!(Arc::ptr_eq(first.tail.as_ref().unwrap(), late.tail.as_ref().unwrap()));
        assert!(late.interaction.is_some());
        paint(&["❯ ask","answer","❯ "], None);
        let finished = store.read(ChatCursor { tail: late.seq, ..Default::default() });
        assert!(finished.interaction.is_none());
        assert!(tail(&finished).contains(&"answer".to_string()));
    }

    #[test]
    fn repaint_above_a_streaming_reply_stays_out_of_the_turn_without_an_echo() {
        for echo in ["› ask", ""] {
            let store = ChatStore::default();
            let mut archive = Archive::default();
            let mut log = sent(&["ask"]);
            log[0].before = Arc::new(with_turns(&["banner", "", "", "", "› "], &[]).before_send());
            for i in 0..20 {
                let answer = format!("answer{}", ".".repeat(i));
                let mut frame = if i % 2 == 0 {
                    with_turns(&["banner", "", "", echo, "", &answer, "› "], &["ask"])
                } else {
                    with_turns(&["banner", "quota warning", "", "", "", &answer, "› "], &["ask"])
                };
                archive.place_inputs(&mut frame, &log, 0);
                archive.publish(&frame, &log, 5000, &store, false);
                let view = store.read(ChatCursor::default());
                assert_eq!(tail(&view)[1..], [answer, "›".to_owned()]);
                assert_eq!(view.tail.unwrap().blocks[1].kind == "gap", !echo.is_empty());
            }
            // The buffer drops its oldest row, then the whole screen is replaced.
            let mut frame = with_turns(&["quota warning", "", "", "", "answer...................", "› "], &["ask"]);
            frame.first = 1;
            archive.place_inputs(&mut frame, &log, 0);
            archive.publish(&frame, &log, 5000, &store, false);
            assert_eq!(tail(&store.read(ChatCursor::default())), ["", "answer...................", "›"]);
            let mut frame = with_turns(&["replacement", "› "], &["ask"]);
            archive.place_inputs(&mut frame, &log, 0);
            archive.publish(&frame, &log, 5000, &store, false);
            assert_eq!(tail(&store.read(ChatCursor::default())), ["", "replacement", "›"]);
        }
    }

    #[test]
    fn logged_input_survives_missing_and_late_echoes_without_duplication() {
        let archive = Archive::default();
        let mut log = sent(&["launch", "질문\n원문", "다음"]);
        log[0].origin = ChatOrigin::Engine;
        log[2].before = Arc::new(with_turns(&["answer", "› "], &[]).before_send());
        for rows in [vec!["answer", "more"], vec!["› 질문 원문", "answer", "› 다음", "more"]] {
            let mut frame = with_turns(&rows, &["launch", "질문\n원문", "다음"]);
            archive.place_inputs(&mut frame, &log, 0);
            let messages: Vec<_> = frame.blocks.iter().filter_map(|b| b.submission.as_deref()).collect();
            assert_eq!(messages, ["질문\n원문", "다음"]);
            assert_eq!(frame.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
                ["input", "flow", "input", "flow"]);
        }
    }

    #[test]
    fn closed_turns_freeze_without_scrollback_and_the_tail_keeps_the_rest() {
        use ChatEntryKind::*;
        let rows = ["❯ a", "● one", "", "❯ b", "● two", "", "❯ c", "● three", "❯ "];
        let frame = with_turns(&rows, &["a", "b", "c"]);
        let mut archive = Archive::default();
        let store = ChatStore::default();
        let mut log = sent(&["a", "b", "c"]);
        log[1].origin = ChatOrigin::Terminal;
        archive.publish(&frame, &log, 5000, &store, false);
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
        assert_eq!(turns(&out)[0].1[1].1, "● new one");
        assert_eq!(tail(&out), ["❯ b", "● new two", "❯"]);
    }

    #[test]
    fn redrawing_a_frozen_turn_keeps_the_readers_cursor_valid() {
        let rows = ["❯ a", "● one", "", "❯ b", "● two", "❯ "];
        let mut frame = with_turns(&rows, &["a", "b"]);
        frame.history = 3;
        let mut archive = Archive::default();
        let first = read(&mut archive, &frame, &["a", "b"], ChatCursor::default());
        assert_eq!(first.history.turns.len(), 1);
        let cursor = ChatCursor { epoch: first.history.epoch, turn: Some(first.history.turns[0].id), tail: first.seq };
        // The agent redraws turn a at the top of the screen after a resize.
        let rows = ["❯ a", "● one", "", "❯ b", "● two", "❯ a", "● one, new width", "", "❯ b", "● two", "❯ "];
        let mut frame = with_turns(&rows, &["a", "b"]);
        frame.history = 5;
        let out = read(&mut archive, &frame, &["a", "b"], cursor);
        assert_eq!(out.history.epoch, cursor.epoch);
        assert!(out.history.turns.is_empty());
        assert_eq!(tail(&out), ["❯ b", "● two", "❯"]);
        assert!(Arc::ptr_eq(archive.turns.front().unwrap(), &first.history.turns[0]));
    }

    #[test]
    fn a_replaced_screen_keeps_the_previous_reply_and_ignores_the_detail_view() {
        let store = ChatStore::default();
        let mut archive = Archive::default();
        let mut paint = |rows: &[&str], texts: &[&str], detail| {
            let mut frame = with_turns(rows, texts);
            let log = sent(texts);
            archive.place_inputs(&mut frame, &log, 0);
            archive.publish(&frame, &log, 5000, &store, detail);
            store.read(ChatCursor::default())
        };
        paint(&["› a", "partial", "› "], &["a"], false);
        paint(&["› a", "final", "  └ details", "› "], &["a"], false);
        paint(&["expanded view", "› "], &["a"], true);
        paint(&["› "], &["a"], false);
        let view = paint(&["❯ b", "second", "❯ "], &["a", "b"], false);
        assert_eq!(turns(&view)[0].1[1], (ChatEntryKind::Fold, "final/  └ details".into()));
        assert_eq!(tail(&view), ["❯ b", "second", "❯"]);
        let view = paint(&["only output", "❯ "], &["a", "b"], false);
        assert_eq!(tail(&view), ["", "only output", "❯"]);
        assert_eq!(view.tail.unwrap().blocks[1].owner, Some(1));
    }

    #[test]
    fn queued_input_does_not_freeze_a_partial_reply_or_join_the_previous_turn() {
        let store = ChatStore::default();
        let mut archive = Archive::default();
        let mut log = sent(&["a", "b"]);
        log[1].before = Arc::new(with_turns(&["❯ a", "partial", "❯ "], &["a"]).before_send());
        for answer in ["partial", "complete"] {
            let mut frame = with_turns(&["❯ a", answer, "❯ "], &["a", "b"]);
            archive.place_inputs(&mut frame, &log, 0);
            archive.publish(&frame, &log, 5000, &store, false);
            assert!(archive.turns.is_empty());
        }
        let mut frame = with_turns(&["❯ b", "second", "❯ "], &["a", "b"]);
        archive.place_inputs(&mut frame, &log, 0);
        archive.publish(&frame, &log, 5000, &store, false);
        let out = store.read(ChatCursor::default());
        assert_eq!(turns(&out)[0].1, [
            (ChatEntryKind::User, "❯ a".into()), (ChatEntryKind::Agent, "complete".into()),
        ]);
        assert_eq!(tail(&out), ["❯ b", "second", "❯"]);
    }

    #[test]
    fn the_cap_drops_the_oldest_turns() {
        let mut frame = with_turns(&["❯ a", "● one", "❯ b", "● two", "❯ c", "❯ "], &["a", "b", "c"]);
        frame.history = 4;
        let log = sent(&["a", "b", "c"]);
        let mut archive = Archive::default();
        let store = ChatStore::default();
        archive.publish(&frame, &log, 5000, &store, false);
        assert_eq!(store.read(ChatCursor::default()).history.turns.len(), 2);
        archive.publish(&frame, &log, 2, &store, false);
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
            archive.publish(&frame, &sent(&texts), 5000, &store, false);
        }
        for reader in readers {
            reader.join().unwrap();
        }
    }
}
