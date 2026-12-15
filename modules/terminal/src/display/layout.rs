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

/// Candidates for column layout. A single pair of spaces is common in prose.
pub(super) fn aligned(text: &str) -> bool {
    let text = text.trim();
    text.contains("  ") || text.contains(|c| ('\u{2500}'..='\u{259f}').contains(&c))
}

/// Keep explicit geometry and repeated column boundaries. Compare cell offsets so
/// that a wide glyph and two narrow glyphs occupy the same space.
pub(super) fn mark_columns(rows: &mut [Row]) {
    use unicode_width::UnicodeWidthStr;
    let mut previous = Vec::new();
    let mut current = Vec::new();
    for i in 0..rows.len() {
        current.clear();
        if rows[i].aligned {
            let text: String = rows[i].runs.iter().map(|r| r.text.as_str()).collect();
            rows[i].aligned = text.contains(|c| ('\u{2500}'..='\u{259f}').contains(&c));
            let mut rest = text.trim_end();
            let mut column = 0;
            while let Some((field, after)) = rest.split_once("  ") {
                column += field.width();
                let next = after.trim_start_matches(' ');
                let start = column + 2 + after.len() - next.len();
                if column > 0 {
                    current.push((column, start));
                }
                column = start;
                rest = next;
            }
            if current.iter().any(|&(end, start)| previous.iter().any(|&(e, s)| end == e || start == s)) {
                rows[i - 1].aligned = true;
                rows[i].aligned = true;
            }
        }
        std::mem::swap(&mut current, &mut previous);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::chat::tests::with_turns;

    #[test]
    fn repeated_columns_use_cells_and_isolated_spaces_reflow() {
        let mut frame = with_turns(&["Sentence.  Next sentence", "", "과일    수", "pear    7",
            "", "┌───┐", "└───┘", "plain"], &[]);
        mark_columns(&mut frame.rows);
        assert_eq!(frame.rows.iter().map(|r| r.aligned).collect::<Vec<_>>(),
            [false, false, true, true, false, true, true, false]);
    }
}
