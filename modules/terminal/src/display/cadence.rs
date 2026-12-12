use super::{Frame, Row};
use alacritty_terminal::{Term, grid::Dimensions, term::TermDamage};
use std::collections::HashMap;
use std::time::{Duration, Instant};

const INTERVAL: Duration = Duration::from_millis(300);
/// How long chat holds back an agent's first output after a submit, while the tick memory
/// learns which rows are counters and spinners. The app's pending dots cover the wait.
pub const SUBMIT_SETTLE: Duration = Duration::from_millis(500);

#[derive(Default)]
pub(crate) struct ChatCadence {
    last_draw: Option<Instant>,
    interactive_until: Option<Instant>,
    pending: bool,
    immediate: bool,
    text_output: bool,
    visible_links: std::collections::HashSet<String>,
    shown: Vec<Row>,
    shown_history: usize,
    volatile: Volatile,
    settle: Option<Duration>,
    settle_until: Option<Instant>,
    /// The last frame handed out, before the startup gate. Shown again while a submit settles.
    drawn: Option<Frame>,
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

const SHIFT_LIMIT: usize = 128;
const SHIFT_WINDOW: usize = 32;

/// Rows the grid moved up between two frames. Once the scrollback is full, every scroll drops
/// the oldest row and the same index holds the next line. Scrolled-off history rows never
/// change, so matching them locates the offset.
fn shift(old: &[Row], old_history: usize, next: &[Row], history: usize) -> usize {
    if old.len() != next.len() || old_history != history {
        return 0;
    }
    (0..=SHIFT_LIMIT.min(history))
        .find(|&k| {
            let window = SHIFT_WINDOW.min(history - k);
            window > 0 && (0..window).all(|j| old[j + k] == next[j])
        })
        .unwrap_or(0)
}

const VOLATILE_FOR: Duration = Duration::from_secs(2);
/// Widest growth a ticking row may take in one capture and still count as a tick, generous
/// enough for counters that jump several digits or gain a unit.
const TICK_GROWTH: usize = 8;

/// Rows whose last change kept the text width but replaced characters: clocks, counters and
/// spinners. Small growth on such a row is the next tick (`7` → `78`), even when the program
/// wrote only the new cell; generated text grows by more.
#[derive(Default)]
struct Volatile(HashMap<usize, Instant>);

impl Volatile {
    fn moved(&mut self, shift: usize) {
        if shift > 0 {
            self.0 = self
                .0
                .drain()
                .filter_map(|(row, at)| row.checked_sub(shift).map(|row| (row, at)))
                .collect();
        }
    }
    fn recent(&self, row: usize, now: Instant) -> bool {
        self.0.get(&row).is_some_and(|at| now.duration_since(*at) < VOLATILE_FOR)
    }
}

// Compare the same lines even when the chat projection splits a block or the full
// scrollback shifts indices. Style, link and run boundaries carry no information about growth.
// A row blanked since the last draw is compared with what the user still sees, so a
// clear and its redraw arriving in separate captures stay a rewrite.
fn change(
    old: &Frame,
    (shown, shown_history): (&[Row], usize),
    next: &Frame,
    start: usize,
    touched: Option<&Touched>,
    volatile: &mut Volatile,
    now: Instant,
) -> Change {
    let moved = shift(&old.rows, old.history, &next.rows, next.history);
    let moved_since_shown = shift(shown, shown_history, &next.rows, next.history);
    volatile.moved(moved);
    let mut result = Change::Repaint;
    for block in next
        .blocks
        .iter()
        .filter(|b| b.end > start && matches!(b.kind, "flow" | "fixed" | "stack" | "surface"))
    {
        for i in block.start.max(start)..block.end {
            let row = &next.rows[i];
            let prior = old.rows.get(i + moved);
            if prior == Some(row) {
                continue;
            }
            let (current, current_width) = written(Some(row));
            let (mut previous, mut width) = written(prior);
            if previous.is_empty() {
                (previous, width) = written(shown.get(i + moved_since_shown));
            }
            if current == previous {
                continue;
            }
            let tick = volatile.recent(i, now) && current_width <= width + TICK_GROWTH;
            let growing =
                current.starts_with(&previous) && !tick && !redrawn(touched, i, width);
            if current_width == width && width > 0 {
                volatile.0.insert(i, now);
            } else {
                volatile.0.remove(&i);
            }
            if growing {
                result = Change::Growing;
            } else if result == Change::Repaint {
                result = Change::Rewrite;
            }
        }
    }
    volatile.0.retain(|_, at| now.duration_since(*at) < VOLATILE_FOR);
    result
}

impl ChatCadence {
    pub fn interact(&mut self, now: Instant) {
        self.interactive_until = Some(now + Duration::from_millis(400));
    }

    pub fn set_settle(&mut self, settle: Duration) {
        self.settle = Some(settle);
    }

    /// A chat submit: hold new output for the settle window and draw the pending state now.
    pub fn submitted(&mut self, now: Instant) {
        let settle = self.settle.unwrap_or(SUBMIT_SETTLE);
        if settle.is_zero() {
            return;
        }
        self.settle_until = Some(now + settle);
        self.pending = true;
        self.immediate = true;
    }

    /// Nothing held back: a read without new output would hand out no frame.
    pub fn idle(&self) -> bool {
        !self.pending && self.settle_until.is_none()
    }

    fn settling(&self, now: Instant) -> bool {
        self.settle_until.is_some_and(|until| now < until)
    }

    pub fn changed(
        &mut self,
        old: Option<&Frame>,
        next: &Frame,
        start: usize,
        view_changed: bool,
        touched: Option<&Touched>,
        now: Instant,
    ) {
        if !view_changed && old == Some(next) {
            return;
        }
        self.pending = true;
        self.immediate |=
            view_changed || next.ended || old.is_none_or(|f| f.reports != next.reports);
        let Some(old) = old else { return };
        let shown = (self.shown.as_slice(), self.shown_history);
        // The comparison still runs while settling so ticking rows are learned.
        if change(old, shown, next, start, touched, &mut self.volatile, now) == Change::Growing
            && !self.settling(now)
        {
            self.text_output = true;
            self.immediate = true;
        }
    }

    pub fn shows_link(&self, target: &str) -> bool {
        self.visible_links.contains(target)
    }

    pub fn take(&mut self, latest: &Frame, chat: bool, now: Instant) -> Option<Frame> {
        if self.settle_until.is_some_and(|until| now >= until) {
            // Release everything held back at once.
            self.settle_until = None;
            self.pending = true;
            self.immediate = true;
        }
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
        if chat && self.settling(now) {
            let mut out = latest.held(self.drawn.as_ref());
            if out.rows == latest.rows {
                self.shown.clone_from(&latest.rows);
                self.shown_history = latest.history;
            }
            self.text_output = false;
            out.text_output = false;
            return Some(out);
        }
        self.shown.clone_from(&latest.rows);
        self.shown_history = latest.history;
        let mut out = latest.clone();
        out.text_output = std::mem::take(&mut self.text_output);
        self.drawn = Some(out.clone());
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
        cadence.changed(None, &previous, 0, false, None, now);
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
            cadence.changed(Some(&previous), &frame, 0, false, None, at);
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
        assert_eq!(change(&one, (&[], 0), &two, 1, None, &mut Volatile::default(), now), Change::Repaint);
        assert_eq!(change(&a, (&[], 0), &b, 0, None, &mut Volatile::default(), now), Change::Rewrite);
        assert_eq!(
            change(&draw("answer 42"), (&[], 0), &draw("answer 43"), 0, None, &mut Volatile::default(), now),
            Change::Rewrite
        );
        assert_eq!(
            change(&draw("answer 4"), (&[], 0), &draw("answer 42"), 0, None, &mut Volatile::default(), now),
            Change::Growing
        );
    }

    #[test]
    fn submit_holds_new_output_until_the_settle_window_ends() {
        let size = Size(40, 8);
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
        let log = [super::super::Submission::new("hi").unwrap()];
        let mut cadence = ChatCadence::default();
        let t0 = Instant::now();
        let at = |ms| t0 + Duration::from_millis(ms);
        parser.advance(&mut term, "● earlier answer\r\n\r\n❯ ".as_bytes());
        let before = Frame::capture_after(&term, false, None, &log);
        cadence.changed(None, &before, 0, false, None, t0);
        cadence.take(&before, true, t0).unwrap();
        // The submit draws the pending state at once, with nothing new yet.
        cadence.interact(t0);
        cadence.submitted(t0);
        let pending = cadence.take(&before, true, t0).unwrap();
        assert!(pending.settling && pending.blocks == before.blocks);
        // The agent's first partial output stays hidden; a TUI that has not echoed yet
        // keeps the previous screen.
        parser.advance(&mut term, "\r\x1b[2K✻ 0".as_bytes());
        let early = Frame::capture_after(&term, false, Some(&before), &log);
        cadence.changed(Some(&before), &early, 0, false, None, at(40));
        assert!(!cadence.text_output);
        let shown = cadence.take(&early, true, at(40)).unwrap();
        assert!(shown.settling && shown.blocks == before.blocks);
        // Once the input is echoed it shows, still without the output below it.
        parser.advance(&mut term, "\r\x1b[2K❯ hi\r\n\r\n● 답".as_bytes());
        let echoed = Frame::capture_after(&term, false, Some(&early), &log);
        cadence.changed(Some(&early), &echoed, 0, false, None, at(120));
        assert!(!cadence.text_output);
        let held = cadence.take(&echoed, true, at(120)).unwrap();
        let input = held.blocks.iter().find(|b| b.kind == "input").unwrap().clone();
        assert!(held.settling);
        assert!(held.blocks.iter().all(|b| b.end <= input.end));
        assert!(echoed.blocks.iter().any(|b| b.kind == "flow" && b.start > input.start));
        // The window ends and the latest frame is released without a new change.
        assert!(cadence.take(&echoed, true, at(499)).is_none());
        let out = cadence.take(&echoed, true, at(500)).unwrap();
        assert!(!out.settling && out.blocks == echoed.blocks);
        // Zero turns the hold off.
        cadence.set_settle(Duration::ZERO);
        cadence.submitted(at(600));
        assert!(cadence.take(&echoed, true, at(600)).is_none());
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
            cadence.changed(previous.as_ref(), &next, 0, false, None, start);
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
        volatile: Volatile,
        now: Instant,
    }
    impl Screen {
        fn new(cols: u16, lines: u16) -> Self {
            Self::with_history(cols, lines, Config::default().scrolling_history)
        }
        fn with_history(cols: u16, lines: u16, history: usize) -> Self {
            let size = Size(cols, lines);
            let (tx, _) = sync_channel(64);
            let term = Term::new(
                Config {
                    scrolling_history: history,
                    ..Config::default()
                },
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
                volatile: Volatile::default(),
                now: Instant::now(),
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
            change(
                &old,
                (&[], 0),
                &self.previous,
                0,
                touched.as_ref(),
                &mut self.volatile,
                self.now,
            )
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
            cadence.changed(Some(&old), &screen.previous, 0, false, touched.as_ref(), start);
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

    #[test]
    fn growth_on_a_ticking_row_is_the_next_tick() {
        // Minimal-diff renderers write only the changed cells, so `7` -> `78` touches just
        // the new cell. The earlier same-width tick marks the row.
        let mut screen = Screen::new(40, 4);
        screen.classify("상태 6");
        assert_eq!(screen.classify("\x1b[1;6H7"), Change::Rewrite);
        assert_eq!(screen.classify("\x1b[1;7H8"), Change::Rewrite);
        // The mark fades once the row stops ticking.
        screen.now += VOLATILE_FOR;
        assert_eq!(screen.classify("\x1b[1;8H9"), Change::Growing);
    }

    #[test]
    fn text_replacing_a_spinner_streams_at_once() {
        let mut screen = Screen::new(40, 4);
        screen.classify("⠋ waiting");
        screen.classify("\r⠹ waiting");
        screen.classify("\r⠸ waiting");
        // Replaced in place by text of another width.
        screen.classify("\r\x1b[2K답");
        assert_eq!(screen.classify("변"), Change::Growing);
        // Cleared first, then streamed.
        screen.classify("\r\n⠋ 1");
        screen.classify("\r⠹ 1");
        screen.classify("\r\x1b[2K");
        screen.classify("다");
        assert_eq!(screen.classify("음"), Change::Growing);
    }

    #[test]
    fn full_scrollback_shifts_rows_without_losing_streaming() {
        let mut screen = Screen::with_history(20, 3, 4);
        for i in 0..10 {
            screen.classify(&format!("line {i}\r\n"));
        }
        screen.classify("답변");
        assert_eq!(screen.classify("입니다\r\n다음"), Change::Growing);
        assert_eq!(screen.classify(" 줄\r\n"), Change::Growing);
        // A ticking counter keeps its mark while the rows above it scroll away.
        screen.classify("상태 6");
        screen.classify("\r상태 7");
        screen.classify("\x1b[s\r\n\r\nscrolled\x1b[u");
        assert_eq!(screen.classify("\x1b[1;7H8"), Change::Rewrite);
    }

    #[test]
    fn ticking_rows_still_stream_when_text_arrives_in_bulk() {
        let mut screen = Screen::new(80, 4);
        screen.classify("tokens 9");
        screen.classify("\x1b[1;8H8");
        // A counter that jumps several characters at once is still a tick.
        assert_eq!(screen.classify("\x1b[1;8H8123"), Change::Rewrite);
        screen.classify("\x1b[1;8H9123");
        assert_eq!(screen.classify("45"), Change::Rewrite);
        screen.classify("\x1b[1;8H912346");
        // Generated text grows the row far past a tick.
        assert_eq!(screen.classify(" and the answer starts here"), Change::Growing);
    }

    #[test]
    fn slow_token_streaming_on_a_quiet_row_is_immediate() {
        let mut screen = Screen::new(80, 4);
        for token in ["The", " answer", " is", " 4", "2", "."] {
            assert_eq!(screen.classify(token), Change::Growing, "{token}");
        }
        for token in ["답", "변", "입", "니", "다"] {
            assert_eq!(screen.classify(token), Change::Growing, "{token}");
        }
    }
}
