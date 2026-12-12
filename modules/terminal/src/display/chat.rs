use super::{
    Frame, Row,
    layout::{Line, pinned},
};
use crate::patterns::patterns;
use loom_contract::{ChatEntryKind, ChatOrigin};
use serde::Serialize;

#[derive(Clone, PartialEq, Debug)]
pub(super) struct Block {
    pub start: usize,
    pub end: usize,
    pub kind: &'static str,
    pub percent: Option<u8>,
    pub heading_end: usize,
    /// For an input block: the submission it echoes, numbered in send order for the session.
    pub turn: Option<u64>,
    /// In the chat's live tail: the submission whose echo is above it (its turn).
    pub owner: Option<u64>,
}

impl Block {
    /// What the block is in the chat, from its layout; None for spacing and the live editor.
    pub(super) fn entry(&self) -> Option<ChatEntryKind> {
        Some(match self.kind {
            "input" if self.turn.is_some() => ChatEntryKind::User,
            "stack" => ChatEntryKind::Fold,
            "note" => ChatEntryKind::Note,
            "status" | "progress" => ChatEntryKind::Status,
            "gap" | "prompt" | "candidate" | "input" => return None,
            _ => ChatEntryKind::Agent,
        })
    }
}

impl Serialize for Block {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut out = s.serialize_struct("Block", 8)?;
        out.serialize_field("start", &self.start)?;
        out.serialize_field("end", &self.end)?;
        out.serialize_field("kind", self.kind)?;
        out.serialize_field("entry", &self.entry())?;
        out.serialize_field("percent", &self.percent)?;
        out.serialize_field("heading_end", &self.heading_end)?;
        out.serialize_field("turn", &self.turn)?;
        out.serialize_field("owner", &self.owner)?;
        out.end()
    }
}

#[derive(Serialize, Clone, PartialEq, Debug)]
pub(super) struct Activity {
    pub line: Option<usize>,
    pub state: &'static str,
    pub percent: Option<u8>,
}

pub(super) fn prompt(text: &str) -> Option<&str> {
    let path = text.strip_prefix("PS ").unwrap_or(text);
    if (text.starts_with("PS ") || path.as_bytes().get(1..3) == Some(b":\\"))
        && let Some((_, tail)) = path.split_once('>')
    {
        return Some(tail.trim_start_matches('>').trim());
    }
    let shell = ["➜", "$", "%", "λ"].into_iter().filter_map(|mark| text.strip_prefix(mark));
    for tail in patterns().composer_tail(text).into_iter().chain(shell) {
        if tail.is_empty() || tail.starts_with(char::is_whitespace) {
            return Some(tail.trim());
        }
    }
    for mark in ["$ ", "# ", "% "] {
        if let Some((prefix, tail)) = text.split_once(mark)
            && prefix.contains('@')
            && !prefix.contains("  ")
        {
            return Some(tail.trim());
        }
    }
    None
}

fn percentage(text: &str) -> Option<u8> {
    for (end, _) in text.match_indices('%') {
        let digits = &text[..end];
        let start = digits.trim_end_matches(|c: char| c.is_ascii_digit()).len();
        if digits[..start].ends_with(['.', '-']) {
            continue;
        }
        if let Ok(n) = digits[start..].parse::<u8>()
            && n <= 100
        {
            return Some(n);
        }
    }
    None
}

fn classify(line: &str) -> (&'static str, Option<u8>) {
    let text = line.trim();
    if text.is_empty() {
        return ("gap", None);
    }
    if let Some(tail) = prompt(text) {
        return (
            if tail.is_empty() {
                "prompt"
            } else {
                "candidate"
            },
            None,
        );
    }
    let percent = percentage(text);
    // Presentation only. A compact status line has a symbol and grouped fields.
    let indicator = text.split_once(' ').is_some_and(|(mark, body)| {
        mark.chars().count() == 1
            && !mark.starts_with(char::is_alphanumeric)
            && (matches!(mark.chars().next(), Some('\u{2801}'..='\u{28ff}'))
                || body
                    .strip_suffix(')')
                    .and_then(|s| s.rsplit_once('('))
                    .is_some_and(|(_, fields)| fields.contains(['·', '•'])))
    });
    if indicator
        || percent.is_some()
            && (text.starts_with(|c: char| c.is_ascii_digit())
                || text.contains(['█', '░', '▓', '━', '['])
                || text.ends_with('%'))
    {
        return ("progress", percent);
    }
    ("text", None)
}

// WRAPLINE joins two rows only when the text really ran to the edge. A full-width TUI
// repaint pads separate messages with spaces and can set the flag between them.
fn continues(current: &str, next: &str) -> bool {
    !current.trim().is_empty()
        && !current.ends_with("  ")
        && !matches!(classify(next).0, "gap" | "candidate" | "prompt" | "progress")
}

fn footer(
    rows: &[Row],
    lines: &[Line],
    cursor: usize,
    previous: Option<&Frame>,
) -> std::ops::Range<usize> {
    if !lines
        .get(cursor)
        .is_some_and(|l| prompt(l.text.trim()).is_some())
    {
        return 0..0;
    }
    let mut start = cursor;
    for i in (cursor.saturating_sub(5)..cursor).rev() {
        let line = &lines[i];
        if line.width == 0 {
            continue;
        }
        let right = start < cursor
            && line.indent > line.width / 3
            && line.width.abs_diff(lines[start].width) <= 3;
        if classify(&line.text).0 != "text"
            && !(right && percentage(&line.text).is_some())
        {
            break;
        }
        if !(line.rule || right || pinned(rows, i, cursor, previous)) {
            break;
        }
        start = i;
    }
    start..cursor
}

// Only a completed PTY write may supply an input identity: an echo on the screen is matched to
// a submission by its non-blank characters. The text is kept as it was written, for the chat
// history to show what was sent and where from.
#[derive(Clone)]
pub(crate) struct Submission {
    count: usize,
    digest: u64,
    /// Send order within the session; not part of the identity.
    pub(crate) turn: u64,
    pub(crate) origin: ChatOrigin,
    pub(crate) text: std::sync::Arc<str>,
}

impl PartialEq for Submission {
    fn eq(&self, other: &Self) -> bool {
        (self.count, self.digest) == (other.count, other.digest)
    }
}

impl Submission {
    pub(crate) fn new(text: &str, origin: ChatOrigin) -> Option<Self> {
        let mut hash = std::hash::DefaultHasher::new();
        let count = append(&mut hash, text);
        (count > 0).then(|| Self {
            count,
            digest: std::hash::Hasher::finish(&hash),
            turn: 0,
            origin,
            text: text.into(),
        })
    }
}

fn append(hash: &mut std::hash::DefaultHasher, text: &str) -> usize {
    use std::hash::Hash;
    let mut count = 0;
    for c in text.chars().filter(|c| !c.is_whitespace()) {
        c.hash(hash);
        count += 1;
    }
    count
}

// Each write covers one range, in submission order. Visual line breaks and the padding
// introduced by a TUI need not match the submitted text. An agent that redraws its
// conversation (after a resize) shows an echo again: a match out of order is that same
// submission once more, not a new one, so it gets the same turn.
fn echoes(lines: &[Line], log: &[Submission]) -> (Vec<usize>, Vec<Option<u64>>) {
    use std::hash::Hasher;
    let mut ends = vec![0; lines.len()];
    let mut turns = vec![None; lines.len()];
    let mut limit = lines.len();
    // Log entries below this one are still unmatched, in order.
    let mut bound = log.len();
    let max = log.iter().map(|s| s.count).max().unwrap_or(0);
    for start in (0..lines.len()).rev() {
        if log.is_empty() {
            break;
        }
        let Some(first) = prompt(lines[start].text.trim()).filter(|s| !s.is_empty()) else {
            continue;
        };
        let mut hash = std::hash::DefaultHasher::new();
        let mut count = 0;
        // (in order, log index, end row): an in-order match beats a repeat, then the newest.
        let mut matched: Option<(bool, usize, usize)> = None;
        for (offset, part) in std::iter::once(first)
            .chain(lines[start + 1..limit].iter().map(|l| l.text.trim()))
            .enumerate()
        {
            count += append(&mut hash, part);
            if count > max {
                break;
            }
            let key = (count, hash.finish());
            if part.is_empty() {
                continue;
            }
            let found = log[..bound]
                .iter()
                .rposition(|s| (s.count, s.digest) == key)
                .map(|index| (true, index))
                .or_else(|| log.iter().rposition(|s| (s.count, s.digest) == key).map(|index| (false, index)));
            if let Some((order, index)) = found
                && matched.is_none_or(|(o, best, _)| (order, index) > (o, best))
            {
                matched = Some((order, index, start + offset + 1));
            }
        }
        if let Some((order, index, end)) = matched {
            ends[start..end].fill(end);
            turns[start] = Some(log[index].turn);
            if order {
                bound = index;
            }
        }
        limit = start;
    }
    (ends, turns)
}

// Output is grouped by layout, not by the characters an agent happens to use:
// - a row starting at column 0 after a blank row opens a new item; indented rows, and rows
//   directly below without a blank, stay in it, so one reply with nested lists and wrapped
//   lines is one block;
// - indented rows that are muted (dim or tinted) right below an item's first line are its
//   details (a tool call), shown as a fold;
// - an item whose every row is muted is a note (elapsed time, interruptions): no bubble;
// - everything below the live editor is the TUI's own footer.
pub(super) fn project(
    rows: &[Row],
    surface: bool,
    cursor: usize,
    ended: bool,
    // The last capture and how many rows the scrollback moved up since it.
    previous: Option<(&Frame, usize)>,
    submitted: &[Submission],
) -> (Vec<Block>, Activity) {
    let moved = previous.map_or(0, |(_, moved)| moved);
    let previous = previous.map(|(frame, _)| frame);
    let mut blocks: Vec<Block> = Vec::new();
    let mut conversation = false;
    let mut editor = None;
    let lines: Vec<_> = rows.iter().map(Line::read).collect();
    // A hidden cursor during a repaint is not evidence that the editor disappeared.
    let mut cursor = if cursor == usize::MAX && !ended {
        previous
            .and_then(|f| f.blocks.iter().rfind(|b| b.kind == "prompt"))
            .and_then(|b| b.start.checked_sub(moved))
            .filter(|&start| {
                lines
                    .get(start)
                    .is_some_and(|l| patterns().is_composer(l.text.trim_start()))
            })
            .unwrap_or(cursor)
    } else {
        cursor
    };
    let (input, turns) = echoes(&lines, submitted);
    let mut edges = super::startup::borders(&lines, cursor, &input);
    // A TUI can show the terminal cursor away from its composer (placed for an input method,
    // or caught mid-repaint). Its composer is still the one between the rules at the bottom;
    // without it a full-screen TUI would fall back to one raw screen block.
    if edges.is_none()
        && cursor != usize::MAX
        && !ended
        && let Some((top, bottom)) = super::startup::borders(&lines, usize::MAX, &input)
    {
        edges = Some((top, bottom));
        cursor = (top + 1..bottom).find(|&j| lines[j].width > 0).unwrap_or(top + 1);
    }
    let status = footer(rows, &lines, cursor, previous);
    let edge = |i: usize| edges.is_some_and(|(top, bottom)| i == top || i == bottom);
    let blank = |i: usize| lines[i].width == 0;
    let mut item: Option<usize> = None;
    let push = |blocks: &mut Vec<Block>, start: usize, end: usize, kind, percent| {
        if let Some(last) = blocks
            .last_mut()
            .filter(|b| b.end == start && b.kind == kind && matches!(kind, "gap" | "status"))
        {
            last.end = end;
        } else {
            blocks.push(Block {
                start,
                end,
                heading_end: end,
                kind,
                percent,
                turn: None,
                owner: None,
            });
        }
    };
    let mut i = 0;
    while i < rows.len() {
        if edge(i) {
            item = None;
            i += 1;
            continue;
        }
        if input[i] > i {
            push(&mut blocks, i, input[i], "input", None);
            blocks.last_mut().unwrap().turn = turns[i];
            conversation = true;
            item = None;
            i = input[i];
            continue;
        }
        if status.contains(&i) || editor.is_some() && !blank(i) {
            push(&mut blocks, i, i + 1, "status", None);
            item = None;
            i += 1;
            continue;
        }
        if blank(i) {
            push(&mut blocks, i, i + 1, "gap", None);
            i += 1;
            continue;
        }
        // One logical line: the rows the terminal soft-wrapped.
        let mut end = i + 1;
        while end < rows.len()
            && rows[end - 1].wrap
            && input[end] == 0
            && !edge(end)
            && !status.contains(&end)
            && continues(&lines[end - 1].text, &lines[end].text)
        {
            end += 1;
        }
        let logical: String = lines[i..end].iter().map(|l| l.text.as_str()).collect();
        let (kind, percent) = classify(&logical);
        // A TUI can leave the composer and its hints below a changing status line.
        if ((i..end).contains(&cursor) || edges.is_some_and(|(a, b)| a < i && i < b))
            && !super::startup::choice(&lines, i)
            && patterns().is_composer(logical.trim_start())
            && matches!(kind, "candidate" | "prompt")
        {
            editor = Some(blocks.len());
            conversation = true;
            push(&mut blocks, i, end, "prompt", None);
            item = None;
            i = end;
            continue;
        }
        // An empty shell prompt left in the scrollback.
        if kind == "prompt" {
            conversation = true;
            push(&mut blocks, i, end, "prompt", None);
            item = None;
            i = end;
            continue;
        }
        if kind == "progress" {
            push(&mut blocks, i, end, "progress", percent);
            item = None;
            i = end;
            continue;
        }
        let gap = blocks.last().is_some_and(|b| b.kind == "gap");
        let joins = item.is_some_and(|index| {
            let current = &blocks[index];
            let note = rows[current.start..current.end].iter().all(|r| r.muted || r.runs.is_empty());
            // A muted row at the margin (elapsed time) never extends a reply above it.
            let margin_note = lines[i].indent == 0 && rows[i].muted && !note;
            !margin_note && (lines[i].indent > 0 || !gap && (note == rows[i].muted))
        });
        if let Some(index) = item.filter(|_| joins) {
            while blocks.len() > index + 1 {
                blocks.pop();
            }
            blocks[index].end = end;
        } else {
            push(&mut blocks, i, end, "flow", None);
            item = Some(blocks.len() - 1);
        }
        i = end;
    }
    // Shape each item: a fold for tool calls, no bubble for notes.
    let mut shaped = Vec::with_capacity(blocks.len());
    for mut block in blocks {
        if block.kind != "flow" {
            shaped.push(block);
            continue;
        }
        let shown = |r: &Row| !r.runs.iter().all(|run| run.text.trim().is_empty());
        // Every row muted: a status note wrapped by the agent itself, nothing to unfold.
        if rows[block.start..block.end].iter().all(|r| r.muted || !shown(r)) {
            block.kind = "note";
            shaped.push(block);
            continue;
        }
        let mut heading = block.start + 1;
        // A blank row after a wrap is padding a TUI wrote to the edge, not more of the heading.
        while heading < block.end && rows[heading - 1].wrap && !rows[heading].muted && shown(&rows[heading]) {
            heading += 1;
        }
        // A tool call: its first line or the indented row right below it is muted. Everything
        // indented under it is its output, muted or not (an expanded file read, a diff), and
        // stays in the fold instead of becoming a bubble.
        // Or it grew indented rows right after the user clicked it: the agent expanded it.
        let grew = previous.is_some_and(|p| {
            p.expanded
                .iter()
                .any(|&(line, len)| line == p.first + moved + block.start && block.end - block.start > len)
        });
        // A first line that lines up with the grid under it is the top of a table, not a
        // call: a table's header is drawn in color, so it reads as muted like a call would.
        let table = rows[block.start].aligned && rows[heading].aligned;
        // A call names itself on its first line; a lone marker there (a reply whose first
        // line is a table of empty cells) has nothing to fold under.
        let named = rows[block.start]
            .runs
            .iter()
            .flat_map(|r| r.text.chars())
            .filter(|c| !c.is_whitespace())
            .nth(1)
            .is_some();
        let tool = heading < block.end
            && named
            && lines[heading].indent > 0
            && shown(&rows[heading])
            && !table
            && (rows[block.start].muted || rows[heading].muted || grew);
        if tool {
            // Text back at the margin is no longer indented under the call.
            let rest = block.end;
            let end = (heading..rest)
                .find(|&j| shown(&rows[j]) && lines[j].indent == 0)
                .unwrap_or(rest);
            block.kind = "stack";
            block.heading_end = heading;
            block.end = end;
            shaped.push(block);
            if end < rest {
                let note = rows[end..rest].iter().all(|r| r.muted || !shown(r));
                shaped.push(Block {
                    start: end,
                    end: rest,
                    heading_end: rest,
                    kind: if note { "note" } else { "flow" },
                    percent: None,
                    turn: None,
                    owner: None,
                });
            }
            continue;
        }
        if rows[block.start..block.end].iter().all(|r| r.muted || !shown(r)) {
            block.kind = "note";
        }
        block.heading_end = block.end;
        shaped.push(block);
    }
    let mut blocks = shaped;
    // Shaping can insert blocks, so find the editor again.
    editor = editor.and_then(|_| blocks.iter().rposition(|b| b.kind == "prompt"));
    if surface && !conversation {
        blocks = vec![Block {
            start: 0,
            end: rows.len(),
            heading_end: rows.len(),
            kind: "surface",
            percent: None,
            turn: None,
            owner: None,
        }];
        editor = None;
    }
    while blocks.last().is_some_and(|b| b.kind == "gap") {
        blocks.pop();
    }
    let last = if let Some(index) = editor {
        blocks[..index]
            .iter()
            .rev()
            .find(|b| !matches!(b.kind, "gap" | "note" | "status"))
            .filter(|b| b.kind == "progress" && cursor.saturating_sub(b.end) < 5)
            .or_else(|| blocks.get(index))
    } else {
        blocks.last()
    };
    let mut activity = Activity {
        state: "idle",
        percent: None,
        line: None,
    };
    if ended {
        activity.state = "ended"
    } else if let Some(b) = last {
        activity.state = match b.kind {
            "surface" => "surface",
            "prompt" if (b.start..b.end).contains(&cursor) || cursor == usize::MAX => "prompt",
            "input" if (b.start..b.end).contains(&cursor) => "editing",
            "progress" => {
                activity.line = Some(b.start);
                activity.percent = b.percent;
                "progress"
            }
            "stack" => "group",
            _ => "output",
        };
    }
    (blocks, activity)
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    /// A frame whose log numbers `sent` as turns 0, 1, ...
    pub(in crate::display) fn with_turns(text: &[&str], sent: &[&str]) -> Frame {
        let mut frame = with_log(text, None, &[]);
        let mut log = log(sent);
        for (i, s) in log.iter_mut().enumerate() {
            s.turn = i as u64;
        }
        let cursor = frame.rows.len() - 1;
        (frame.blocks, frame.activity) = project(&frame.rows, false, cursor, false, None, &log);
        frame
    }
    fn screen(text: &[&str], previous: Option<&Frame>) -> Frame {
        with_log(text, previous, &[])
    }
    pub(in crate::display) fn log(text: &[&str]) -> Vec<Submission> {
        text.iter().filter_map(|s| Submission::new(s, ChatOrigin::Chat)).collect()
    }
    fn with_log(text: &[&str], previous: Option<&Frame>, sent: &[&str]) -> Frame {
        let rows: Vec<_> = text
            .iter()
            .map(|s| Row {
                runs: vec![super::super::Run {
                    text: s.to_string(),
                    width: s.chars().count(),
                    fg: "#fff".into(),
                    bg: "#16181d".into(),
                    style: 0,
                    link: None,
                }],
                wrap: false,
                aligned: super::super::layout::aligned(s),
                muted: false,
            })
            .collect();
        let cursor = rows.len() - 1;
        let (blocks, activity) = project(&rows, false, cursor, false, previous.map(|p| (p, 0)), &log(sent));
        Frame {
            text_output: false,
            settling: false,
            history: 0,
            first: 0,
            mouse_start: None,
            reports: Default::default(),
            agent: None,
            agent_wait: None,
            agent_known: Default::default(),
            rows,
            blocks,
            activity,
            cursor: Some((cursor, 0)),
            ended: false,
            expanded: Vec::new(),
        }
    }

    #[test]
    fn a_reply_padded_to_the_edge_is_not_a_fold() {
        // Codex writes a reply row out to the last column, so the terminal marks it wrapped and
        // the next row is blank. Its muted "Worked for" line below is not tool output.
        let row = |text: &str, wrap: bool, muted: bool| Row {
            runs: vec![super::super::Run {
                text: text.to_string(),
                width: text.chars().count(),
                fg: "#fff".into(),
                bg: "#16181d".into(),
                style: 0,
                link: None,
            }],
            wrap,
            aligned: false,
            muted,
        };
        let rows = vec![
            row("• 안녕하세요!", true, false),
            row("", false, false),
            row("  Worked for 2s • 4:47 AM", false, true),
            row("", false, false),
            row("› ", false, false),
        ];
        let (blocks, _) = project(&rows, false, 4, false, None, &[]);
        assert_eq!(blocks[0].kind, "flow");
    }

    #[test]
    fn a_table_with_a_colored_header_is_a_reply_not_a_fold() {
        // Codex starts a reply that is a table with the colored header on the bullet's row,
        // then dim separators and plain rows indented under it.
        let row = |text: &str, muted: bool| Row {
            runs: vec![super::super::Run {
                text: text.to_string(),
                width: text.chars().count(),
                fg: "#fff".into(),
                bg: "#16181d".into(),
                style: 0,
                link: None,
            }],
            wrap: false,
            aligned: super::super::layout::aligned(text),
            muted,
        };
        let rows = vec![
            row("• 열1    열2    열3", true),
            row("  ━━━━━  ━━━━━  ━━━━━", true),
            row("   A1     B1     C1", false),
            row("  ─────  ─────  ─────", true),
            row("   A2     B2     C2", false),
            row("", false),
            row("  Worked for 2s • 5:28 AM", true),
            row("", false),
            row("› ", false),
        ];
        let (blocks, _) = project(&rows, false, 8, false, None, &[]);
        assert_eq!(
            (blocks[0].kind, blocks[0].start, blocks[0].end),
            ("flow", 0, 7)
        );
        // The same table with empty cells leaves the bullet alone on its row.
        let rows = vec![
            row("•", true),
            row("  ━━━━━  ━━━━━  ━━━━━", true),
            row("", false),
            row("  ─────  ─────  ─────", true),
            row("", false),
            row("", false),
            row("  Worked for 2s • 5:28 AM", true),
            row("", false),
            row("› ", false),
        ];
        let (blocks, _) = project(&rows, false, 8, false, None, &[]);
        assert_ne!(blocks[0].kind, "stack");
        // A call above its output still folds.
        let rows = vec![
            row("• Ran cargo test", false),
            row("  └ running 3 tests", true),
            row("    test a ... ok", true),
            row("", false),
            row("› ", false),
        ];
        let (blocks, _) = project(&rows, false, 4, false, None, &[]);
        assert_eq!(blocks[0].kind, "stack");
    }

    #[test]
    fn selection_is_output_and_a_repeated_echo_is_the_same_turn() {
        let menu = [
            "› 1. Update",
            "  2. Skip",
            "  3. Later",
            "",
            "Enter to select",
        ];
        for sent in [vec![], vec!["1"], vec!["tool"]] {
            let frame = with_log(&menu, None, &sent);
            assert_eq!((frame.blocks[0].kind, frame.blocks[0].end), ("flow", 3));
            assert!(frame.blocks.iter().all(|b| b.kind != "input"));
        }
        // Sent once and shown twice: the agent redrew it, so both copies are turn 0. Sent twice:
        // two turns.
        let rows = ["› hello", "• reply", "› hello", "• reply", "› next", "› "];
        let turns = |sent: &[&str]| {
            let mut log = log(sent);
            for (i, s) in log.iter_mut().enumerate() {
                s.turn = i as u64;
            }
            let lines: Vec<_> = with_log(&rows, None, &[]).rows.iter().map(Line::read).collect();
            echoes(&lines, &log).1.into_iter().flatten().collect::<Vec<_>>()
        };
        assert_eq!(turns(&["hello", "next"]), [0, 0, 1]);
        assert_eq!(turns(&["hello", "hello", "next"]), [0, 1, 2]);
        // A redraw of the last two turns after a resize repeats them in order.
        let rows = ["› a", "• 1", "› b", "• 2", "› a", "• 1", "› b", "• 2", "› "];
        let lines: Vec<_> = with_log(&rows, None, &[]).rows.iter().map(Line::read).collect();
        let mut sent = log(&["a", "b"]);
        sent[1].turn = 1;
        assert_eq!(echoes(&lines, &sent).1.into_iter().flatten().collect::<Vec<_>>(), [0, 1, 0, 1]);
    }

    #[test]
    fn startup_stays_hidden_during_tui_repaints() {
        use crate::{Input, display::startup::Startup};
        use std::time::Instant;
        let mut gate = Startup::default();
        let now = Instant::now();
        let a = screen(&["✢ Thinking… (9s · ↓ 936 tokens)", "banner", "❯ "], None);
        let mut b = screen(
            &["· Thinking… (10s · ↓ 1.1k tokens)", "banner", "❯ "],
            Some(&a),
        );
        gate.input(
            &Input::Key {
                key: "ArrowDown".into(),
                ctrl: false,
                shift: false,
                alt: false,
            },
            Some(&a),
            None,
            now,
        );
        assert!(!gate.observe(Some(&a), &b, now));
        assert!(gate.input(&Input::Submit("hello".into()), Some(&a), None, now));
        gate.begin_at(0);
        let blank = screen(&["", "", ""], Some(&a));
        gate.observe(Some(&a), &blank, now);
        gate.observe(Some(&blank), &b, now);
        gate.present(&mut b);
        assert!(b.blocks.iter().all(|b| b.start >= 2));
        let mut redraw = with_log(&["❯ hello", "answer", "❯ "], Some(&a), &["hello"]);
        gate.observe(Some(&a), &redraw, now);
        gate.present(&mut redraw);
        assert_eq!(redraw.blocks[0].start, 0);
        assert_eq!(redraw.blocks[0].kind, "input");
        let (blocks, _) = project(&a.rows, false, usize::MAX, false, Some((&a, 0)), &[]);
        assert!(blocks.iter().any(|b| b.kind == "prompt" && b.start == 2));
    }

    #[test]
    fn startup_reveals_only_interactions_until_chat() {
        use crate::{Input, display::startup::Startup};
        use std::time::Instant;
        let now = Instant::now();
        let mut gate = Startup::default();
        let intro = screen(&["Claude Code", "welcome", "❯ "], None);
        let mut out = intro.clone();
        gate.observe(None, &intro, now);
        gate.present(&mut out);
        assert!(out.blocks.is_empty());
        assert!(!gate.input(&Input::Submit("codex".into()), Some(&intro), None, now));
        for lines in [
            vec!["Update available", "› 1. Update", "  2. Skip"],
            vec!["Trust this folder?", "› 1. Yes", "2. No", "3. Later"],
            vec!["Run tool? [Y/n]"],
        ] {
            let menu = screen(&lines, None);
            assert!(gate.observe(Some(&intro), &menu, now));
            let mut out = menu.clone();
            gate.present(&mut out);
            assert_eq!(out.blocks[0].kind, "choice");
            assert!(gate.input(&Input::Submit("1".into()), Some(&menu), None, now));
            gate.observe(Some(&menu), &menu, now);
            gate.present(&mut out);
            assert!(out.blocks.is_empty());
            let mut repaint = lines.clone();
            repaint.push("☀ 1123");
            let mut updated = screen(&repaint, Some(&menu));
            assert!(!gate.observe(Some(&menu), &updated, now));
            gate.present(&mut updated);
            assert!(updated.blocks.is_empty());
            gate.observe(Some(&menu), &intro, now);
        }
        let key = |key: &str| Input::Key {
            key: key.into(),
            ctrl: false,
            shift: false,
            alt: false,
        };
        gate.input(&key("ArrowDown"), Some(&intro), None, now);
        assert!(!gate.observe(Some(&intro), &intro, now));
        let changed = screen(&["first", "❯ second"], None);
        assert!(gate.observe(Some(&intro), &changed, now));
        assert!(gate.input(&key("Enter"), Some(&changed), None, now));
        gate.observe(Some(&changed), &intro, now);
        assert!(gate.input(&Input::Submit("hi".into()), Some(&intro), None, now));
        let mut answer = with_log(
            &["Claude Code", "welcome", "❯ hi", "● answer", "❯ "],
            None,
            &["hi"],
        );
        gate.present(&mut answer);
        assert_eq!(answer.blocks[0].kind, "input");
        assert!(
            answer
                .blocks
                .iter()
                .any(|b| b.start == 3 && b.kind == "flow")
        );
    }

    // Codex opens with an "Update available" box above its banner when a newer version is out.
    // The box only informs; with the composer live below it, a chat send is the first prompt.
    #[test]
    fn an_update_notice_above_a_live_composer_is_not_a_menu() {
        use crate::{Input, display::startup::Startup};
        use std::time::Instant;
        let now = Instant::now();
        let rule = "────────────────────────────────────────────────────";
        let lines = [
            "╭──────────────────────────────────────────╮",
            "│ ✨Update available! 0.177.1 -> 0.177.3   │",
            "│ Run npm install -g @openai/codex to update│",
            "╰──────────────────────────────────────────╯",
            "",
            ">_ OpenAI Codex (v0.177.1)",
            "",
            "/init - create an AGENTS.md file with instructions for Codex",
            "",
            "                         ⚠ 5h limit: only <1% left",
            rule,
            "› Ask Codex to do anything",
            rule,
            "  GPT-6-Luna low · ~ · Context 0% used",
        ];
        let mut frame = screen(&lines, None);
        (frame.blocks, frame.activity) = project(&frame.rows, false, 11, false, None, &[]);
        frame.cursor = Some((11, 2));
        assert!(frame.blocks.iter().any(|b| b.kind == "prompt" && b.start == 11));
        let mut gate = Startup::default();
        gate.observe(None, &frame, now);
        let mut out = frame.clone();
        gate.present(&mut out);
        assert!(out.blocks.iter().all(|b| b.kind != "choice"));
        assert_ne!(out.activity.state, "choice");
        assert!(gate.input(&Input::Submit("안녕".into()), Some(&frame), None, now));
        assert!(gate.started);
        // The same notice with no composer below it (Codex's update menu) is still a choice.
        let menu = screen(&["✨Update available! 0.177.1 -> 0.177.3", "› 1. Update now", "  2. Skip"], None);
        let mut gate = Startup::default();
        gate.observe(None, &menu, now);
        let mut out = menu.clone();
        gate.present(&mut out);
        assert_eq!(out.blocks[0].kind, "choice");
    }

    // Typing in the terminal view leaves the draft in the TUI's own composer. Claude Code
    // hides the terminal cursor and draws its own, so the composer must be found by its
    // paired rules alone, draft or not.
    #[test]
    fn a_draft_typed_in_the_terminal_stays_in_the_hidden_cursor_composer() {
        let rule = "────────────────────────────────────────────────────";
        let frame = screen(
            &["● 답변입니다.", "", rule, "❯ 터미널에서 치던 중", rule, "  ? for shortcuts"],
            None,
        );
        let (blocks, activity) = project(&frame.rows, false, usize::MAX, false, None, &[]);
        assert_eq!(
            blocks.iter().map(|b| (b.kind, b.start, b.end)).collect::<Vec<_>>(),
            [("flow", 0, 1), ("gap", 1, 2), ("prompt", 3, 4), ("status", 5, 6)]
        );
        assert_eq!(activity.state, "prompt");
        // An earlier echoed input between rules higher up is not the composer.
        let frame = screen(
            &[rule, "❯ 예전 입력", rule, "● 답변", "", "", "", "", "", "❯ 아래 다른 줄"],
            None,
        );
        let (blocks, _) = project(&frame.rows, false, usize::MAX, false, None, &[]);
        assert!(blocks.iter().all(|b| !(b.kind == "prompt" && b.start == 1)));
    }

    #[test]
    fn paired_rules_belong_to_the_editor_only() {
        let rule = "────────────────────────────────────────────────────";
        let frame = screen(
            &[
                "• reply",
                rule,
                "body",
                rule,
                "❯ draft",
                rule,
                "  shortcuts",
            ],
            None,
        );
        let (blocks, _) = project(&frame.rows, false, 4, false, None, &[]);
        assert!(blocks.iter().any(|b| b.start <= 1 && b.end > 1));
        assert!(
            blocks
                .iter()
                .all(|b| !(b.start <= 3 && b.end > 3) && !(b.start <= 5 && b.end > 5))
        );
        assert!(blocks.iter().any(|b| b.start == 4 && b.kind == "prompt"));
        let single = screen(&["answer", rule, "› "], None);
        assert!(single.blocks.iter().any(|b| b.start <= 1 && b.end > 1));
    }

    #[test]
    fn submit_ends_before_immediate_output_even_with_wrap_flags() {
        let mut frame = screen(&["› read 정", "  답", "result", "› "], None);
        frame.rows[1].wrap = true;
        let (blocks, _) = project(&frame.rows, false, 3, false, None, &log(&["read 정답"]));
        assert_eq!((blocks[0].kind, blocks[0].end), ("input", 2));
        assert_eq!((blocks[1].kind, blocks[1].start), ("flow", 2));
        assert!(
            echoes(
                &frame.rows.iter().map(Line::read).collect::<Vec<_>>(),
                &log(&["not echoed"])
            )
            .0
            .iter()
            .all(|end| *end == 0)
        );
    }

    #[test]
    fn tool_output_stays_in_its_fold_even_when_not_muted() {
        // Detail below a plain heading: the muted first detail marks the tool call, and the
        // default-colored lines after it are still its output.
        let mut frame = screen(
            &["● run", "    tool detail", "  first", "  second", "❯ "],
            None,
        );
        frame.rows[1].wrap = true;
        frame.rows[1].muted = true;
        let (blocks, _) = project(&frame.rows, false, 4, false, None, &[]);
        assert_eq!(
            (blocks[0].kind, blocks[0].start, blocks[0].heading_end, blocks[0].end),
            ("stack", 0, 1, 4)
        );
        assert_eq!(blocks[1].kind, "prompt");
        // A collapsed group ("Read 1 file") is a dim line; expanded, its file lines are
        // default-colored and may contain blank rows. One plain fold, never a bubble.
        let mut frame = screen(
            &[
                "● 답변입니다.",
                "",
                "● Read 1 file (ctrl+o to expand)",
                "",
                "● 다음 답변",
                "❯ ",
            ],
            None,
        );
        frame.rows[2].muted = true;
        let (blocks, _) = project(&frame.rows, false, 5, false, None, &[]);
        assert_eq!(
            blocks.iter().map(|b| (b.kind, b.start, b.end)).collect::<Vec<_>>(),
            [
                ("flow", 0, 1),
                ("gap", 1, 2),
                ("note", 2, 3),
                ("gap", 3, 4),
                ("flow", 4, 5),
                ("prompt", 5, 6),
            ]
        );
        let mut frame = screen(
            &[
                "● Read 1 file (ctrl+o to collapse)",
                "  ⎿  src/main.rs",
                "     fn main() {",
                "",
                "         run();",
                "     }",
                "",
                "● 다음 답변",
                "❯ ",
            ],
            None,
        );
        frame.rows[0].muted = true;
        let (blocks, _) = project(&frame.rows, false, 8, false, None, &[]);
        assert_eq!(
            blocks.iter().map(|b| (b.kind, b.start, b.heading_end, b.end)).collect::<Vec<_>>(),
            [
                ("stack", 0, 1, 6),
                ("gap", 6, 7, 7),
                ("flow", 7, 8, 8),
                ("prompt", 8, 9, 9),
            ]
        );
    }

    #[test]
    fn paragraphs_and_right_aligned_footer_have_distinct_ranges() {
        let frame = screen(
            &[
                "• 첫 문단",
                "",
                "  다음 문단",
                "  이어지는 내용",
                "",
                "  마지막 문단",
                "            quota 7%",
                "====================",
                "› ",
            ],
            None,
        );
        let ranges: Vec<_> = frame
            .blocks
            .iter()
            .map(|b| (b.kind, b.start, b.end))
            .collect();
        assert_eq!(ranges, [("flow", 0, 6), ("status", 6, 8), ("prompt", 8, 9)]);
        assert_eq!(frame.activity.state, "prompt");
    }

    #[test]
    fn stationary_footer_is_separate_only_with_scroll_evidence() {
        let first = screen(&["old", "middle", "footer", "❯ "], None);
        let second = screen(&["middle", "new", "footer", "❯ "], Some(&first));
        assert_eq!(first.blocks[0].end, 3);
        assert_eq!(second.blocks[0].end, 2);
        assert_eq!(second.blocks[1].kind, "status");
        let third = screen(&["middle", "new", "footer", "❯ edit"], Some(&second));
        assert_eq!(third.blocks, second.blocks);
    }

    #[test]
    fn preserve_indented_tables_and_new_turns() {
        let mut frame = with_log(
            &[
                "● answer",
                "",
                "  key    value",
                "› next",
                "● tool",
                "    log",
                "❯ ",
            ],
            None,
            &["next"],
        );
        assert_eq!(
            frame.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            ["flow", "input", "flow", "prompt"]
        );
        // The table stays inside the reply on the monospace grid.
        assert_eq!((frame.blocks[0].start, frame.blocks[0].end), (0, 3));
        assert!(frame.rows[2].aligned && !frame.rows[0].aligned);
        // Muted output under a tool call folds.
        frame.rows[5].muted = true;
        let (blocks, _) = project(&frame.rows, false, 6, false, None, &log(&["next"]));
        assert_eq!(
            blocks.iter().map(|b| (b.kind, b.heading_end)).collect::<Vec<_>>(),
            [("flow", 3), ("input", 4), ("stack", 5), ("prompt", 7)]
        );
    }
    #[test]
    fn painted_turns_split_without_changing_terminal_rows() {
        use crate::{Replies, Size};
        use alacritty_terminal::{Term, term::Config, vte::ansi::Processor};
        use std::sync::{Arc, Mutex, mpsc::sync_channel};
        let size = Size(40, 10);
        let (tx, _) = sync_channel(8);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        for text in [
            "",
            "› 안녕",
            "• 안녕하세요",
            "Worked for 2s • 10:39 PM",
            "› hello",
            "■ Interrupted",
            "› 다시",
            "• Working (17s • esc to interrupt)",
        ] {
            let width = text
                .chars()
                .map(|c| if ('가'..='힣').contains(&c) { 2 } else { 1 })
                .sum::<usize>();
            let bg = if text.is_empty() || text.starts_with('›') {
                "\x1b[48;5;238m"
            } else if text.starts_with("Worked") {
                "\x1b[0;2m"
            } else {
                "\x1b[0m"
            };
            parser.advance(
                &mut term,
                format!("{bg}{text}{}", " ".repeat(40 - width)).as_bytes(),
            );
        }
        let frame = super::super::Frame::capture_after(
            &term,
            false,
            None,
            &log(&["안녕", "hello", "다시"]),
        );
        assert!(frame.rows[0].wrap && frame.rows[1].wrap);
        assert_ne!(frame.rows[1].runs[0].bg, "#16181d");
        assert_eq!(
            frame.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            [
                "gap", "input", "flow", "note", "input", "flow", "input", "progress"
            ]
        );
        assert_eq!(frame.activity.state, "progress");
        assert!(continues("› long text", "continued text"));
        assert!(!continues("› padded      ", "• reply"));
        assert!(!continues("answer", "› next"));
    }

    #[test]
    fn prompt_forms_and_percentages() {
        for text in [
            r"PS C:\Users\Future> dir",
            r"C:\temp>echo ok",
            "› 한글",
            "❯ git status",
            "dev@host:~$ ls",
        ] {
            assert_eq!(classify(text).0, "candidate");
        }
        assert_eq!(classify("PS C:\\> ").0, "prompt");
        assert_eq!(classify("x > y").0, "text");
        assert_eq!(classify("⠹ Working").0, "progress");
        assert_eq!(classify("Download [██░] 67%"), ("progress", Some(67)));
        assert_eq!(classify("107%").1, None);
        assert_eq!(classify("1.5%").1, None);
    }

    // One Claude Code reply with nested bullets, a soft-wrapped row that overflowed to
    // column 0, hanging indents, a closing paragraph and the dim elapsed-time line.
    #[test]
    fn one_reply_keeps_nested_bullets_and_wrapped_lines_in_one_box() {
        let text = [
            "❯ 신중하게 고민해봐",
            "",
            "● 다시 살펴봤습니다. 파일 내용은 한 줄이 전부입니다.",
            "",
            "  - \"사과\"는 동음이의어입니다. 과일일 수도 있고 잘못을 비는 사과일 수도 있어요. 내가 뭐라고 했",
            "게?에 사과라고 답하는 건 말장난 같습니다. 미안하다고 했다는",
            "    뜻이거나, 과일 사과와 헷갈리게 하는 퀴즈일 수 있어요.",
            "  - \"내가\"가 누구인지는 알 수 없습니다. 그래서 정답이 맞는지 확인할 수",
            "    없어요.",
            "  - 파일에 제게 시키는 지시는 없습니다.",
            "",
            "  제가 놓친 의도가 있다면 알려주세요. 말씀해 주시면 거",
            "  들겠습니다.",
            "",
            "✻ Sautéed for 7s · done 3:06 AM",
            "",
            "❯ ",
        ];
        let sent = log(&["신중하게 고민해봐"]);
        for overflow_flag in [true, false] {
            let mut frame = with_log(&text, None, &[]);
            frame.rows[4].wrap = overflow_flag;
            frame.rows[14].muted = true;
            let (blocks, activity) = project(&frame.rows, false, 16, false, None, &sent);
            let ranges: Vec<_> = blocks.iter().map(|b| (b.kind, b.start, b.end)).collect();
            assert_eq!(
                ranges,
                [
                    ("input", 0, 1),
                    ("gap", 1, 2),
                    ("flow", 2, 13),
                    ("gap", 13, 14),
                    ("note", 14, 15),
                    ("gap", 15, 16),
                    ("prompt", 16, 17),
                ]
            );
            assert_eq!(activity.state, "prompt");
        }
    }

    #[test]
    fn tool_calls_fold_but_hard_wrapped_replies_do_not() {
        let mut frame = screen(
            &[
                "● 답변 첫 줄이 길어서 다음 줄로",
                "  이어집니다. 접히면 안 됩니다.",
                "",
                "● Read(src/main.rs)",
                "  ⎿  Read 10 lines",
                "",
                "• Ran cargo test",
                "  └ ok",
                "",
                "■ Interrupted",
                "❯ ",
                "  ? for shortcuts",
            ],
            None,
        );
        for i in [4, 7, 9] {
            frame.rows[i].muted = true;
        }
        let (blocks, _) = project(&frame.rows, false, 10, false, None, &[]);
        let ranges: Vec<_> = blocks
            .iter()
            .map(|b| (b.kind, b.start, b.end, b.heading_end))
            .collect();
        assert_eq!(
            ranges,
            [
                ("flow", 0, 2, 2),
                ("gap", 2, 3, 3),
                ("stack", 3, 5, 4),
                ("gap", 5, 6, 6),
                ("stack", 6, 8, 7),
                ("gap", 8, 9, 9),
                ("note", 9, 10, 10),
                ("prompt", 10, 11, 11),
                ("status", 11, 12, 12),
            ]
        );
    }

    #[test]
    fn painted_input_continuation_stays_in_bubble() {
        use super::super::Run;
        let row = |text: &str, bg: &str| Row {
            runs: vec![Run {
                text: text.into(),
                width: text.len(),
                fg: "#fff".into(),
                bg: bg.into(),
                style: 0,
                link: None,
            }],
            wrap: false,
            aligned: false,
            muted: false,
        };
        let rows = [
            row("› 긴 입력", "#333"),
            row("  이어지는 입력", "#333"),
            row("  다른 출력", "#16181d"),
        ];
        let (blocks, _) = project(
            &rows,
            false,
            9,
            false,
            None,
            &log(&["긴 입력 이어지는 입력"]),
        );
        assert_eq!(blocks[0].kind, "input");
        assert_eq!(blocks[0].end, 2);
        assert_eq!(blocks[1].kind, "flow");
    }
}
