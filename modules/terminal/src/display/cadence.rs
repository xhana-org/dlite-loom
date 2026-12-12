use super::{Frame, Row};
use alacritty_terminal::{Term, grid::Dimensions, term::TermDamage};
use std::collections::HashMap;
use std::time::{Duration, Instant};

const INTERVAL: Duration = Duration::from_millis(300);

#[derive(Default)]
pub(crate) struct ChatCadence {
    last_draw: Option<Instant>,
    interactive_until: Option<Instant>,
    pending: bool,
    immediate: bool,
    text_output: bool,
    visible_links: std::collections::HashSet<String>,
    shown: Vec<Row>,
}

/// Cells the terminal touched between two captures, keyed by absolute row.
/// Alacritty widens the bounds with cursor moves, so they over-approximate writes.
pub(crate) struct Touched {
    rows: HashMap<usize, (usize, usize)>,
    cursor: usize,
    last: usize,
}

/// Drains Alacritty's damage. `None` when a scroll, clear or resize damaged the whole screen.
pub(crate) fn touched(term: &mut Term<crate::Replies>) -> Option<Touched> {
    let history = term.grid().history_size();
    let cursor = history + term.grid().cursor.point.line.0 as usize;
    let last = term.columns() - 1;
    let rows = match term.damage() {
        TermDamage::Full => None,
        TermDamage::Partial(lines) => Some(
            lines
                .map(|d| (history + d.line, (d.left, d.right)))
                .collect(),
        ),
    };
    term.reset_damage();
    rows.map(|rows| Touched { rows, cursor, last })
}

#[derive(PartialEq, Debug)]
enum Change {
    Repaint,
    Rewrite,
    Growing,
}

fn content(row: &Row) -> String {
    row.runs.iter().map(|r| r.text.as_str()).collect()
}

/// Trimmed text and its cell width.
fn written(row: Option<&Row>) -> (String, usize) {
    let Some(row) = row else {
        return (String::new(), 0);
    };
    let text = content(row);
    let trimmed = text.trim_end();
    let spaces = text[trimmed.len()..].chars().count();
    let width = row.runs.iter().map(|r| r.width).sum::<usize>();
    (trimmed.to_owned(), width.saturating_sub(spaces))
}

// The program rewrote text that was already on the row when the touched cells start inside it
// and either an erase reached the last column or the cursor is still parked on the row
// (carriage-return redraws). Appends start at or after the old text's end.
fn redrawn(touched: Option<&Touched>, row: usize, width: usize) -> bool {
    let Some(t) = touched else { return false };
    let Some(&(left, right)) = t.rows.get(&row) else {
        return false;
    };
    left < width && (right >= t.last || t.cursor == row)
}

// Compare the same grid coordinates even when the chat projection splits a block.
// Style, link and run boundaries carry no information about text growth.
// A row blanked since the last draw is compared with what the user still sees, so a
// clear and its redraw arriving in separate captures stay a rewrite.
fn change(
    old: &Frame,
    shown: &[Row],
    next: &Frame,
    start: usize,
    touched: Option<&Touched>,
) -> Change {
    let mut result = Change::Repaint;
    for block in next
        .blocks
        .iter()
        .filter(|b| b.end > start && matches!(b.kind, "flow" | "fixed" | "stack" | "surface"))
    {
        for i in block.start.max(start)..block.end {
            let row = &next.rows[i];
            let prior = old.rows.get(i);
            if prior == Some(row) {
                continue;
            }
            let (current, _) = written(Some(row));
            let (mut previous, mut width) = written(prior);
            if previous.is_empty() {
                (previous, width) = written(shown.get(i));
            }
            if current == previous {
                continue;
            }
            if current.starts_with(&previous) && !redrawn(touched, i, width) {
                return Change::Growing;
            }
            result = Change::Rewrite;
        }
    }
    result
}

impl ChatCadence {
    pub fn interact(&mut self, now: Instant) {
        self.interactive_until = Some(now + Duration::from_millis(400));
    }

    pub fn changed(
        &mut self,
        old: Option<&Frame>,
        next: &Frame,
        start: usize,
        view_changed: bool,
        touched: Option<&Touched>,
    ) {
        if !view_changed && old == Some(next) {
            return;
        }
        self.pending = true;
        self.immediate |=
            view_changed || next.ended || old.is_none_or(|f| f.reports != next.reports);
        let Some(old) = old else { return };
        if change(old, &self.shown, next, start, touched) == Change::Growing {
            self.text_output = true;
            self.immediate = true;
        }
    }

    pub fn shows_link(&self, target: &str) -> bool {
        self.visible_links.contains(target)
    }

    pub fn take(&mut self, latest: &Frame, chat: bool, now: Instant) -> Option<Frame> {
        if !self.pending {
            return None;
        }
        if chat
            && !self.immediate
            && !self.interactive_until.is_some_and(|until| now < until)
            && self
                .last_draw
                .is_some_and(|last| now.duration_since(last) < INTERVAL)
        {
            return None;
        }
        self.last_draw = Some(now);
        self.pending = false;
        self.immediate = false;
        self.visible_links.clear();
        self.visible_links.extend(
            latest
                .rows
                .iter()
                .flat_map(|r| &r.runs)
                .filter_map(|r| r.link.clone()),
        );
        self.shown.clone_from(&latest.rows);
        let mut out = latest.clone();
        out.text_output = std::mem::take(&mut self.text_output);
        Some(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Replies, Size};
    use alacritty_terminal::{Term, term::Config, vte::ansi::Processor};
    use std::sync::{Arc, Mutex, mpsc::sync_channel};

    #[test]
    fn clocks_tokens_and_style_repaints_are_not_chunks() {
        let size = Size(80, 5);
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
        let mut cadence = ChatCadence::default();
        let now = Instant::now();
        let mut draw = |s: &str| {
            parser.advance(&mut term, format!("\r\x1b[2K{s}\x1b[0m").as_bytes());
            Frame::capture(&term, false)
        };
        let mut previous = draw("answer 42");
        cadence.changed(None, &previous, 0, false, None);
        cadence.take(&previous, true, now).unwrap();
        for (i, line) in [
            "ans\x1b[33mwer 42",
            "answer 42   ",
            "⛵ 99 / 100",
            "☃ 100 / 100",
            "任意 12:34",
            "任意 12:35",
            "✻ Thinking… (9s · ↓ 936 tokens)",
            "· Thinking… (10s · ↓ 1.1k tokens)",
            "✢ Thinking… (1m 1s · ↓ 2k tokens)",
        ]
        .iter()
        .enumerate()
        {
            let frame = draw(line);
            let at = now + Duration::from_millis(30 * (i as u64 + 1));
            cadence.changed(Some(&previous), &frame, 0, false, None);
            assert!(!cadence.text_output, "{line}");
            assert!(cadence.take(&frame, true, at).is_none());
            previous = frame;
        }
        let out = cadence.take(&previous, true, now + INTERVAL).unwrap();
        assert!(!out.text_output);
        assert_eq!(out.activity.state, "progress");
        let a = draw("context: 9,999 tokens · 9s");
        let b = draw("context: 10,000 tokens · 10s");
        let one = draw("상태 7");
        let two = draw("상태 78");
        assert_eq!(change(&one, &[], &two, 1, None), Change::Repaint);
        assert_eq!(change(&a, &[], &b, 0, None), Change::Rewrite);
        assert_eq!(
            change(&draw("answer 42"), &[], &draw("answer 43"), 0, None),
            Change::Rewrite
        );
        assert_eq!(
            change(&draw("answer 4"), &[], &draw("answer 42"), 0, None),
            Change::Growing
        );
    }

    #[test]
    fn paced_repaints_flush_latest_but_chunks_keys_and_terminal_are_immediate() {
        let size = Size(48, 6);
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
        let mut cadence = ChatCadence::default();
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut previous = None;
        let mut repaint = |cadence: &mut ChatCadence, s: &str| {
            parser.advance(&mut term, format!("\r\x1b[2K{s}").as_bytes());
            let next = Frame::capture(&term, false);
            cadence.changed(previous.as_ref(), &next, 0, false, None);
            previous = Some(next.clone());
            next
        };
        let first = repaint(&mut cadence, "⠋ waiting");
        assert!(cadence.take(&first, true, at(0)).is_some());
        for ms in [50, 150, 250, 299] {
            let next = repaint(&mut cadence, &format!("⠹ {ms}"));
            assert!(cadence.take(&next, true, at(ms)).is_none());
        }
        let next = repaint(&mut cadence, "⠹ 299");
        assert!(cadence.take(&next, true, at(300)).as_ref() == Some(&next));
        assert!(cadence.take(&next, true, at(301)).is_none());
        let first = repaint(&mut cadence, "답");
        assert!(cadence.take(&first, true, at(310)).is_none());
        for (ms, s) in [
            (340, "답변"),
            (380, "답변입니다"),
            (400, "답변입니다\r\n다음 줄"),
        ] {
            let next = repaint(&mut cadence, s);
            assert!(cadence.take(&next, true, at(ms)).is_some());
        }
        cadence.interact(at(410));
        let next = repaint(&mut cadence, "⠹ 1");
        assert!(cadence.take(&next, true, at(420)).is_some());
        let next = repaint(&mut cadence, "⠹ 2");
        assert!(cadence.take(&next, false, at(1050)).is_some());
    }

    // Feeds bytes into a real terminal and classifies each capture with the damage it left.
    struct Screen {
        term: Term<Replies>,
        parser: Processor,
        previous: Frame,
    }
    impl Screen {
        fn new(cols: u16, lines: u16) -> Self {
            let size = Size(cols, lines);
            let (tx, _) = sync_channel(64);
            let term = Term::new(
                Config::default(),
                &size,
                Replies {
                    tx,
                    size: Arc::new(Mutex::new(size)),
                },
            );
            let previous = Frame::capture(&term, false);
            let mut screen = Self {
                term,
                parser: Processor::new(),
                previous,
            };
            touched(&mut screen.term);
            screen
        }
        fn feed(&mut self, bytes: &str) -> (Frame, Option<Touched>) {
            self.parser.advance(&mut self.term, bytes.as_bytes());
            let touched = touched(&mut self.term);
            let next = Frame::capture(&self.term, false);
            (std::mem::replace(&mut self.previous, next), touched)
        }
        fn classify(&mut self, bytes: &str) -> Change {
            let (old, touched) = self.feed(bytes);
            change(&old, &[], &self.previous, 0, touched.as_ref())
        }
    }

    #[test]
    fn redraws_that_keep_their_prefix_are_rewrites() {
        let mut screen = Screen::new(40, 6);
        screen.classify("상태 7");
        assert_eq!(screen.classify("\r\x1b[2K상태 78"), Change::Rewrite);
        assert_eq!(screen.classify("\r상태 789"), Change::Rewrite);
        assert_eq!(screen.classify("\r\x1b[K상태 7890\x1b[K"), Change::Rewrite);
        // Cursor-addressed redraw of a counter's digits.
        screen.classify("\r\nrun 1");
        assert_eq!(screen.classify("\x1b[2;5H10"), Change::Rewrite);
        // Line-erase redraw of a block above the cursor, ink style.
        let mut screen = Screen::new(40, 6);
        screen.classify("answer\r\n✻ 1s\r\n");
        assert_eq!(
            screen.classify("\x1b[1A\x1b[2K\x1b[1A\x1b[2Kanswer\r\n✻ 10s\r\n"),
            Change::Rewrite
        );
    }

    #[test]
    fn appends_and_new_rows_stay_streaming() {
        let mut screen = Screen::new(40, 6);
        assert_eq!(screen.classify("답"), Change::Growing);
        assert_eq!(screen.classify("변"), Change::Growing);
        assert_eq!(screen.classify("입니다\r\n"), Change::Growing);
        assert_eq!(screen.classify("다음 줄"), Change::Growing);
        // Erasing the blank tail after the text is still an append.
        assert_eq!(screen.classify(" 계속\x1b[K"), Change::Growing);
        // Cursor-addressed write after the existing text.
        assert_eq!(screen.classify("\x1b[1;20H끝"), Change::Growing);
        // A scroll damages the whole screen and falls back to comparing text.
        let mut screen = Screen::new(20, 2);
        screen.classify("one\r\ntwo");
        assert_eq!(screen.classify("\r\nthree"), Change::Growing);
    }

    #[test]
    fn a_clear_and_its_redraw_in_separate_captures_never_stream() {
        let mut screen = Screen::new(48, 4);
        let mut cadence = ChatCadence::default();
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut step = |cadence: &mut ChatCadence, bytes: &str| {
            let (old, touched) = screen.feed(bytes);
            cadence.changed(Some(&old), &screen.previous, 0, false, touched.as_ref());
            screen.previous.clone()
        };
        let first = step(&mut cadence, "✻ Thinking (9s)");
        assert!(cadence.take(&first, true, at(0)).is_some());
        let cleared = step(&mut cadence, "\r\x1b[2K");
        assert!(cadence.take(&cleared, true, at(20)).is_none());
        let redrawn = step(&mut cadence, "✻ Thinking (10s)");
        assert!(!cadence.text_output);
        assert!(cadence.take(&redrawn, true, at(40)).is_none());
        let out = cadence.take(&redrawn, true, at(300)).unwrap();
        assert!(!out.text_output);
        // A prefix-keeping counter redrawn in the same split stays paced too.
        let first = step(&mut cadence, "\r\x1b[2K상태 7");
        assert!(cadence.take(&first, true, at(1000)).is_some());
        step(&mut cadence, "\r\x1b[2K");
        step(&mut cadence, "상태 78");
        assert!(!cadence.text_output);
        // Real text after the clear streams immediately.
        step(&mut cadence, "\r\n답");
        let next = step(&mut cadence, "변");
        assert!(cadence.take(&next, true, at(1100)).unwrap().text_output);
    }
}
