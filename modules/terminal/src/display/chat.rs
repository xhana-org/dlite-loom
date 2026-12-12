use super::{
    Frame, Row,
    layout::{Line, pinned},
};
use serde::Serialize;

#[derive(Serialize, Clone, PartialEq, Debug)]
pub(super) struct Block {
    pub start: usize,
    pub end: usize,
    pub kind: &'static str,
    pub percent: Option<u8>,
    pub heading_end: usize,
}

#[derive(Serialize, Clone, PartialEq, Debug)]
pub(super) struct Activity {
    pub line: Option<usize>,
    pub state: &'static str,
    pub percent: Option<u8>,
}

fn prompt(text: &str) -> Option<&str> {
    let path = text.strip_prefix("PS ").unwrap_or(text);
    if (text.starts_with("PS ") || path.as_bytes().get(1..3) == Some(b":\\"))
        && let Some((_, tail)) = path.split_once('>')
    {
        return Some(tail.trim_start_matches('>').trim());
    }
    for mark in ["›", "❯", "➜", "$", "%", "λ"] {
        if let Some(tail) = text.strip_prefix(mark)
            && (tail.is_empty() || tail.starts_with(' '))
        {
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
    if text.split_once(" • ").is_some_and(|(duration, clock)| {
        duration.ends_with('s')
            && duration.contains(|c: char| c.is_ascii_digit())
            && clock.contains(':')
    }) {
        return ("timing", None);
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
    if text.starts_with(['•', '●', '▸', '⏺', '◆', '✓', '✔', '✗', '✘']) || text.starts_with("- ")
    {
        return ("stack", None);
    }
    if line.starts_with(' ')
        || text.contains("  ")
        || text.contains(['│', '┌', '─', '|', '└', '├', '╭', '╰'])
    {
        return ("fixed", None);
    }
    ("flow", None)
}

// A full-width TUI repaint can set WRAPLINE even across separate messages.
fn continues(current: &str, next: &str) -> bool {
    if current.trim().is_empty() || current.ends_with("  ") || next.trim_start().starts_with('■')
    {
        return false;
    }
    !matches!(
        classify(next).0,
        "candidate" | "prompt" | "stack" | "progress" | "timing" | "gap"
    )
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
        if !matches!(classify(&line.text).0, "fixed" | "flow")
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

// Only a completed PTY write may supply an input identity. Keep no second
// copy of submitted text, which may never be echoed by the shell.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct Submission {
    count: usize,
    digest: u64,
}

impl Submission {
    pub(crate) fn new(text: &str) -> Option<Self> {
        let mut hash = std::hash::DefaultHasher::new();
        let count = append(&mut hash, text);
        (count > 0).then(|| Self {
            count,
            digest: std::hash::Hasher::finish(&hash),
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

// Each write can cover at most one range, in submission order. Visual line
// breaks and the padding introduced by a TUI need not match the submitted text.
fn echoes(lines: &[Line], mut log: &[Submission]) -> Vec<usize> {
    use std::hash::Hasher;
    let mut ends = vec![0; lines.len()];
    let mut limit = lines.len();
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
        let mut matched = None;
        for (offset, part) in std::iter::once(first)
            .chain(lines[start + 1..limit].iter().map(|l| l.text.trim()))
            .enumerate()
        {
            count += append(&mut hash, part);
            if count > max {
                break;
            }
            let key = Submission {
                count,
                digest: hash.finish(),
            };
            if !part.is_empty()
                && let Some(index) = log.iter().rposition(|s| *s == key)
            {
                if matched.is_none_or(|(best, _)| index > best) {
                    matched = Some((index, start + offset + 1));
                }
            }
        }
        if let Some((index, end)) = matched {
            ends[start..end].fill(end);
            log = &log[..index];
        }
        limit = start;
    }
    ends
}

pub(super) fn project(
    rows: &[Row],
    surface: bool,
    cursor: usize,
    ended: bool,
    previous: Option<&Frame>,
    submitted: &[Submission],
) -> (Vec<Block>, Activity) {
    let mut blocks: Vec<Block> = Vec::new();
    let mut start = 0;
    let mut logical = String::new();
    let mut conversation = false;
    let mut editor = None;
    let lines: Vec<_> = rows.iter().map(Line::read).collect();
    // A hidden cursor during a repaint is not evidence that the editor disappeared.
    let cursor = if cursor == usize::MAX && !ended {
        previous
            .and_then(|f| f.blocks.iter().rfind(|b| b.kind == "prompt"))
            .filter(|b| {
                lines
                    .get(b.start)
                    .is_some_and(|l| l.text.trim_start().starts_with(['›', '❯']))
            })
            .map_or(cursor, |b| b.start)
    } else {
        cursor
    };
    let status = footer(rows, &lines, cursor, previous);
    let input = echoes(&lines, submitted);
    let edges = super::startup::borders(&lines, cursor, &input);
    let mut reply_column = None;
    for (i, row) in rows.iter().enumerate() {
        if edges.is_some_and(|(top, bottom)| i == top || i == bottom) {
            start = i + 1;
            logical.clear();
            reply_column = None;
            continue;
        }
        let text = &lines[i].text;
        logical.push_str(text);
        let end = i + 1;
        if end < input[i] {
            continue;
        }
        if row.wrap
            && !edges.is_some_and(|(top, bottom)| end == top || end == bottom)
            && input[i] == 0
            && input.get(end).copied().unwrap_or(0) == 0
            && !status.contains(&i)
            && !status.contains(&end)
            && lines.get(end).is_some_and(|next| {
                !next.rule
                    && !(next.indent > 0 && next.indent < lines[i].indent)
                    && continues(text, &next.text)
            })
        {
            continue;
        }
        let (mut kind, percent) = if input[start] != 0 {
            ("input", None)
        } else if status.contains(&start) {
            ("status", None)
        } else {
            classify(&logical)
        };
        // A TUI can leave the composer and its hints below a changing status line.
        if ((start..end).contains(&cursor) || edges.is_some_and(|(a, b)| a < start && start < b))
            && !super::startup::choice(&lines, start)
            && logical.trim_start().starts_with(['›', '❯'])
            && matches!(kind, "candidate" | "prompt")
        {
            editor = Some(blocks.len());
            kind = "prompt";
        } else if kind == "candidate" {
            kind = "fixed";
        }
        conversation |= matches!(kind, "input" | "prompt");
        // Returning from nested output to the heading's text column starts a
        // sibling region, including the first line even in a single repaint.
        if kind == "fixed"
            && let Some(last) = blocks.iter().rev().find(|b| b.kind != "gap")
            && last.kind == "stack"
            && last.end > last.heading_end
            && let Some(col) = lines[last.start].body_column()
            && lines[start].paragraph(col)
            && (lines[last.end - 1].indent > col || last.end < start)
        {
            kind = "flow";
            reply_column = Some(col);
        }
        if kind == "fixed" && reply_column.is_some_and(|col| lines[start].paragraph(col)) {
            if blocks.last().is_some_and(|b| b.kind == "gap") {
                blocks.pop();
            }
            let reply = blocks.last_mut().unwrap();
            reply.kind = "flow";
            reply.end = end;
            reply.heading_end = end;
            start = end;
            logical.clear();
            continue;
        }
        if kind == "stack" {
            let after_gap = lines.get(end).is_some_and(|l| l.width == 0);
            let wrapped = (row.wrap && !text.ends_with("  ")) || end > start + 1;
            reply_column = lines[start].body_column().filter(|_| after_gap || wrapped);
        } else if kind != "gap" && !(kind == "flow" && lines[start].indent > 0) {
            reply_column = None;
        }
        if let Some(last) = blocks.last_mut().filter(|last| {
            last.end == start
                && last.kind == kind
                && matches!(kind, "flow" | "gap" | "fixed" | "status")
                || last.kind == "stack"
                    && kind == "fixed"
                    && logical.starts_with(' ')
                    && !lines[start].rule
        }) {
            last.end = end;
        } else {
            blocks.push(Block {
                start,
                end,
                heading_end: end,
                kind,
                percent,
            });
        }
        start = end;
        logical.clear();
    }
    for block in &mut blocks {
        if block.kind == "stack" && block.heading_end == block.end {
            block.kind = "flow";
        }
    }
    if surface && !conversation {
        blocks = vec![Block {
            start: 0,
            end: rows.len(),
            heading_end: rows.len(),
            kind: "surface",
            percent: None,
        }];
    }
    if blocks.last().is_some_and(|b| b.kind == "gap") {
        blocks.pop();
    }
    let last = if let Some(index) = editor {
        blocks[..index]
            .iter()
            .rev()
            .find(|b| !matches!(b.kind, "gap" | "fixed" | "status"))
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
            "prompt" if (b.start..b.end).contains(&cursor) => "prompt",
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
mod tests {
    use super::*;
    fn screen(text: &[&str], previous: Option<&Frame>) -> Frame {
        with_log(text, previous, &[])
    }
    fn log(text: &[&str]) -> Vec<Submission> {
        text.iter().filter_map(|s| Submission::new(s)).collect()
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
            })
            .collect();
        let cursor = rows.len() - 1;
        let (blocks, activity) = project(&rows, false, cursor, false, previous, &log(sent));
        Frame {
            text_output: false,
            history: 0,
            mouse_start: None,
            reports: Default::default(),
            rows,
            blocks,
            activity,
            cursor: Some((cursor, 0)),
            ended: false,
        }
    }

    #[test]
    fn selection_is_output_and_each_successful_write_accounts_for_one_echo() {
        let menu = [
            "› 1. Update",
            "  2. Skip",
            "  3. Later",
            "",
            "Enter to select",
        ];
        for sent in [vec![], vec!["1"], vec!["tool"]] {
            let frame = with_log(&menu, None, &sent);
            assert_eq!((frame.blocks[0].kind, frame.blocks[0].end), ("fixed", 3));
            assert!(frame.blocks.iter().all(|b| b.kind != "input"));
        }
        let rows = ["› hello", "• reply", "› hello", "• reply", "› next", "› "];
        for sent in [vec!["hello", "next"], vec!["hello", "hello", "next"]] {
            let frame = with_log(&rows, None, &sent);
            assert_eq!(
                frame.blocks.iter().filter(|b| b.kind == "input").count(),
                sent.len()
            );
        }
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
            now,
        );
        assert!(!gate.observe(Some(&a), &b, now));
        assert!(gate.input(&Input::Submit("hello".into()), Some(&a), now));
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
        let (blocks, _) = project(&a.rows, false, usize::MAX, false, Some(&a), &[]);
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
        assert!(!gate.input(&Input::Submit("codex".into()), Some(&intro), now));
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
            assert!(gate.input(&Input::Submit("1".into()), Some(&menu), now));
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
        gate.input(&key("ArrowDown"), Some(&intro), now);
        assert!(!gate.observe(Some(&intro), &intro, now));
        let changed = screen(&["first", "❯ second"], None);
        assert!(gate.observe(Some(&intro), &changed, now));
        assert!(gate.input(&key("Enter"), Some(&changed), now));
        gate.observe(Some(&changed), &intro, now);
        assert!(gate.input(&Input::Submit("hi".into()), Some(&intro), now));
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
            .iter()
            .all(|end| *end == 0)
        );
    }

    #[test]
    fn tool_and_report_share_one_repaint_without_losing_the_first_line() {
        let mut frame = screen(
            &["● run", "    tool detail", "  first", "  second", "❯ "],
            None,
        );
        frame.rows[1].wrap = true;
        let (blocks, _) = project(&frame.rows, false, 4, false, None, &[]);
        assert_eq!((blocks[0].kind, blocks[0].end), ("stack", 2));
        assert_eq!(
            (blocks[1].kind, blocks[1].start, blocks[1].end),
            ("flow", 2, 4)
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
        let frame = with_log(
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
            ["flow", "gap", "fixed", "input", "stack", "prompt"]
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
                "gap", "input", "flow", "timing", "input", "flow", "input", "progress"
            ]
        );
        assert_eq!(frame.activity.state, "progress");
        assert!(continues("› long text", "continued text"));
        assert!(!continues("› long text", "• reply"));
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
        assert_eq!(classify("x > y").0, "flow");
        assert_eq!(classify("⠹ Working").0, "progress");
        assert_eq!(classify("Download [██░] 67%"), ("progress", Some(67)));
        assert_eq!(classify("107%").1, None);
        assert_eq!(classify("1.5%").1, None);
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
        assert_eq!(blocks[1].kind, "fixed");
    }
}
