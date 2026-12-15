use super::{Row, layout::Line};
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
    pub submission: Option<std::sync::Arc<str>>,
}

impl Block {
    /// What the block is in the chat, from its layout; None for spacing and the live editor.
    pub(super) fn entry(&self) -> Option<ChatEntryKind> {
        Some(match self.kind {
            "input" if self.turn.is_some() => ChatEntryKind::User,
            "stack" => ChatEntryKind::Fold,
            "note" => ChatEntryKind::Note,
            "status" => return None,
            "progress" => ChatEntryKind::Status,
            "gap" | "prompt" | "candidate" | "input" => return None,
            _ => ChatEntryKind::Agent,
        })
    }
}

impl Serialize for Block {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut out = s.serialize_struct("Block", 9)?;
        out.serialize_field("start", &self.start)?;
        out.serialize_field("end", &self.end)?;
        out.serialize_field("kind", self.kind)?;
        out.serialize_field("entry", &self.entry())?;
        out.serialize_field("percent", &self.percent)?;
        out.serialize_field("heading_end", &self.heading_end)?;
        out.serialize_field("turn", &self.turn)?;
        out.serialize_field("owner", &self.owner)?;
        out.serialize_field("submission", &self.submission)?;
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

fn footer(lines: &[Line], cursor: usize) -> std::ops::Range<usize> {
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
        if !(line.rule || right) {
            break;
        }
        start = i;
    }
    start..cursor
}

/// A row's text as one value, 0 when the row is blank.
pub(super) fn content(row: &Row) -> u64 {
    use std::hash::{Hash, Hasher};
    let text: String = row.runs.iter().map(|r| r.text.as_str()).collect();
    let text = text.trim();
    if text.is_empty() {
        return 0;
    }
    let mut h = std::hash::DefaultHasher::new();
    text.hash(&mut h);
    h.finish().max(1)
}

/// The screen as it stood when a submission was written. Whatever the submission causes is
/// painted afterwards, in space the screen did not occupy then: blank rows, the composer and
/// what lies below it. A row there whose text the screen did not hold is the submission's
/// output, however the agent renders or repaints it; nothing here depends on its echo.
#[derive(Default, Debug)]
pub(crate) struct Before {
    /// Session line of the composer.
    composer: usize,
    /// Session line of `rows[0]`, the first visible row.
    top: usize,
    /// `content` of each visible row.
    rows: Vec<u64>,
}

impl Before {
    pub(super) fn new(composer: usize, top: usize, rows: Vec<u64>) -> Self {
        Self { composer, top, rows }
    }

    /// Which of `rows`, whose first is session line `first`, were painted after the submission.
    /// A row the screen held above the composer, even redrawn in place, is earlier output, as
    /// long as the screen still shows any of what it held there: a screen replaced outright
    /// keeps no positions, only texts to compare.
    pub(super) fn fresh<'a>(&'a self, first: usize, rows: &'a [Row]) -> impl Fn(usize) -> bool + 'a {
        let held = self.composer.saturating_sub(self.top).min(self.rows.len());
        let anchored = self.rows[..held].iter().enumerate().any(|(i, &text)| {
            text != 0
                && (self.top + i).checked_sub(first).and_then(|at| rows.get(at)).is_some_and(|r| content(r) == text)
        });
        move |i| {
            let line = first + i;
            let free = !anchored
                || line >= self.composer
                || line.checked_sub(self.top).and_then(|j| self.rows.get(j)) == Some(&0);
            free && {
                let text = content(&rows[i]);
                text != 0 && !self.rows.contains(&text)
            }
        }
    }
}

// The write log owns the message. The digest only helps locate an optional terminal echo.
#[derive(Clone)]
pub(crate) struct Submission {
    count: usize,
    digest: u64,
    /// Send order within the session; not part of the identity.
    pub(crate) turn: u64,
    /// The screen when it was written: where its output can begin.
    pub(crate) before: std::sync::Arc<Before>,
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
            before: Default::default(),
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
        let text = lines[start].text.trim();
        let first = prompt(text).or_else(|| patterns().input_tail(text).map(str::trim));
        let Some(first) = first.filter(|s| !s.is_empty()) else {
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
        // An echo the agent rendered rather than repeated: the newest unmatched submission whose
        // words it shows. It only keeps the echo out of the reply; the reply's place comes from
        // the write log (`Before`), whether or not any echo is found.
        if matched.is_none() && !super::startup::choice(lines, start) {
            matched = log[..bound].iter().enumerate().rev().find_map(|(index, s)| {
                rendered(&s.text, first, &lines[start + 1..limit]).map(|rows| (true, index, start + rows))
            });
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

/// Rows, from an input row whose text after the mark is `first`, that show `sent` as the agent
/// rendered it. Rendering can turn marks into styling, break lines, or cut the end, but never
/// adds words: the letters and digits shown, read on across rows, start the submission's own,
/// and cover at least half of them. Punctuation and symbols may differ either way.
fn rendered(sent: &str, first: &str, rest: &[Line]) -> Option<usize> {
    let words = |text: &str| text.chars().filter(|c| c.is_alphanumeric()).collect::<Vec<_>>();
    let sent = words(sent);
    let mut shown = 0;
    let mut rows = 0;
    for (n, part) in std::iter::once(first).chain(rest.iter().map(|l| l.text.trim())).enumerate() {
        if part.is_empty() || n > 0 && (prompt(part).is_some() || patterns().input_tail(part).is_some()) {
            break;
        }
        let part = words(part);
        if part.is_empty() || !sent[shown..].starts_with(&part) {
            break;
        }
        shown += part.len();
        rows = n + 1;
    }
    (shown > 0 && shown * 2 >= sent.len()).then_some(rows)
}

// A structured result can finish on a later paint. Only compare the heading
// and closing row at their session coordinates, even after scrolling.
fn completed_group(previous: &super::Frame, first: usize, rows: &[Row], at: usize, end: usize) -> bool {
    let Some(index) = (first + at).checked_sub(previous.first) else { return false };
    if previous.rows.get(index).is_none_or(|r| r.runs != rows[at].runs) { return false; }
    if previous.rows.get(index + end - at).is_none_or(|r| r.runs != rows[end].runs) {
        return true;
    }
    let slot = previous.blocks.partition_point(|b| b.start < index);
    previous.blocks.get(slot).is_some_and(|b| b.start == index && b.kind == "stack"
        && b.end == index + end - at + 1)
}

/// Project the current buffer and submission log.
pub(super) fn project(
    rows: &[Row],
    surface: bool,
    cursor: usize,
    ended: bool,
    submitted: &[Submission],
    agent: Option<loom_contract::Agent>,
    previous: Option<(&super::Frame, usize)>,
) -> (Vec<Block>, Activity) {
    let marks = patterns();
    let rules = agent.and_then(|a| marks.folds.get(a.key())).map_or(&[][..], Vec::as_slice);
    let mut blocks: Vec<Block> = Vec::new();
    let mut conversation = false;
    let mut editor = None;
    let lines: Vec<_> = rows.iter().map(Line::read).collect();
    let mut cursor = cursor;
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
    // A repaint can park the cursor on the spinner above an unchanged editor.
    // Require the whole suffix to match so new output below a prompt stays visible.
    if !ended && edges.is_none()
        && !lines.get(cursor).is_some_and(|l| marks.is_composer(l.text.trim_start()))
        && let Some((prior, first)) = previous
        && let Some(prompt) = prior.blocks.iter().rev().find(|b| !matches!(b.kind, "gap" | "status"))
        && prompt.kind == "prompt"
        && let Some(at) = (prior.first + prompt.start).checked_sub(first)
        && (cursor == usize::MAX || at > cursor) && at < rows.len() && input[at] == 0
        && marks.is_composer(lines[at].text.trim_start())
        && prior.rows[prompt.start..] == rows[at..]
    {
        cursor = at;
    }
    let status = footer(&lines, cursor);
    let edge = |i: usize| edges.is_some_and(|(top, bottom)| i == top || i == bottom);
    let blank = |i: usize| lines[i].width == 0;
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
                submission: None,
            });
        }
    };
    let mut i = 0;
    while i < rows.len() {
        if edge(i) {
            i += 1;
            continue;
        }
        if input[i] > i {
            push(&mut blocks, i, input[i], "input", None);
            let block = blocks.last_mut().unwrap();
            block.turn = turns[i];
            block.submission = turns[i].and_then(|id| submitted.iter().rev()
                .find(|s| s.turn == id).map(|s| s.text.clone()));
            conversation = true;
            i = input[i];
            continue;
        }
        if status.contains(&i) || editor.is_some() && !blank(i) {
            push(&mut blocks, i, i + 1, "status", None);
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
        let framed = edges.is_some_and(|(a, b)| a < i && i < b);
        if (framed && patterns().input_tail(logical.trim_start()).is_some()
            || (i..end).contains(&cursor) && patterns().is_composer(logical.trim_start())
                && matches!(kind, "candidate" | "prompt"))
            && !super::startup::choice(&lines, i)
        {
            editor = Some(blocks.len());
            conversation = true;
            push(&mut blocks, i, end, "prompt", None);
            i = end;
            continue;
        }
        // An empty shell prompt left in the scrollback.
        if kind == "prompt" {
            conversation = true;
            push(&mut blocks, i, end, "prompt", None);
            i = end;
            continue;
        }
        if kind == "progress" {
            push(&mut blocks, i, end, "progress", percent);
            i = end;
            continue;
        }
        // A delimited group is foldable only once its closing row is present.
        let rule = rules.iter().find(|rule| rule.heading.is_match(&logical));
        let growing = previous.is_some() && end < rows.len() && lines[end].indent > lines[i].indent
            && lines[end].text.trim_start().starts_with("│ ")
            && logical.trim_start().split_once(' ').is_some_and(|(mark, _)|
                mark.chars().count() == 1 && !mark.starts_with(char::is_alphanumeric));
        if rule.is_some() || growing {
            let mut j = end;
            while j < rows.len() && input[j] == 0 && !edge(j) && !status.contains(&j)
                && lines[j].indent == lines[end].indent
            {
                let text = lines[j].text.trim_start();
                let closed = rule.is_some_and(|r| r.end.is_match(&lines[j].text))
                    || growing && j > end && text.starts_with("└ ")
                        && previous.is_some_and(|(p, first)| completed_group(p, first, rows, i, j));
                if closed {
                    push(&mut blocks, i, j + 1, "stack", None);
                    blocks.last_mut().unwrap().heading_end = end;
                    i = j + 1;
                    break;
                }
                if !(growing && text.starts_with("│ ") && !text["│ ".len()..].contains('│')
                    || rule.is_some_and(|r| r.body.is_match(&lines[j].text))) {
                    break;
                }
                j += 1;
            }
            if i > end {
                continue;
            }
        }
        let shortcut = marks.shortcut.is_match(&logical);
        let detail = end < rows.len() && lines[end].indent > lines[i].indent
            && input[end] == 0 && !edge(end) && !status.contains(&end)
            && end != cursor && !(rows[i].aligned && rows[end].aligned);
        let branch = detail && marks.branch.is_match(&lines[end].text);
        if detail && (shortcut || branch) {
            let mut last = end + 1;
            for j in last..rows.len() {
                if input[j] > j || edge(j) || status.contains(&j) || j == cursor {
                    break;
                }
                if blank(j) {
                    continue;
                }
                if lines[j].indent <= lines[i].indent {
                    break;
                }
                last = j + 1;
            }
            push(&mut blocks, i, last, "stack", None);
            blocks.last_mut().unwrap().heading_end = end;
            i = last;
            continue;
        }
        if shortcut {
            push(&mut blocks, i, end, "note", None);
        } else {
            // Keep paragraph spacing inside the same content range.
            let gap = usize::from(blocks.last().is_some_and(|b| b.kind == "gap"));
            let count = blocks.len() - gap;
            if blocks[..count].last().is_some_and(|b| b.kind == "flow" &&
                b.end == blocks.get(count).map_or(i, |g| g.start)) {
                blocks.truncate(count);
                let plain = blocks.last_mut().unwrap();
                plain.end = end;
                plain.heading_end = end;
            } else {
                push(&mut blocks, i, end, "flow", None);
            }
        }
        i = end;
    }
    if surface && !conversation {
        blocks = vec![Block {
            start: 0,
            end: rows.len(),
            heading_end: rows.len(),
            kind: "surface",
            percent: None,
            turn: None,
            owner: None,
            submission: None,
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
    use super::super::Frame;
    fn project(rows: &[Row], surface: bool, cursor: usize, ended: bool, log: &[Submission]) -> (Vec<Block>, Activity) {
        super::project(rows, surface, cursor, ended, log, None, None)
    }

    #[test]
    fn delimited_details_stop_at_the_corner_and_leave_tables_and_partial_output_visible() {
        use loom_contract::Agent;
        let frame = screen(&["• Ran test", "  │ first", "  │ second", "  └ result", "    next paragraph", "› "]);
        let render = |rows: &[Row], agent| super::project(rows, false, usize::MAX, false, &[], Some(agent), None).0;
        let blocks = render(&frame.rows, Agent::Codex);
        assert_eq!((blocks[0].kind, blocks[0].heading_end, blocks[0].end), ("stack", 1, 4));
        assert_eq!((blocks[1].kind, blocks[1].start), ("flow", 4));
        assert_eq!(render(&frame.rows, Agent::Claude)[0].kind, "flow");
        assert_eq!(render(&frame.rows[..3], Agent::Codex)[0].kind, "flow");
        let table = screen(&["• Ran test", "  │ a │ b │", "  └───┴───┘"]);
        assert_eq!(render(&table.rows, Agent::Codex)[0].kind, "flow");
    }
    #[test]
    fn a_growing_result_folds_only_after_the_closing_row_and_survives_a_repaint() {
        let partial = screen(&["● 調査", "  │ first", ""]);
        let mut done = screen(&["● 調査", "  │ first", "  └ done", "next"]);
        let project = |current: &Frame, before: &Frame| super::project(
            &current.rows, false, usize::MAX, false, &[], None, Some((before, 0))
        ).0;
        assert_eq!(project(&partial, &partial)[0].kind, "flow");
        assert_eq!(project(&done, &done)[0].kind, "flow");
        done.blocks = project(&done, &partial);
        assert_eq!(done.blocks[0].kind, "stack");
        assert_eq!(done.blocks[0].end, 3);
        assert_eq!(project(&done, &done), done.blocks);
    }
    #[test]
    fn a_cursor_on_progress_keeps_only_an_unchanged_editor_suffix_hidden() {
        let mut frame = screen(&["• reply", "⠋ Working", "› Ask something", "  80% left"]);
        (frame.blocks, _) = project(&frame.rows, false, 2, false, &[]);
        let repaint = |last| {
            let next = screen(&["• reply", "⠹ Working", "› Ask something", last]);
            super::project(&next.rows, false, 1, false, &[], None, Some((&frame, 0))).0
        };
        assert_eq!(repaint("  80% left"), frame.blocks);
        assert_eq!(repaint("new output").last().unwrap().kind, "flow");
    }

    /// A frame whose log numbers `sent` as turns 0, 1, ...
    pub(in crate::display) fn with_turns(text: &[&str], sent: &[&str]) -> Frame {
        let mut frame = with_log(text, &[]);
        let mut log = log(sent);
        for (i, s) in log.iter_mut().enumerate() {
            s.turn = i as u64;
        }
        let cursor = frame.rows.len() - 1;
        (frame.blocks, frame.activity) = project(&frame.rows, false, cursor, false, &log);
        frame
    }
    fn screen(text: &[&str]) -> Frame {
        with_log(text, &[])
    }
    pub(in crate::display) fn log(text: &[&str]) -> Vec<Submission> {
        text.iter().filter_map(|s| Submission::new(s, ChatOrigin::Chat)).collect()
    }
    fn with_log(text: &[&str], sent: &[&str]) -> Frame {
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
        let (blocks, activity) = project(&rows, false, cursor, false, &log(sent));
        Frame {
            history: 0,
            first: 0,
            mouse_start: None,
            reports: Default::default(),
            agent: None,
            agent_wait: None,
            unsent: None,
            agent_known: Default::default(),
            startup_menu: None,
            binary_choice: false,
            shell_prompt: false,
            rows,
            blocks,
            activity,
            cursor: Some((cursor, 0)),
            ended: false,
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
        let (blocks, _) = project(&rows, false, 4, false, &[]);
        assert_eq!(blocks[0].kind, "flow");
    }

    #[test]
    fn aligned_heading_at_end_of_frame_stays_in_reply() {
        let frame = screen(&["key    value"]);
        assert!(frame.rows[0].aligned);
        assert_eq!(frame.blocks[0].kind, "flow");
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
        let (blocks, _) = project(&rows, false, 8, false, &[]);
        assert_eq!(
            (blocks[0].kind, blocks[0].start, blocks[0].end),
            ("flow", 0, 7)
        );
        // A call above its output still folds.
        let rows = vec![
            row("• Ran cargo test", false),
            row("  └ running 3 tests", true),
            row("    test a ... ok", true),
            row("", false),
            row("› ", false),
        ];
        let (blocks, _) = project(&rows, false, 4, false, &[]);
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
            let frame = with_log(&menu, &sent);
            assert_eq!((frame.blocks[0].kind, frame.blocks[0].end), ("flow", 5));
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
            let lines: Vec<_> = with_log(&rows, &[]).rows.iter().map(Line::read).collect();
            echoes(&lines, &log).1.into_iter().flatten().collect::<Vec<_>>()
        };
        assert_eq!(turns(&["hello", "next"]), [0, 0, 1]);
        assert_eq!(turns(&["hello", "hello", "next"]), [0, 1, 2]);
        // A redraw of the last two turns after a resize repeats them in order.
        let rows = ["› a", "• 1", "› b", "• 2", "› a", "• 1", "› b", "• 2", "› "];
        let lines: Vec<_> = with_log(&rows, &[]).rows.iter().map(Line::read).collect();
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
        let a = screen(&["✢ Thinking… (9s · ↓ 936 tokens)", "banner", "❯ "]);
        let mut b = screen(
            &["· Thinking… (10s · ↓ 1.1k tokens)", "banner", "❯ "],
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
        let blank = screen(&["", "", ""]);
        gate.observe(Some(&a), &blank, now);
        gate.observe(Some(&blank), &b, now);
        gate.present(&mut b);
        assert!(b.blocks.iter().all(|b| b.start >= 2));
        let mut redraw = with_log(&["❯ hello", "answer", "❯ "], &["hello"]);
        gate.observe(Some(&a), &redraw, now);
        gate.present(&mut redraw);
        assert_eq!(redraw.blocks[0].start, 0);
        assert_eq!(redraw.blocks[0].kind, "input");
        let (blocks, _) = project(&a.rows, false, usize::MAX, false, &[]);
        assert!(blocks.iter().any(|b| b.kind == "prompt" && b.start == 2));
    }

    #[test]
    fn startup_reveals_only_interactions_until_chat() {
        use crate::{Input, display::startup::Startup};
        use std::time::Instant;
        let now = Instant::now();
        let mut gate = Startup::default();
        let intro = screen(&["Claude Code", "welcome", "❯ "]);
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
            let menu = screen(&lines);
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
            let mut updated = screen(&repaint);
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
        let changed = screen(&["first", "❯ second"]);
        assert!(gate.observe(Some(&intro), &changed, now));
        assert!(gate.input(&key("Enter"), Some(&changed), None, now));
        gate.observe(Some(&changed), &intro, now);
        assert!(gate.input(&Input::Submit("hi".into()), Some(&intro), None, now));
        let mut answer = with_log(
            &["Claude Code", "welcome", "❯ hi", "● answer", "❯ "],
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
        let mut frame = screen(&lines);
        (frame.blocks, frame.activity) = project(&frame.rows, false, 11, false, &[]);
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
        let menu = screen(&["✨Update available! 0.177.1 -> 0.177.3", "› 1. Update now", "  2. Skip"]);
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
        );
        let (blocks, activity) = project(&frame.rows, false, usize::MAX, false, &[]);
        assert_eq!(
            blocks.iter().map(|b| (b.kind, b.start, b.end)).collect::<Vec<_>>(),
            [("flow", 0, 1), ("gap", 1, 2), ("prompt", 3, 4), ("status", 5, 6)]
        );
        assert_eq!(activity.state, "prompt");
        // An earlier echoed input between rules higher up is not the composer.
        let frame = screen(
            &[rule, "❯ 예전 입력", rule, "● 답변", "", "", "", "", "", "❯ 아래 다른 줄"],
        );
        let (blocks, _) = project(&frame.rows, false, usize::MAX, false, &[]);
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
        );
        let (blocks, _) = project(&frame.rows, false, 4, false, &[]);
        assert!(blocks.iter().any(|b| b.start <= 1 && b.end > 1));
        assert!(
            blocks
                .iter()
                .all(|b| !(b.start <= 3 && b.end > 3) && !(b.start <= 5 && b.end > 5))
        );
        assert!(blocks.iter().any(|b| b.start == 4 && b.kind == "prompt"));
        let single = screen(&["answer", rule, "› "]);
        assert!(single.blocks.iter().any(|b| b.start <= 1 && b.end > 1));
    }

    #[test]
    fn submit_ends_before_immediate_output_even_with_wrap_flags() {
        let mut frame = screen(&["› read 정", "  답", "result", "› "]);
        frame.rows[1].wrap = true;
        let (blocks, _) = project(&frame.rows, false, 3, false, &log(&["read 정답"]));
        assert_eq!((blocks[0].kind, blocks[0].end), ("input", 2));
        assert_eq!(blocks[0].submission.as_deref(), Some("read 정답"));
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
        // A branch below a plain heading marks the tool call, and the
        // default-colored lines after it are still its output.
        let mut frame = screen(
            &["● run", "    └ tool detail", "  first", "  second", "❯ "],
        );
        frame.rows[1].wrap = true;
        frame.rows[1].muted = true;
        let (blocks, _) = project(&frame.rows, false, 4, false, &[]);
        assert_eq!(
            (blocks[0].kind, blocks[0].start, blocks[0].heading_end, blocks[0].end),
            ("stack", 0, 1, 4)
        );
        assert_eq!(blocks[1].kind, "prompt");
        // An expanded disclosure can contain indented lines and blank rows.
        let mut frame = screen(
            &[
                "● 답변입니다.",
                "",
                "● Read 1 file (ctrl+o to expand)",
                "",
                "● 다음 답변",
                "❯ ",
            ],
        );
        frame.rows[2].muted = true;
        let (blocks, _) = project(&frame.rows, false, 5, false, &[]);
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
        );
        frame.rows[0].muted = true;
        let (blocks, _) = project(&frame.rows, false, 8, false, &[]);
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
    fn stationary_text_survives_reentry_without_scroll_evidence() {
        let first = screen(&["old", "middle", "footer", "❯ "]);
        let second = screen(&["middle", "new", "footer", "❯ "]);
        assert_eq!(first.blocks[0].end, 3);
        assert_eq!(second.blocks[0].end, 3);
        let third = screen(&["middle", "new", "footer", "❯ edit"]);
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
            &["next"],
        );
        assert_eq!(
            frame.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            ["flow", "input", "flow", "prompt"]
        );
        // The table stays inside the reply on the monospace grid.
        assert_eq!((frame.blocks[0].start, frame.blocks[0].end), (0, 3));
        assert!(frame.rows[2].aligned && !frame.rows[0].aligned);
        // Muting a row cannot turn arbitrary text into a disclosure.
        frame.rows[5].muted = true;
        let (blocks, _) = project(&frame.rows, false, 6, false, &log(&["next"]));
        assert_eq!(
            blocks.iter().map(|b| (b.kind, b.heading_end)).collect::<Vec<_>>(),
            [("flow", 3), ("input", 4), ("flow", 6), ("prompt", 7)]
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
                "gap", "input", "flow", "input", "flow", "input", "progress"
            ]
        );
        assert_eq!(frame.activity.state, "progress");
        assert!(continues("› long text", "continued text"));
        assert!(!continues("› padded      ", "• reply"));
        assert!(!continues("answer", "› next"));
    }

    #[test]
    fn angle_mark_echo_and_bordered_editor_are_distinct_from_quotes_and_choices() {
        let rule = "─".repeat(60);
        let frame = with_turns(&["> 과일을", "  알려줘", "  사과 바나나", "> 인용문",
            &rule, "> ", &rule, "? for shortcuts"], &["과일을 알려줘"]);
        assert_eq!(frame.blocks[0].submission.as_deref(), Some("과일을 알려줘"));
        assert_eq!((frame.blocks[1].kind, frame.blocks[1].start, frame.blocks[1].end), ("flow", 2, 4));
        assert_eq!(frame.blocks[2].kind, "prompt");
        assert_eq!(frame.blocks[3].kind, "status");
        assert_eq!(frame.activity.state, "prompt");
        let menu = screen(&[&rule, "> 1. Yes", "  2. No", &rule]);
        assert!(menu.blocks.iter().all(|b| b.kind != "prompt"));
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
            let mut frame = with_log(&text, &[]);
            frame.rows[4].wrap = overflow_flag;
            frame.rows[14].muted = true;
            let (blocks, activity) = project(&frame.rows, false, 16, false, &sent);
            let ranges: Vec<_> = blocks.iter().map(|b| (b.kind, b.start, b.end)).collect();
            assert_eq!(
                ranges,
                [
                    ("input", 0, 1),
                    ("gap", 1, 2),
                    ("flow", 2, 15),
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
        );
        for i in [4, 7, 9] {
            frame.rows[i].muted = true;
        }
        let (blocks, _) = project(&frame.rows, false, 10, false, &[]);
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
                ("flow", 9, 10, 10),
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
            &log(&["긴 입력 이어지는 입력"]),
        );
        assert_eq!(blocks[0].kind, "input");
        assert_eq!(blocks[0].end, 2);
        assert_eq!(blocks[1].kind, "flow");
    }
}
