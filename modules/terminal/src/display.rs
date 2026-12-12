use alacritty_terminal::{
    Term,
    grid::Dimensions,
    index::{Column, Line},
    term::{TermMode, cell::Flags},
    vte::ansi::{Color, Rgb},
};
use serde::Serialize;

pub fn palette(i: usize) -> Rgb {
    let hex = match i {
        0..=15 => [
            0x16181d, 0xef767f, 0x69d9b9, 0xebbe79, 0x6ea8fe, 0xbd9df9, 0x61cddc, 0xd0d4df,
            0x858d9e, 0xff9299, 0x93efbe, 0xffda90, 0x94bfff, 0xdbbaff, 0x9beeef, 0xffffff,
        ][i],
        16..=231 => {
            let n = i - 16;
            let level = |v: usize| [0, 95, 135, 175, 215, 255][v % 6];
            level(n / 36) << 16 | level(n / 6) << 8 | level(n)
        }
        232..=255 => (8 + (i - 232) * 10) * 0x010101,
        257 => 0x16181d,
        _ => 0xe6e8ee,
    };
    Rgb {
        r: (hex >> 16) as u8,
        g: (hex >> 8) as u8,
        b: hex as u8,
    }
}
/// Text drawn in (nearly) its background's color, like a palette entry that matches the
/// theme's background, is lifted toward the default foreground so it stays readable, as
/// terminals with a minimum contrast setting do.
fn readable(fg: Rgb, bg: Rgb, foreground: Rgb) -> Rgb {
    let luminance = |c: Rgb| {
        let channel = |v: u8| {
            let v = v as f32 / 255.0;
            if v <= 0.03928 {
                v / 12.92
            } else {
                ((v + 0.055) / 1.055).powf(2.4)
            }
        };
        0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b)
    };
    let contrast = |a: Rgb, b: Rgb| {
        let (a, b) = (luminance(a), luminance(b));
        (a.max(b) + 0.05) / (a.min(b) + 0.05)
    };
    const MINIMUM: f32 = 1.5;
    if contrast(fg, bg) >= MINIMUM {
        return fg;
    }
    let mix = |t: f32| {
        let lerp = |a: u8, b: u8| (a as f32 + (b as f32 - a as f32) * t).round() as u8;
        Rgb {
            r: lerp(bg.r, foreground.r),
            g: lerp(bg.g, foreground.g),
            b: lerp(bg.b, foreground.b),
        }
    };
    // The default foreground itself may sit on a light background; fall back to it as is.
    (1..=10)
        .map(|i| mix(0.4 + 0.06 * i as f32))
        .find(|&c| contrast(c, bg) >= 3.0)
        .unwrap_or(foreground)
}

#[derive(Serialize, Clone, PartialEq)]
struct Run {
    text: String,
    width: usize,
    fg: String,
    bg: String,
    style: u16,
    link: Option<String>,
}
#[derive(Serialize, Clone, PartialEq)]
struct Row {
    runs: Vec<Run>,
    wrap: bool,
    /// Column-aligned text (tables, box drawing) keeps the terminal's monospace grid.
    aligned: bool,
    /// Every visible cell is dim or uses a set foreground color, never the default one.
    #[serde(skip)]
    muted: bool,
}
fn wrapped(term: &Term<super::Replies>, line: i32) -> bool {
    let grid = term.grid();
    line >= -(grid.history_size() as i32)
        && grid[Line(line)][Column(grid.columns() - 1)]
            .flags
            .contains(Flags::WRAPLINE)
}

/// Where the cursor sits: rows after the start of its logical line, and column.
pub(super) fn input_position(term: &Term<super::Replies>) -> (usize, usize) {
    let point = term.grid().cursor.point;
    let mut rows = 0;
    while wrapped(term, point.line.0 - rows as i32 - 1) {
        rows += 1;
    }
    (rows, point.column.0)
}

/// The command on the cursor's logical line, from the position the shell marked as its start.
pub(super) fn shell_command(
    term: &Term<super::Replies>,
    (rows, column): (usize, usize),
) -> Option<String> {
    let grid = term.grid();
    let mut start = grid.cursor.point.line.0;
    while wrapped(term, start - 1) {
        start -= 1;
    }
    let first = start + rows as i32;
    if first > grid.cursor.point.line.0 {
        return None;
    }
    let mut text = String::new();
    let mut line = first;
    loop {
        let row = &grid[Line(line)];
        let from = if line == first { column } else { 0 };
        for x in from..grid.columns() {
            let cell = &row[Column(x)];
            if !cell
                .flags
                .intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER)
            {
                text.push(cell.c);
            }
        }
        if !wrapped(term, line) || line + 1 >= grid.screen_lines() as i32 {
            break;
        }
        line += 1;
    }
    Some(text.trim().to_owned())
}

// Resolve the clicked UTF-16 text offset against the live terminal cells.
pub(super) fn click_column(
    term: &Term<super::Replies>,
    y: u16,
    offset: usize,
    text: &str,
) -> Option<u16> {
    if y == 0
        || y as usize > term.grid().screen_lines()
        || !term.mode().intersects(TermMode::MOUSE_MODE)
    {
        return None;
    }
    let row = &term.grid()[Line(y as i32 - 1)];
    let mut current = String::new();
    let mut units = 0;
    let mut hit = None;
    for x in 0..term.grid().columns() {
        let cell = &row[Column(x)];
        if cell
            .flags
            .intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER)
        {
            continue;
        }
        let start = units;
        for c in std::iter::once(cell.c).chain(cell.zerowidth().unwrap_or_default().iter().copied())
        {
            current.push(c);
            units += c.len_utf16();
        }
        if (start..units).contains(&offset) && !cell.flags.contains(Flags::HIDDEN) {
            hit = Some(x as u16 + 1);
        }
    }
    if current.trim_end() == text.trim_end() {
        hit
    } else {
        None
    }
}

mod chat;
pub(super) use chat::Submission;
mod layout;
mod links;
pub(super) use links::Directory;
mod cadence;
pub(super) use cadence::{ChatCadence, touched};
pub(super) mod startup;
use chat::{Activity, Block};

/// What a switch picked in chat waits for.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentWait {
    /// The agent is idle with an empty editor: the command goes now.
    Applying,
    /// The agent is working.
    Busy,
    /// The agent's editor holds a draft.
    Draft,
}

#[derive(Serialize, Clone, PartialEq)]
pub struct Frame {
    text_output: bool,
    /// Output is held back right after a submit; the chat shows its pending dots.
    settling: bool,
    #[serde(skip)]
    history: usize,
    /// Session-wide number of `rows[0]`. Once the scrollback is full, every scroll drops its
    /// oldest row; this keeps counting, so `first + i` names the same line across frames.
    pub(super) first: usize,
    pub(super) reports: super::reports::Status,
    /// What this window started the running agent with, if it did.
    pub(super) agent: Option<super::Choice>,
    /// Why a model or effort switch picked in chat has not reached the agent yet.
    pub(super) agent_wait: Option<AgentWait>,
    mouse_start: Option<usize>,
    rows: Vec<Row>,
    blocks: Vec<Block>,
    activity: Activity,
    cursor: Option<(usize, usize)>,
    pub(super) ended: bool,
    /// Items the user clicked in chat: session line number and row count at the click. An
    /// agent that expands an item in place on a click (Claude Code's "Read 1 file") grows it below.
    #[serde(skip)]
    expanded: Vec<(usize, usize)>,
}
impl Frame {
    /// Records a chat click on screen row `y` (1-based), forwarded to the agent.
    pub(super) fn clicked(&mut self, y: u16) {
        let Some(row) = self.mouse_start.map(|first| first + y as usize - 1) else {
            return;
        };
        if let Some(b) = self.blocks.iter().find(|b| (b.start..b.end).contains(&row)) {
            let item = (self.first + b.start, b.end - b.start);
            self.expanded.retain(|&(start, _)| start != item.0);
            self.expanded.push(item);
            if self.expanded.len() > 16 {
                self.expanded.remove(0);
            }
        }
    }
    #[cfg(test)]
    pub(super) fn has_link(&self, target: &str) -> bool {
        self.rows
            .iter()
            .flat_map(|row| &row.runs)
            .any(|run| run.link.as_deref() == Some(target))
    }
    /// What chat shows while a submit settles: the newly echoed input and nothing the agent
    /// wrote below it, or the last drawn frame if the echo has not arrived yet.
    pub(super) fn held(&self, drawn: Option<&Self>) -> Self {
        let inputs = |f: &Self| f.blocks.iter().filter(|b| b.kind == "input").count();
        let mut out = match drawn {
            Some(drawn) if inputs(self) <= inputs(drawn) => drawn.clone(),
            _ => {
                let mut out = self.clone();
                let cut = out
                    .blocks
                    .iter()
                    .rfind(|b| b.kind == "input")
                    .map_or(0, |b| b.end);
                out.blocks
                    .retain(|b| b.end <= cut || matches!(b.kind, "prompt" | "status"));
                out
            }
        };
        out.reports = self.reports.clone();
        out.agent = self.agent.clone();
        out.agent_wait = self.agent_wait;
        out.ended = self.ended;
        out.settling = true;
        out
    }
    /// What the composer holds when Enter is pressed in the terminal view. Logged like a chat
    /// submit, so its echo shows as the user's input and not as agent output.
    pub(super) fn typed(&self) -> Option<String> {
        let row = self.cursor.map(|(line, _)| line).or_else(|| {
            self.blocks
                .iter()
                .rfind(|b| b.kind == "prompt")
                .map(|b| b.start)
        })?;
        if row >= self.rows.len() {
            return None;
        }
        let mut start = row;
        while start > 0 && self.rows[start - 1].wrap {
            start -= 1;
        }
        let mut end = row + 1;
        while end < self.rows.len() && self.rows[end - 1].wrap {
            end += 1;
        }
        let lines: Vec<_> = self.rows.iter().map(layout::Line::read).collect();
        if startup::choice(&lines, start) {
            return None;
        }
        let text: String = lines[start..end].iter().map(|l| l.text.as_str()).collect();
        chat::prompt(text.trim())
            .filter(|tail| !tail.is_empty())
            .map(str::to_owned)
    }
    pub(super) fn screen_changed(&self, before: &Self) -> bool {
        self.cursor != before.cursor || self.rows != before.rows
    }
    pub(super) fn editor_text(&self) -> Option<String> {
        let (line, column) = self.cursor?;
        if self.activity.state != "prompt" || self.ended || line > 0 && self.rows[line - 1].wrap {
            return None;
        }
        let row = self.rows.get(line)?;
        if row.wrap || column < 2 {
            return None;
        }
        let mut text = String::new();
        let mut width = 0;
        for run in &row.runs {
            if width >= column {
                break;
            }
            let take = (column - width).min(run.width);
            if take == run.width {
                text.push_str(&run.text);
            } else if run.text.chars().count() == run.width {
                text.extend(run.text.chars().take(take));
            } else {
                return None;
            }
            width += take;
        }
        // Capture omits unstyled trailing spaces, including the prompt separator.
        let marks = crate::patterns::patterns();
        if column == 2 && marks.composer_tail(&text) == Some("") {
            return Some(String::new());
        }
        if width != column {
            return None;
        }
        let draft = marks.composer_tail(&text)?.strip_prefix(' ')?;
        let full = row.runs.iter().map(|r| r.text.as_str()).collect::<String>();
        if !full.strip_prefix(&text)?.trim().is_empty() {
            // Only dim placeholder runs may follow an empty editor.
            if !draft.is_empty()
                || row
                    .runs
                    .iter()
                    .skip(1)
                    .any(|r| !r.text.trim().is_empty() && r.style & 8 == 0)
                || row.runs.first()?.text.trim_end().chars().count() > 1
            {
                return None;
            }
        }
        Some(draft.to_owned())
    }
    #[cfg(test)]
    pub(super) fn capture(term: &Term<super::Replies>, ended: bool) -> Self {
        Self::capture_after(term, ended, None, &[])
    }
    #[cfg(test)]
    pub(super) fn capture_after(
        term: &Term<super::Replies>,
        ended: bool,
        previous: Option<&Self>,
        submitted: &[Submission],
    ) -> Self {
        Self::capture_in(term, ended, previous, submitted, &mut Directory::default())
    }

    pub(super) fn capture_in(
        term: &Term<super::Replies>,
        ended: bool,
        previous: Option<&Self>,
        submitted: &[Submission],
        directory: &mut Directory,
    ) -> Self {
        let grid = term.grid();
        let history = grid.history_size();
        let point = grid.cursor.point;
        let cursor = (!ended && term.mode().contains(TermMode::SHOW_CURSOR))
            .then_some((history + point.line.0 as usize, point.column.0));
        let color = |c: Color| {
            let rgb = match c {
                Color::Spec(rgb) => rgb,
                c => {
                    let i = match c {
                        Color::Named(n) => n as usize,
                        Color::Indexed(i) => i as usize,
                        _ => unreachable!(),
                    };
                    term.colors()[i].unwrap_or_else(|| palette(i))
                }
            };
            rgb
        };
        let hex = |rgb: Rgb| format!("#{:02x}{:02x}{:02x}", rgb.r, rgb.g, rgb.b);
        let foreground = color(Color::Named(
            alacritty_terminal::vte::ansi::NamedColor::Foreground,
        ));
        let mut rows = Vec::new();
        let surface = term
            .mode()
            .intersects(TermMode::ALT_SCREEN | TermMode::MOUSE_MODE);
        for y in -(history as i32)..grid.screen_lines() as i32 {
            let line = &grid[Line(y)];
            let wrap = line[Column(grid.columns() - 1)]
                .flags
                .contains(Flags::WRAPLINE);
            let mut runs: Vec<Run> = Vec::new();
            let mut prev = None;
            let (mut visible, mut plain) = (false, false);
            let limit = if wrap {
                grid.columns()
            } else {
                (0..grid.columns())
                    .rfind(|&x| {
                        let c = &line[Column(x)];
                        c.c != ' '
                            || c.bg
                                != Color::Named(
                                    alacritty_terminal::vte::ansi::NamedColor::Background,
                                )
                            || !c.flags.is_empty()
                            || c.zerowidth().is_some()
                    })
                    .map_or(0, |x| x + 1)
            };
            for x in 0..limit {
                let c = &line[Column(x)];
                let f = c.flags;
                if f.intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER) {
                    continue;
                }
                // Wide characters get runs of their own, so a fixed grid can give each one exactly
                // two cells whatever width the font draws it at.
                let key = (c.fg, c.bg, f - Flags::WRAPLINE, c.hyperlink());
                if prev.as_ref() != Some(&key) {
                    let (fg, bg) = if f.contains(Flags::INVERSE) {
                        (c.bg, c.fg)
                    } else {
                        (c.fg, c.bg)
                    };
                    let style = (f.contains(Flags::BOLD) as u16)
                        | (f.contains(Flags::ITALIC) as u16) << 1
                        | (f.intersects(Flags::ALL_UNDERLINES) as u16) << 2
                        | (f.contains(Flags::DIM) as u16) << 3
                        | (f.contains(Flags::STRIKEOUT) as u16) << 4;
                    runs.push(Run {
                        text: String::new(),
                        width: 0,
                        fg: hex(readable(color(fg), color(bg), foreground)),
                        bg: hex(color(bg)),
                        style,
                        link: key.3.as_ref().map(|l| l.uri().to_owned()),
                    });
                    prev = Some(key);
                }
                if c.c != ' ' && !f.contains(Flags::HIDDEN) {
                    visible = true;
                    plain |= !f.intersects(Flags::DIM | Flags::INVERSE)
                        && c.fg
                            == Color::Named(alacritty_terminal::vte::ansi::NamedColor::Foreground);
                }
                let r = runs.last_mut().unwrap();
                r.width += if f.contains(Flags::WIDE_CHAR) { 2 } else { 1 };
                if f.contains(Flags::HIDDEN) {
                    r.text.push(' ')
                } else {
                    r.text.push(c.c);
                    r.text.extend(c.zerowidth().unwrap_or_default());
                }
            }
            let aligned =
                layout::aligned(&runs.iter().map(|r| r.text.as_str()).collect::<String>());
            rows.push(Row {
                runs,
                wrap,
                aligned,
                muted: visible && !plain,
            });
        }
        links::annotate(&mut rows, directory);
        let moved = previous.map_or(0, |p| scrolled(&p.rows, p.history, &rows, history));
        let first = previous.map_or(0, |p| p.first + moved);
        let (blocks, activity) = chat::project(
            &rows,
            surface,
            cursor.map_or(usize::MAX, |(line, _)| line),
            ended,
            previous.map(|p| (p, moved)),
            submitted,
        );
        Self {
            text_output: false,
            settling: false,
            history,
            first,
            mouse_start: (!ended && term.mode().intersects(TermMode::MOUSE_MODE))
                .then_some(history),
            reports: Default::default(),
            agent: None,
            agent_wait: None,
            activity,
            rows,
            blocks,
            cursor,
            ended,
            expanded: previous
                .map(|p| {
                    p.expanded
                        .iter()
                        .copied()
                        .filter(|&(line, _)| line >= first)
                        .collect()
                })
                .unwrap_or_default(),
        }
    }
}

const SHIFT_WINDOW: usize = 32;

/// Rows the grid moved up between two captures. Once the scrollback is full, every scroll
/// drops the oldest row and the same index holds the next line. Scrolled-off history rows
/// never change, so matching them locates the offset. Before the scrollback fills, row 0 stays
/// the oldest line and nothing moves.
fn scrolled(old: &[Row], old_history: usize, next: &[Row], history: usize) -> usize {
    if old.len() != next.len() || old_history != history || history == 0 {
        return 0;
    }
    (0..=history)
        .find(|&k| {
            let window = SHIFT_WINDOW.min(history - k);
            window > 0 && (0..window).all(|j| old[j + k] == next[j])
        })
        // Nothing left in common: the whole scrollback was replaced at once.
        .unwrap_or(history)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Replies, Size};
    use alacritty_terminal::{term::Config, vte::ansi::Processor};
    use std::sync::{Arc, Mutex, mpsc::sync_channel};

    #[test]
    fn chat_click_tracks_delivered_links_and_live_cells() {
        let size = Size(40, 5);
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
        parser.advance(&mut term, "\x1b[?1000h한글 src/main.rs:10".as_bytes());
        let before = Frame::capture(&term, false);
        assert!(before.has_link("src/main.rs:10"));
        assert_eq!(click_column(&term, 1, 3, "한글 src/main.rs:10"), Some(6));
        parser.advance(&mut term, b"\r\x1b[2Knext");
        let after = Frame::capture(&term, false);
        assert_eq!(click_column(&term, 1, 3, "한글 src/main.rs:10"), None);
        assert!(!after.has_link("src/main.rs:10"));
    }

    #[test]
    fn manual_reports_preserve_the_draft_and_only_drain_the_confirmed_batch() {
        let size = Size(48, 6);
        let (tx, rx) = sync_channel(8);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx: tx.clone(),
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        let mut reports = crate::reports::Reports::default();
        let mode = TermMode::BRACKETED_PASTE;
        reports.enqueue("first".into()).unwrap();
        parser.advance(&mut term, "› 초안".as_bytes());
        let draft = Frame::capture(&term, false);
        assert_eq!(draft.editor_text().as_deref(), Some("초안"));
        reports.begin(&draft, mode, &tx).unwrap();
        assert_eq!(rx.try_recv().unwrap().0, b"\x7f\x7f");
        reports.enqueue("second".into()).unwrap();
        reports.advance(&draft, mode, &tx);
        assert!(rx.try_recv().is_err());
        parser.advance(&mut term, "\r\x1b[2K› ".as_bytes());
        let blank = Frame::capture(&term, false);
        assert_eq!(blank.editor_text().as_deref(), Some(""));
        reports.advance(&blank, mode, &tx);
        let (bytes, entry, report) = rx.try_recv().unwrap();
        assert!(entry.is_none());
        assert_eq!(
            bytes,
            "\x1b[200~[워커 완료보고]\nfirst\x1b[201~\r".as_bytes()
        );
        report.unwrap().send(()).unwrap();
        reports.advance(&blank, mode, &tx);
        assert!(rx.try_recv().is_err());
        parser.advance(&mut term, "\r\x1b[2Kreceived\r\n› ".as_bytes());
        let next = Frame::capture(&term, false);
        reports.advance(&next, mode, &tx);
        assert_eq!(
            rx.try_recv().unwrap().0,
            "\x1b[200~초안\x1b[201~".as_bytes()
        );
        reports.advance(&draft, mode, &tx);
        assert!(!reports.busy());
        reports.begin(&blank, mode, &tx).unwrap();
        assert_eq!(
            rx.try_recv().unwrap().0,
            "\x1b[200~[워커 완료보고]\nsecond\x1b[201~\r".as_bytes()
        );
    }

    #[test]
    fn chat_uses_only_echoed_rows_and_replaces_progress() {
        let (tx, _) = sync_channel(8);
        let size = Size(34, 12);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        parser.advance(
            &mut term,
            "\x1b[?1000hPS C:\\> echo 한글\r\n한글\r\n다음 줄\r\n⠋ 진행 20%".as_bytes(),
        );
        let log = [Submission::new("echo 한글").unwrap()];
        let first = Frame::capture_after(&term, false, None, &log);
        assert_eq!(
            first.blocks.iter().map(|b| b.kind).collect::<Vec<_>>(),
            ["input", "flow", "progress"]
        );
        assert_eq!(first.blocks[1].end, 3);
        assert_eq!(first.activity.percent, Some(20));
        parser.advance(&mut term, "\r\x1b[2K⠹ 진행 90%".as_bytes());
        let next = Frame::capture_after(&term, false, Some(&first), &log);
        assert_eq!(next.blocks.len(), 3);
        assert_eq!(next.activity.percent, Some(90));
        parser.advance(&mut term, b"\r\nPS C:\\> ");
        let idle = Frame::capture(&term, false);
        assert_eq!(idle.activity.state, "prompt");
        assert_eq!(idle.activity.percent, None);
        assert_eq!(Frame::capture(&term, true).activity.state, "ended");
    }

    #[test]
    fn enter_in_the_terminal_view_logs_the_composer_draft_as_input() {
        let (tx, _) = sync_channel(8);
        let size = Size(30, 12);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        let rule = "─".repeat(30);
        // Claude Code hides the cursor while the user types a draft.
        parser.advance(
            &mut term,
            format!("\x1b[?25l● 이전 답변\r\n\r\n{rule}\r\n❯ hello\r\n{rule}\r\n  ? for shortcuts")
                .as_bytes(),
        );
        let draft = Frame::capture(&term, false);
        assert_eq!(draft.typed().as_deref(), Some("hello"));
        let log = [Submission::new(&draft.typed().unwrap()).unwrap()];
        parser.advance(
            &mut term,
            // The agent redraws in place: the draft becomes the echo above its answer.
            format!("\x1b[3A\r\x1b[J❯ hello\r\n\r\n● 답변\r\n\r\n{rule}\r\n❯ \r\n{rule}")
                .as_bytes(),
        );
        let answered = Frame::capture_after(&term, false, Some(&draft), &log);
        let kinds: Vec<_> = answered.blocks.iter().map(|b| (b.kind, b.start)).collect();
        assert!(kinds.contains(&("input", 2)), "{kinds:?}");
        assert!(kinds.contains(&("flow", 4)), "{kinds:?}");

        parser.advance(
            &mut term,
            format!("\x1b[2J\x1b[H{rule}\r\n Trust this folder?\r\n❯ 1. Yes\r\n  2. No").as_bytes(),
        );
        assert_eq!(Frame::capture(&term, false).typed(), None);
    }

    #[test]
    fn an_item_that_grows_after_a_chat_click_becomes_a_fold() {
        let (tx, _) = sync_channel(8);
        let size = Size(40, 8);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        // Nothing here is dim or tinted, so color alone can't tell a tool call from a reply.
        parser.advance(
            &mut term,
            "\x1b[?1000h● Read 1 file (ctrl+o to expand)\r\n\r\n❯ ".as_bytes(),
        );
        let mut collapsed = Frame::capture(&term, false);
        assert_eq!(
            (collapsed.blocks[0].kind, collapsed.blocks[0].end),
            ("flow", 1)
        );
        let plain = collapsed.clone();
        collapsed.clicked(1);
        parser.advance(
            &mut term,
            "\x1b[H\x1b[K● Read 1 file (ctrl+o to collapse)\r\n\x1b[K  ⎿  src/main.rs\r\n\x1b[K     fn main() {}\r\n\x1b[K\r\n\x1b[K❯ ".as_bytes(),
        );
        let expanded = Frame::capture(&term, false);
        let opened = Frame::capture_after(&term, false, Some(&collapsed), &[]);
        let shape = |f: &Frame| (f.blocks[0].kind, f.blocks[0].heading_end, f.blocks[0].end);
        assert_eq!(shape(&opened), ("stack", 1, 3));
        // The click carries over to later frames.
        assert_eq!(
            shape(&Frame::capture_after(&term, false, Some(&opened), &[])),
            ("stack", 1, 3)
        );
        // Without the click, the same rows read as one reply with a nested list.
        assert_eq!(shape(&expanded), ("flow", 3, 3));
        assert_eq!(
            shape(&Frame::capture_after(&term, false, Some(&plain), &[])),
            ("flow", 3, 3)
        );
    }

    #[test]
    fn live_status_above_composer_is_replaced_when_cleared() {
        let (tx, _) = sync_channel(8);
        let size = Size(50, 10);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        parser.advance(&mut term,"\x1b[?1049h› 작업해 줘\r\n• Working (10s • esc to interrupt)\r\n\r\n› placeholder\r\n  ? shortcuts\x1b[4;3H".as_bytes());
        let log = [Submission::new("작업해 줘").unwrap()];
        let frame = Frame::capture_after(&term, false, None, &log);
        assert_eq!(frame.blocks[0].kind, "input");
        assert_eq!(frame.activity.state, "progress");
        assert_eq!(frame.activity.line, Some(1));
        parser.advance(&mut term, b"\x1b[2;1H\x1b[2Kdone\x1b[4;3H");
        assert_eq!(Frame::capture(&term, false).activity.state, "prompt");
    }

    #[test]
    fn a_full_screen_tui_keeps_its_turns_when_the_cursor_is_off_the_composer() {
        let (tx, _) = sync_channel(8);
        let size = Size(60, 16);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        let rule = "─".repeat(60);
        // Alternate screen with mouse reporting, as a full-screen agent TUI draws it.
        let screen = format!(
            "\x1b[?1049h\x1b[?1000h\x1b[H● 파일을 확인해 보겠습니다.\r\n\r\n  \x1b[2mRan 1 shell command\x1b[0m\r\n\r\n● 숨은 내용은 없었습니다.\r\n  - 크기는 41바이트입니다.\r\n\r\n\x1b[2m✻ Baked for 10s · done\x1b[0m\r\n\r\n{rule}\r\n❯ ㅇㅇㅇㅇ\r\n{rule}\r\n  Future · Sonnet\r\n  auto mode on (shift+tab to cycle)"
        );
        parser.advance(&mut term, screen.as_bytes());
        let kinds = |f: &Frame| {
            f.blocks
                .iter()
                .map(|b| (b.kind, b.start))
                .collect::<Vec<_>>()
        };
        let expected = [
            ("flow", 0),
            ("gap", 3),
            ("flow", 4),
            ("gap", 6),
            ("note", 7),
            ("gap", 8),
            ("prompt", 10),
            ("status", 12),
        ];
        // The cursor is shown, but on the rule above the composer.
        parser.advance(&mut term, b"\x1b[10;5H");
        let frame = Frame::capture(&term, false);
        assert_eq!(kinds(&frame), expected);
        assert_eq!(frame.activity.state, "prompt");
        // Same screen with the cursor on the composer.
        parser.advance(&mut term, b"\x1b[11;12H");
        assert_eq!(kinds(&Frame::capture(&term, false)), expected);
    }

    #[test]
    fn a_composer_with_a_no_break_space_is_not_blank() {
        // Claude Code 2.1.346 draws its empty composer as "❯" and a no-break space; counted in
        // bytes, the trailing blank ate the mark and the full-screen chat fell back to one raw block.
        let (tx, _rx) = sync_channel(8);
        let size = Size(40, 8);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        let rule = "─".repeat(40);
        let screen = format!(
            "\x1b[?1049h\x1b[?1000h\x1b[?25l\x1b[H● 답입니다.\r\n\r\n\x1b[2m{rule}\r\n❯\u{a0}\r\n{rule}\r\n  ⏵⏵ auto mode on\x1b[0m"
        );
        parser.advance(&mut term, screen.as_bytes());
        let frame = Frame::capture(&term, false);
        let kinds: Vec<_> = frame.blocks.iter().map(|b| (b.kind, b.start)).collect();
        assert_eq!(
            kinds,
            [("flow", 0), ("gap", 1), ("prompt", 3), ("status", 5)]
        );
        assert_eq!(frame.activity.state, "prompt");
    }

    #[test]
    fn line_numbers_keep_counting_once_the_scrollback_is_full() {
        let (tx, _rx) = sync_channel(8);
        let size = Size(20, 3);
        let mut term = Term::new(
            Config {
                scrolling_history: 4,
                ..Config::default()
            },
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        let mut frame = Frame::capture(&term, false);
        for i in 0..12 {
            parser.advance(&mut term, format!("line {i}\r\n").as_bytes());
            frame = Frame::capture_after(&term, false, Some(&frame), &[]);
        }
        // 12 lines and an empty cursor row in 7 rows: the first 6 were dropped.
        assert_eq!(frame.first, 6);
        let line = |f: &Frame, n: usize| {
            f.rows[n - f.first]
                .runs
                .iter()
                .map(|r| r.text.as_str())
                .collect::<String>()
        };
        assert_eq!(line(&frame, 6), "line 6");
        // Several lines between two captures still count.
        parser.advance(&mut term, b"a\r\nb\r\nc\r\n");
        frame = Frame::capture_after(&term, false, Some(&frame), &[]);
        assert_eq!(line(&frame, 12), "a");
    }

    #[test]
    fn a_draft_after_the_no_break_space_is_typed_text() {
        // Typed in the terminal view, the draft follows the no-break space. Read as no composer,
        // Enter sent nothing to the chat and the turn never showed there.
        let (tx, _rx) = sync_channel(8);
        let size = Size(40, 8);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        let rule = "─".repeat(40);
        parser.advance(
            &mut term,
            format!("\x1b[?25l{rule}\r\n❯\u{a0}hello 안녕\r\n{rule}").as_bytes(),
        );
        let frame = Frame::capture(&term, false);
        assert!(
            frame
                .blocks
                .iter()
                .any(|b| (b.kind, b.start) == ("prompt", 1))
        );
        assert_eq!(frame.typed().as_deref(), Some("hello 안녕"));
    }

    #[test]
    fn a_resize_redraw_keeps_the_chat_at_the_first_turn() {
        // An inline TUI repaints its whole screen after a resize. The terminal's reflow already
        // pushed the old top rows (its banner) into the scrollback, so the rows above the
        // conversation grow, and a row number taken at the first submit points into banners.
        use std::time::Instant;
        let (tx, _rx) = sync_channel(8);
        let size = Size(60, 12);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        let draw = |cols: usize, conversation: &str| {
            let rule = "─".repeat(cols);
            format!(
                "\x1b[H\x1b[J Logo Agent v1\r\n\x1b[2m Model · Plan\r\n  ~/proj\x1b[0m\r\n\r\n{conversation}{rule}\r\n❯\u{a0}\r\n{rule}"
            )
        };
        parser.advance(&mut term, format!("\x1b[?25l{}", draw(60, "")).as_bytes());
        let before = Frame::capture(&term, false);
        let mut gate = startup::Startup::default();
        assert!(gate.input(
            &crate::Input::Submit("hi".into()),
            Some(&before),
            None,
            Instant::now()
        ));
        gate.begin_at(0);
        let log = [Submission::new("hi").unwrap()];
        let answered = "❯ hi\r\n\r\n● 안녕하세요!\r\n\r\n";
        parser.advance(&mut term, draw(60, answered).as_bytes());
        for cols in [50, 40, 45] {
            term.resize(Size(cols, 12));
            parser.advance(&mut term, draw(cols as usize, answered).as_bytes());
        }
        let mut frame = Frame::capture_in(&term, false, None, &log, &mut Directory::default());
        assert!(frame.history > 0, "the reflow kept no rows to repeat");
        gate.present(&mut frame);
        let text = |b: &Block| {
            frame.rows[b.start..b.end]
                .iter()
                .flat_map(|r| &r.runs)
                .map(|r| r.text.as_str())
                .collect::<String>()
        };
        assert_eq!(frame.blocks[0].kind, "input");
        assert!(frame.blocks.iter().all(|b| !text(b).contains("Agent v1")));
    }

    #[test]
    fn text_in_the_background_color_stays_readable() {
        let (tx, _) = sync_channel(8);
        let size = Size(40, 3);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        // ANSI black is the theme's background; a header drawn in it must not vanish.
        parser.advance(
            &mut term,
            "\x1b[1;30m 1  2\x1b[0m \x1b[38;2;239;118;127mred\x1b[0m\r\n\x1b[7m sel \x1b[0m"
                .as_bytes(),
        );
        let frame = Frame::capture(&term, false);
        let runs = &frame.rows[0].runs;
        assert_eq!(runs[0].text, " 1  2");
        assert_ne!(runs[0].fg, runs[0].bg);
        assert_ne!(runs[0].fg, "#16181d");
        assert_eq!(runs[2].fg, "#ef767f", "readable colors stay as they are");
        let inverse = &frame.rows[1].runs[0];
        assert_eq!(
            (inverse.fg.as_str(), inverse.bg.as_str()),
            ("#16181d", "#e6e8ee")
        );
    }

    #[test]
    fn rows_record_muted_color_and_grid_alignment() {
        let (tx, _) = sync_channel(8);
        let size = Size(40, 6);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        parser.advance(
            &mut term,
            concat!(
                "\x1b[2m✻ Sautéed for 7s\x1b[0m\r\n",
                "\x1b[38;5;245m  ⎿  Read 10 lines\x1b[0m\r\n",
                "\x1b[32m●\x1b[0m \x1b[1mRead\x1b[0m(a.rs)\r\n",
                "key    value\r\n",
                "│ a │ b │",
            )
            .as_bytes(),
        );
        let frame = Frame::capture(&term, false);
        let muted: Vec<_> = frame.rows[..5].iter().map(|r| r.muted).collect();
        assert_eq!(muted, [true, true, false, false, false]);
        let aligned: Vec<_> = frame.rows[..5].iter().map(|r| r.aligned).collect();
        assert_eq!(aligned, [false, true, false, true, true]);
        assert!(!frame.rows[5].muted);
    }

    #[test]
    fn shared_rows_survive_redraw_and_screen_switch() {
        let (tx, rx) = sync_channel(8);
        let size = Size(12, 6);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        parser.advance(
            &mut term,
            "• Build\r\n\x1b[2m  한글\x1b[0m\r\nwaiting\r\x1b[2Kdone\x1b[6n".as_bytes(),
        );
        assert_eq!(rx.try_recv().unwrap().0, b"\x1b[3;5R");
        let frame = Frame::capture(&term, false);
        assert_eq!(frame.blocks[0].kind, "stack");
        assert_eq!(frame.blocks[0].end, 2);
        let wide: Vec<_> = frame.rows[1]
            .runs
            .iter()
            .map(|r| (r.text.as_str(), r.width))
            .collect();
        assert_eq!(wide, [("  ", 2), ("한글", 4)]);
        assert_eq!(frame.rows[2].runs[0].text, "done");
        parser.advance(&mut term, b"\x1b[?1049h");
        assert_eq!(Frame::capture(&term, false).blocks[0].kind, "surface");
        parser.advance(&mut term, b"\x1b[?1049l");
        assert!(frame == Frame::capture(&term, false));
    }
}
