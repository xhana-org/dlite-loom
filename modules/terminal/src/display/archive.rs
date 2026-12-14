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
//! A turn freezes once it is closed (a later submission's echo is on the screen) and all its
//! rows have scrolled off the screen, so the agent can no longer draw over it. Its entries are
//! classified then (user, agent, fold, note, status; see `ChatEntryKind`) and kept until the
//! frozen rows pass `chat.historyLines`, oldest turn first.
//!
//! An agent that redraws its conversation (Claude Code or a Windows console after a resize)
//! shows a submission's echo again. Each submission keeps only its newest copy: blocks after an
//! older copy are dropped, and a frozen turn whose echo is drawn again on the screen, or after a
//! turn that is still open, is replaced by the new copy. That rewrite starts a new epoch, so
//! readers drop what they held and take the history again.

use super::{Block, Frame, Row, Submission};
use loom_contract::{ChatCursor, ChatEntry, ChatHistory, ChatInput, ChatTurn, ChatUpdate};
use std::collections::VecDeque;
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
    /// Rows kept in frozen turns, held to `chat.historyLines`.
    lines: usize,
    epoch: u64,
    seq: u64,
}

impl Archive {
    /// A completed write exists even when the agent hides, clips or repaints its echo.
    /// Use a zero-row input so row numbers still address the original terminal grid.
    pub(crate) fn place_inputs(&self, frame: &mut Frame, log: &[Submission], first: u64) {
        let frozen = self.turns.iter().rev().find_map(|turn| turn.seq);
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
                .map_or(frame.rows.len(), |b| b.start);
            let mut at = sent.line.saturating_sub(frame.first).min(ceiling).max(floor);
            let mut i = frame.blocks.partition_point(|b| b.end <= at);
            if let Some(block) = frame.blocks.get_mut(i).filter(|b| b.start < at) {
                if matches!(block.kind, "flow" | "gap") {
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
            frame.blocks.insert(i, Block {
                start: at, end: at, heading_end: at, kind: "input", percent: None,
                turn: Some(sent.turn), owner: None, submission: Some(sent.text.clone()),
            });
            floor = at;
        }
    }

    /// Drops every frozen turn: the conversation started over (a new agent launch).
    pub(crate) fn clear(&mut self) {
        if !self.turns.is_empty() {
            self.turns.clear();
            self.lines = 0;
            self.epoch += 1;
        }
    }

    /// Freezes what can be frozen in a presented chat frame and publishes the new snapshot: the
    /// history and a tail holding the blocks still live. `log` is what was sent, for user
    /// entries; `cap` the rows to keep.
    pub(crate) fn publish(&mut self, frame: &Frame, log: &[Submission], cap: usize, store: &ChatStore) {
        let live = self.update(frame, log, cap);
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

    /// The blocks of `frame` that stay live, by index, after freezing the turns that are done.
    fn update(&mut self, frame: &Frame, log: &[Submission], cap: usize) -> Vec<usize> {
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
        let last_frozen = |turns: &VecDeque<Arc<Turn>>| turns.iter().rev().find_map(|t| t.seq);
        // A frozen turn drawn again: its echo is back on the screen, or comes after a turn that
        // is still open. The new copy replaces it and every turn frozen after it.
        if let Some(last) = last_frozen(&self.turns) {
            let open = echoes.iter().find(|e| e.1 > last).map(|e| e.0);
            let redrawn = self
                .turns
                .iter()
                .filter_map(|t| t.seq)
                .filter(|&seq| {
                    newest(seq).is_some_and(|i| blocks[i].start >= frame.history || open.is_some_and(|o| i > o))
                })
                .min();
            if let Some(seq) = redrawn
                && let Some(at) = self.turns.iter().position(|t| t.seq.is_some_and(|s| s >= seq))
            {
                for turn in self.turns.drain(at..) {
                    self.lines -= rows(&turn);
                }
                self.epoch += 1;
            }
        }
        let last = last_frozen(&self.turns);
        let after = |seq: u64| last.is_none_or(|l| seq > l);
        // Where the live part starts: the first echo of a turn not frozen yet. Without one, the
        // grid holds nothing frozen (rows leave it from the top), so it all stays.
        let anchor = (!self.turns.is_empty())
            .then(|| echoes.iter().filter(|e| after(e.1)).filter_map(|e| newest(e.1)).min())
            .flatten();
        let live: Vec<usize> = (anchor.unwrap_or(0)..blocks.len())
            .filter(|&i| match owner[i] {
                None => anchor.is_none(),
                Some((at, seq)) => newest(seq) == Some(at) && after(seq),
            })
            .collect();
        // Turns in order: a run of live blocks with the same owner. A turn is closed when another
        // follows it, and safe to freeze once all of it is in the scrollback.
        let mut segments: Vec<(Option<usize>, Option<u64>, Vec<usize>)> = Vec::new();
        for &i in &live {
            let at = owner[i].map(|o| o.0);
            match segments.last_mut() {
                Some((by, _, members)) if *by == at => members.push(i),
                _ => segments.push((at, owner[i].map(|o| o.1), vec![i])),
            }
        }
        let mut frozen = 0;
        for (_, seq, members) in segments.iter().take(segments.len().saturating_sub(1)) {
            if members.iter().any(|&i| blocks[i].start >= frame.history || blocks[i].end > frame.history) {
                break;
            }
            let entries: Vec<Entry> = members.iter().filter_map(|&i| entry(frame, &blocks[i], log)).collect();
            let turn = Turn { id: self.next_id, seq: *seq, entries };
            self.lines += rows(&turn);
            self.turns.push_back(Arc::new(turn));
            self.next_id += 1;
            frozen += members.len();
        }
        while self.lines > cap && self.turns.len() > 1 {
            let turn = self.turns.pop_front().unwrap();
            self.lines -= rows(&turn);
        }
        live[frozen..].to_vec()
    }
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
        archive.publish(frame, &sent(texts), 5000, &store);
        store.read(cursor)
    }

    #[test]
    fn logged_input_survives_missing_and_late_echoes_without_duplication() {
        let archive = Archive::default();
        let mut log = sent(&["launch", "질문\n원문", "다음"]);
        log[0].origin = ChatOrigin::Engine;
        log[2].line = 1;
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
        archive.publish(&frame, &log, 5000, &store);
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
    fn a_frozen_turn_drawn_again_starts_a_new_epoch() {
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
        assert_ne!(out.history.epoch, cursor.epoch);
        assert!(out.history.turns.is_empty());
        assert_eq!(tail(&out), ["❯ a", "● one, new width", "❯ b", "● two", "❯"]);
    }

    #[test]
    fn the_cap_drops_the_oldest_turns() {
        let mut frame = with_turns(&["❯ a", "● one", "❯ b", "● two", "❯ c", "❯ "], &["a", "b", "c"]);
        frame.history = 4;
        let log = sent(&["a", "b", "c"]);
        let mut archive = Archive::default();
        let store = ChatStore::default();
        archive.publish(&frame, &log, 5000, &store);
        assert_eq!(store.read(ChatCursor::default()).history.turns.len(), 2);
        archive.publish(&frame, &log, 2, &store);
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
            archive.publish(&frame, &sent(&texts), 5000, &store);
        }
        for reader in readers {
            reader.join().unwrap();
        }
    }
}
