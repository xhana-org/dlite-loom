use super::Row;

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
