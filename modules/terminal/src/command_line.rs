//! The command line at the shell's prompt, read off the screen: the shell alone knows what is typed
//! (its completion and its own history change it), and it says so only by drawing it.

use alacritty_terminal::{
    Term,
    event::EventListener,
    grid::Dimensions,
    index::{Column, Line},
    term::cell::Flags,
    vte::ansi::{Color, NamedColor},
};
use serde::Serialize;

/// Rows a command line may take; a longer one is not read.
const MAX_ROWS: i32 = 100;
/// A gap this wide after the cursor ends the line: what follows is a prompt on the right side.
const GAP: usize = 3;

#[derive(Serialize, Clone, PartialEq, Default, Debug)]
pub struct CommandLine {
    pub(crate) text: String,
    /// Characters of `text` before the shell's cursor.
    pub(crate) cursor: usize,
}

impl CommandLine {
    fn splice(&self, at: usize, erase: usize, put: &str) -> Self {
        let mut chars: Vec<char> = self.text.chars().collect();
        let end = at.min(chars.len());
        let start = end.saturating_sub(erase);
        let inserted: Vec<char> = put.chars().collect();
        let cursor = start + inserted.len();
        chars.splice(start..end, inserted);
        Self { text: chars.into_iter().collect(), cursor }
    }

    /// Applies `input` to the tracked command line; None when only the shell knows (completion, its history).
    pub(crate) fn apply_input(&self, input: &crate::Input) -> Option<Self> {
        match input {
            crate::Input::Text(s) => Some(self.splice(self.cursor, 0, s)),
            crate::Input::Paste(s) => (!s.chars().any(char::is_control)).then(|| self.splice(self.cursor, 0, s)),
            crate::Input::Edit { shift, erase, text } => {
                let len = self.text.chars().count();
                let at = (self.cursor as i64 + i64::from(*shift)).clamp(0, len as i64) as usize;
                Some(self.splice(at, usize::from(*erase), text))
            }
            crate::Input::Submit(_) => Some(Self::default()),
            crate::Input::Key { key, shift, ctrl, alt } => {
                if *ctrl && !*alt && key.eq_ignore_ascii_case("c") {
                    return Some(Self::default());
                }
                if *ctrl || *alt || *shift {
                    return None;
                }
                let len = self.text.chars().count();
                match key.as_str() {
                    "Backspace" => Some(if self.cursor > 0 { self.splice(self.cursor, 1, "") } else { self.clone() }),
                    "Delete" => Some(if self.cursor < len {
                        Self { text: self.splice(self.cursor + 1, 1, "").text, cursor: self.cursor }
                    } else {
                        self.clone()
                    }),
                    "ArrowLeft" => Some(Self { text: self.text.clone(), cursor: self.cursor.saturating_sub(1) }),
                    "ArrowRight" => Some(Self { text: self.text.clone(), cursor: (self.cursor + 1).min(len) }),
                    "Home" => Some(Self { text: self.text.clone(), cursor: 0 }),
                    "End" => Some(Self { text: self.text.clone(), cursor: len }),
                    _ => None,
                }
            }
            crate::Input::Click { .. } | crate::Input::Wheel { .. } | crate::Input::Resize { .. } => Some(self.clone()),
        }
    }
}

/// Where the command line starts, kept as the prompt's text before it on its row: rows move with the
/// scrollback, a cleared screen and a resize, and the text moves with them.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Start {
    prompt: String,
    /// The shell marked this place itself (OSC 133;B).
    marked: bool,
}

#[derive(Clone)]
struct Cell {
    text: String,
    flags: Flags,
    fg: Color,
}

/// The characters of row `y` from its left up to column `to`.
fn cells<T: EventListener>(term: &Term<T>, y: i32, to: usize) -> Vec<Cell> {
    let row = &term.grid()[Line(y)];
    (0..to)
        .map(|x| &row[Column(x)])
        .filter(|c| !c.flags.intersects(Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER))
        .map(|c| {
            let mut text = String::from(c.c);
            text.extend(c.zerowidth().unwrap_or_default());
            Cell { text, flags: c.flags, fg: c.fg }
        })
        .collect()
}

fn text(cells: &[Cell]) -> String {
    cells.iter().map(|c| c.text.as_str()).collect()
}

/// Whether row `y` goes on in the next one. Windows' console draws a long line row by row without
/// saying that it wrapped, so a row filled to its end counts too.
fn goes_on<T: EventListener>(term: &Term<T>, y: i32) -> bool {
    let grid = term.grid();
    let last = &grid[Line(y)][Column(grid.columns() - 1)];
    last.c != ' '
        || last.flags.intersects(Flags::WRAPLINE | Flags::WIDE_CHAR_SPACER | Flags::LEADING_WIDE_CHAR_SPACER)
        // A wide character that did not fit in the last column.
        || grid[Line(y + 1)][Column(0)].flags.contains(Flags::WIDE_CHAR)
}

/// A suggestion the shell draws after what is typed is not part of the line.
fn suggested(cell: &Cell, marked: bool) -> bool {
    cell.flags.contains(Flags::DIM | Flags::ITALIC)
        || cell.fg == Color::Indexed(238)
        // PSReadLine, which has its place marked, draws options in this gray.
        || !marked && matches!(cell.fg, Color::Indexed(8) | Color::Named(NamedColor::BrightBlack))
}

/// Words a prompt for a secret ends with, before its colon.
const SECRET_PROMPTS: [&str; 4] = ["password", "passphrase", "암호", "비밀번호"];
/// Rows above the cursor's a wrapped prompt for a secret is read from.
const SECRET_PROMPT_ROWS: i32 = 3;

/// Whether what is drawn left of the cursor asks for a secret: a colon after one of `SECRET_PROMPTS`
/// ("[sudo] password for me: ", "Enter passphrase for key '…': ").
pub(crate) fn asks_secret<T: EventListener>(term: &Term<T>) -> bool {
    let grid = term.grid();
    let point = grid.cursor.point;
    let top = (-(grid.history_size() as i32)).max(point.line.0 - SECRET_PROMPT_ROWS);
    let first = (top..point.line.0).rev().take_while(|&y| goes_on(term, y)).last().unwrap_or(point.line.0);
    let mut before: String = (first..point.line.0).map(|y| text(&cells(term, y, grid.columns()))).collect();
    before += &text(&cells(term, point.line.0, point.column.0));
    let Some(prompt) = before.trim_end().strip_suffix(':') else { return false };
    let prompt = prompt.to_lowercase();
    SECRET_PROMPTS.iter().any(|word| prompt.contains(word))
}

impl Start {
    /// The line starts at the cursor. None at the left edge, where no prompt tells the row.
    pub fn at_cursor<T: EventListener>(term: &Term<T>, marked: bool) -> Option<Self> {
        let point = term.grid().cursor.point;
        let prompt = text(&cells(term, point.line.0, point.column.0));
        (!prompt.trim().is_empty()).then_some(Self { prompt, marked })
    }

    /// The line as the screen shows it. None when its prompt is out of sight or something else is drawn
    /// between the prompt and the cursor (a line of several rows of its own, a menu).
    pub fn read<T: EventListener>(&self, term: &Term<T>) -> Option<CommandLine> {
        let grid = term.grid();
        let (columns, point) = (grid.columns(), grid.cursor.point);
        let (bottom, top) = (point.line.0, -(grid.history_size() as i32));
        let first = (top.max(bottom - MAX_ROWS)..=bottom)
            .rev()
            .find(|&y| text(&cells(term, y, columns)).starts_with(&self.prompt))?;
        if !(first..bottom).all(|y| goes_on(term, y)) {
            return None;
        }
        let mut typed = String::new();
        for y in first..bottom {
            typed += &text(&cells(term, y, columns));
        }
        // After the last character of a full row the cursor waits on it.
        let to = if grid.cursor.input_needs_wrap { columns } else { point.column.0 };
        typed += &text(&cells(term, bottom, to));
        let typed = typed.strip_prefix(&self.prompt)?;

        let mut rest = cells(term, bottom, columns).split_off(cells(term, bottom, to).len());
        let mut y = bottom;
        while y + 1 < grid.screen_lines() as i32 && y - bottom < MAX_ROWS && goes_on(term, y) {
            y += 1;
            rest.extend(cells(term, y, columns));
        }
        let end = (0..rest.len())
            .find(|&i| suggested(&rest[i], self.marked) || rest[i..].iter().take(GAP).all(|c| c.text == " "))
            .unwrap_or(rest.len());
        let after = text(&rest[..end]);
        Some(CommandLine { cursor: typed.chars().count(), text: format!("{typed}{}", after.trim_end()) })
    }
}

#[cfg(test)]
mod tests {
    use crate::{Engine, tests::engine};

    fn line(e: &Engine) -> Option<(String, usize)> {
        e.shell.line.as_ref()?.read(&e.term).map(|l| (l.text, l.cursor))
    }
    fn prompt(cols: u16, typed: &str) -> Engine {
        let mut e = engine(cols);
        e.feed(b"old output\r\n\x1b]133;A\x07PS E:\\> \x1b]133;B\x07");
        e.feed(typed.as_bytes());
        e
    }

    #[test]
    fn reads_what_is_typed_and_where_the_cursor_is() {
        assert_eq!(line(&prompt(40, "")), Some(("".into(), 0)));
        assert_eq!(line(&prompt(40, "git \x1b[90m-v\x1b[m ")), Some(("git -v ".into(), 7)));
        assert_eq!(line(&prompt(40, "echo 한글\x1b[4D")), Some(("echo 한글".into(), 5)));
    }

    #[test]
    fn a_long_line_goes_on_in_the_next_rows() {
        // 20 columns: the prompt takes 8, a wide character does not fit in the last one.
        assert_eq!(line(&prompt(20, "abcdefghijkl")), Some(("abcdefghijkl".into(), 12)));
        assert_eq!(line(&prompt(20, "abcdefghijklmn")), Some(("abcdefghijklmn".into(), 14)));
        assert_eq!(line(&prompt(20, "abcdefghijk한글")), Some(("abcdefghijk한글".into(), 13)));
        // The console places the next row itself.
        assert_eq!(line(&prompt(20, "abcdefghijkl\r\nmn")), Some(("abcdefghijklmn".into(), 14)));
        assert_eq!(line(&prompt(20, "abcdefghijklmn\x1b[A\x1b[8C")), Some(("abcdefghijklmn".into(), 2)));
    }

    #[test]
    fn the_line_is_found_after_the_screen_moved() {
        let mut e = prompt(40, "ls");
        e.feed(b"\x1b[2J\x1b[HPS E:\\> lsx");
        assert_eq!(line(&e), Some(("lsx".into(), 3)));
    }

    #[test]
    fn suggestions_and_a_right_prompt_are_not_typed() {
        assert_eq!(line(&prompt(40, "car\x1b[2;3mgo build\x1b[m\x1b[8D")), Some(("car".into(), 3)));
        assert_eq!(line(&prompt(40, "ls\x1b[s        12:30\x1b[u")), Some(("ls".into(), 2)));
    }

    #[test]
    fn other_things_on_the_screen_are_not_guessed_at() {
        assert_eq!(line(&prompt(40, "foreach {\r\n>> x")), None);
        let mut e = prompt(40, "");
        e.feed(b"\x1b[2J\x1b[Hmenu");
        assert_eq!(line(&e), None);
    }
}
