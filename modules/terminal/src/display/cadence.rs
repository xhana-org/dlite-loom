use super::{Frame, Row};
use std::time::{Duration, Instant};

const INTERVAL: Duration = Duration::from_millis(500);

#[derive(Default)]
pub(crate) struct ChatCadence {
    last_draw: Option<Instant>,
    interactive_until: Option<Instant>,
    pending: bool,
    immediate: bool,
    text_output: bool,
    visible_links: std::collections::HashSet<String>,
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

// Compare the same grid coordinates even when the chat projection splits a block.
// Style, link and run boundaries carry no information about text growth.
fn change(old: &Frame, next: &Frame, start: usize) -> Change {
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
            let current = content(row);
            let current = current.trim_end();
            let previous = prior.map(content).unwrap_or_default();
            let previous = previous.trim_end();
            if current == previous {
                continue;
            }
            if current.starts_with(previous) {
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

    pub fn changed(&mut self, old: Option<&Frame>, next: &Frame, start: usize, view_changed: bool) {
        if !view_changed && old == Some(next) {
            return;
        }
        self.pending = true;
        self.immediate |=
            view_changed || next.ended || old.is_none_or(|f| f.reports != next.reports);
        let Some(old) = old else { return };
        if change(old, next, start) == Change::Growing {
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
        cadence.changed(None, &previous, 0, false);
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
            let at = now + Duration::from_millis(50 * (i as u64 + 1));
            cadence.changed(Some(&previous), &frame, 0, false);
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
        assert_eq!(change(&one, &two, 1), Change::Repaint);
        assert_eq!(change(&a, &b, 0), Change::Rewrite);
        assert_eq!(
            change(&draw("answer 42"), &draw("answer 43"), 0),
            Change::Rewrite
        );
        assert_eq!(
            change(&draw("answer 4"), &draw("answer 42"), 0),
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
            cadence.changed(previous.as_ref(), &next, 0, false);
            previous = Some(next.clone());
            next
        };
        let first = repaint(&mut cadence, "⠋ waiting");
        assert!(cadence.take(&first, true, at(0)).is_some());
        for ms in [50, 150, 300, 499] {
            let next = repaint(&mut cadence, &format!("⠹ {ms}"));
            assert!(cadence.take(&next, true, at(ms)).is_none());
        }
        let next = repaint(&mut cadence, "⠹ 499");
        assert!(cadence.take(&next, true, at(500)).as_ref() == Some(&next));
        assert!(cadence.take(&next, true, at(501)).is_none());
        let first = repaint(&mut cadence, "답");
        assert!(cadence.take(&first, true, at(510)).is_none());
        for (ms, s) in [
            (540, "답변"),
            (580, "답변입니다"),
            (600, "답변입니다\r\n다음 줄"),
        ] {
            let next = repaint(&mut cadence, s);
            assert!(cadence.take(&next, true, at(ms)).is_some());
        }
        cadence.interact(at(610));
        let next = repaint(&mut cadence, "⠹ 1");
        assert!(cadence.take(&next, true, at(620)).is_some());
        let next = repaint(&mut cadence, "⠹ 2");
        assert!(cadence.take(&next, false, at(1050)).is_some());
    }
}
