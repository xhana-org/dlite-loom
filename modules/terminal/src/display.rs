//! A terminal screen as rows of styled runs: what the terminal view draws, and the deltas that
//! keep a reader's copy up to date.

use alacritty_terminal::{
    Term,
    grid::Dimensions,
    index::{Column, Line},
    term::{TermMode, cell::Flags},
    vte::ansi::{Color, Rgb},
};
use serde::Serialize;

mod links;
pub(crate) use links::Directory;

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
#[derive(Serialize, Clone, PartialEq)]
pub struct Run {
    text: String,
    width: usize,
    fg: String,
    bg: String,
    style: u16,
    link: Option<String>,
}
#[derive(Serialize, Clone, PartialEq)]
pub struct Row {
    runs: Vec<Run>,
    wrap: bool,
}

/// The screen and its scrollback at one moment.
#[derive(Serialize, Clone, PartialEq)]
pub struct Frame {
    pub(super) directory: String,
    #[serde(skip)]
    history: usize,
    /// Session-wide number of `rows[0]`. Once the scrollback is full, every scroll drops its
    /// oldest row; this keeps counting, so `first + i` names the same line across frames.
    first: usize,
    /// The shell shows its own marked prompt (OSC 133) with no command running.
    pub(super) shell_prompt: bool,
    /// The last command ended with an error, as the shell said (OSC 133;D).
    pub(super) command_failed: bool,
    /// What is typed now is hidden, as at a password prompt (`secret_input`).
    pub(super) secret_input: bool,
    /// What is typed at the prompt; None while no prompt shows or the line cannot be told.
    pub(super) command_line: Option<super::CommandLine>,
    /// The row mouse coordinates count from, while the program takes the mouse.
    mouse_start: Option<usize>,
    rows: Vec<Row>,
    cursor: Option<(usize, usize)>,
    pub(super) ended: bool,
}

/// A frame for a reader that holds the frame of `revision`: the rows it already has at the top
/// are left out (`prefix`). Rows are matched by line (`first + i`), so a scroll that drops the
/// oldest line still leaves out every line the reader holds unchanged.
#[derive(Serialize)]
pub struct TerminalUpdate {
    pub revision: u64,
    pub prefix: usize,
    pub frame: Frame,
}

impl Frame {
    pub(super) fn terminal_update(mut self, revision: u64, base: Option<&Frame>) -> TerminalUpdate {
        let held = base.and_then(|old| old.rows.get(self.first.checked_sub(old.first)?..));
        let prefix = held.map_or(0, |old| old.iter().zip(&self.rows).take_while(|(a, b)| a == b).count());
        self.rows.drain(..prefix);
        TerminalUpdate { revision, prefix, frame: self }
    }

    /// The links shown, which are the only ones a reader may open.
    pub(super) fn links(&self) -> impl Iterator<Item = &str> {
        self.rows.iter().flat_map(|r| &r.runs).filter_map(|r| r.link.as_deref())
    }

    #[cfg(test)]
    pub(super) fn has_link(&self, target: &str) -> bool {
        self.links().any(|link| link == target)
    }

    /// Captures the screen and scrollback. `previous` (the last capture) carries the line count
    /// on; `directory` is what relative links resolve against.
    pub(super) fn capture(term: &Term<super::Replies>, ended: bool, previous: Option<&Self>, directory: &mut Directory) -> Self {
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
            format!("#{:02x}{:02x}{:02x}", rgb.r, rgb.g, rgb.b)
        };
        let mut rows = Vec::new();
        for y in -(history as i32)..grid.screen_lines() as i32 {
            let line = &grid[Line(y)];
            let wrap = line[Column(grid.columns() - 1)]
                .flags
                .contains(Flags::WRAPLINE);
            let mut runs: Vec<Run> = Vec::new();
            let mut prev = None;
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
                let key = (
                    c.fg,
                    c.bg,
                    f - Flags::WRAPLINE,
                    c.hyperlink(),
                );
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
                        fg: color(fg),
                        bg: color(bg),
                        style,
                        link: key.3.as_ref().map(|l| l.uri().to_owned()),
                    });
                    prev = Some(key);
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
            rows.push(Row { runs, wrap });
        }
        links::annotate(&mut rows, directory);
        let moved = previous.map_or(0, |p| scrolled(&p.rows, p.history, &rows, history));
        let first = previous.map_or(0, |p| p.first + moved);
        Self {
            directory: directory.path.clone(),
            history,
            first,
            shell_prompt: false,
            command_failed: false,
            secret_input: false,
            command_line: None,
            mouse_start: (!ended && term.mode().intersects(TermMode::MOUSE_MODE)).then_some(history),
            rows,
            cursor,
            ended,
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
            // Column alignment depends on neighbouring rows, including a row just evicted.
            window > 0 && (0..window).all(|j| {
                let (a, b) = (&old[j + k], &next[j]);
                a.wrap == b.wrap && a.runs == b.runs
            })
        })
        // Nothing left in common: the whole scrollback was replaced at once.
        .unwrap_or(history)
}
