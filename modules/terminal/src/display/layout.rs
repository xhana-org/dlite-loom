use super::{Frame, Row};

pub(super) struct Line {
    pub text: String,
    pub indent: usize,
    pub width: usize,
    pub rule: bool,
}

impl Line {
    pub fn read(row: &Row) -> Self {
        let text: String = row.runs.iter().map(|r| r.text.as_str()).collect();
        let indent = text.len() - text.trim_start_matches(' ').len();
        let width = row
            .runs
            .iter()
            .map(|r| r.width)
            .sum::<usize>()
            // Count trailing blanks in cells, not bytes: a no-break space (which Claude Code
            // puts after its composer mark) is two bytes but one cell.
            .saturating_sub(text.chars().rev().take_while(|c| c.is_whitespace()).count());
        let mut chars = text.trim().chars();
        let rule = chars.next().is_some_and(|c| {
            !c.is_alphanumeric() && width >= indent + 8 && chars.all(|other| other == c)
        });
        Self {
            text,
            indent,
            width,
            rule,
        }
    }
}

/// Spacing that only lines up on a character grid: runs of spaces inside the text, or
/// box-drawing and block cells.
pub(super) fn aligned(text: &str) -> bool {
    let text = text.trim();
    text.contains("  ") || text.contains(|c| ('\u{2500}'..='\u{259f}').contains(&c))
}

// Compare offsets from the editor, since scrollback can grow between frames.
pub(super) fn pinned(rows: &[Row], i: usize, editor: usize, previous: Option<&Frame>) -> bool {
    let Some(frame) = previous else { return false };
    let Some(anchor) = frame.blocks.iter().rfind(|b| b.kind == "prompt") else {
        return false;
    };
    let Some(j) = anchor.start.checked_sub(editor - i) else {
        return false;
    };
    if frame.rows[j] != rows[i] {
        return false;
    }
    if frame
        .blocks
        .iter()
        .any(|b| b.kind == "status" && b.start <= j && j < b.end)
    {
        return true;
    }
    // A stationary row while the text just above it scrolls up.
    i >= 2
        && j >= 2
        && rows[i - 2].runs.iter().any(|r| !r.text.trim().is_empty())
        && rows[i - 2] == frame.rows[j - 1]
        && rows[i - 2] != frame.rows[j - 2]
}
