use super::Row;
use regex::Regex;
use std::sync::LazyLock;
use unicode_width::UnicodeWidthChar;

static PATH: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
    r#"(?i)https?://[^\s<>"']+|(?:file|vscode)://[^\s<>"']+|"#,
    r#"["'\x60](?P<quoted>[^"'\x60\r\n<>]+\.[a-z][a-z0-9]{0,11}(?::\d+(?::\d+)?|#L\d+(?:C\d+)?)?)["'\x60]|"#,
    r#"(?:[a-z]:[\\/]|[.~]?[\\/])?(?:[\w.@+~-]+[\\/])*[\w.@+~-]+\."#,
    r#"(?:tsx?|jsx?|mjs|cjs|rs|go|py|rb|java|kt|cpp|cc|c|h|hpp|cs|swift|vue|svelte|html|css|scss|sql|xml|md|txt|jsonc?|ya?ml|toml|lock|sh|ps1|log|dart|php|lua|bat|ini|cfg)\b"#,
    r#"(?::\d+(?::\d+)?|#L\d+(?:C\d+)?|\(\d+(?:,\d+)?\))?"#
)).unwrap()
});

fn target(raw: &str, cwd: &str) -> Option<String> {
    if raw.is_empty() || raw.len() > 4096 || raw.chars().any(char::is_control) {
        return None;
    }
    if raw.contains("://") {
        return ["https://", "http://", "file://", "vscode://file/"]
            .iter()
            .any(|prefix| raw.starts_with(prefix))
            .then(|| raw.to_owned());
    }
    if raw.contains(':')
        && raw.split_once(':').is_some_and(|(scheme, rest)| {
            scheme.len() > 1 && !rest.starts_with(|c: char| c.is_ascii_digit())
        })
    {
        return None;
    }
    if cwd.is_empty() || raw.starts_with(['/', '\\', '~']) || raw.as_bytes().get(1) == Some(&b':') {
        Some(raw.to_owned())
    } else {
        Some(format!("{}/{raw}", cwd.trim_end_matches(['\\', '/'])))
    }
}

/// The directory relative links resolve against.
#[derive(Default)]
pub(crate) struct Directory {
    pub path: String,
    /// The shell reports it (OSC 7), so prompt text is not read for it.
    pub from_shell: bool,
}

pub(super) fn annotate(rows: &mut [Row], directory: &mut Directory) {
    let from_shell = directory.from_shell;
    let cwd = &mut directory.path;
    let mut start = 0;
    for i in 0..rows.len() {
        if rows[i].wrap && i + 1 < rows.len() {
            continue;
        }
        let group = &mut rows[start..=i];
        start = i + 1;
        let line: String = group
            .iter()
            .flat_map(|r| &r.runs)
            .map(|r| r.text.as_str())
            .collect();
        // Without shell marks, a PowerShell prompt is the only hint of the directory.
        if !from_shell
            && let Some((dir, _)) = line
                .trim_start()
                .strip_prefix("PS ")
                .and_then(|s| s.split_once('>'))
            && (dir.as_bytes().get(1) == Some(&b':') || dir.starts_with('/'))
        {
            if dir.len() < 4096 {
                dir.clone_into(cwd);
            }
        }
        let mut matches = PATH
            .captures_iter(&line)
            .filter_map(|caps| {
                let hit = caps.name("quoted").unwrap_or_else(|| caps.get(0).unwrap());
                let raw = hit
                    .as_str()
                    .trim_end_matches(['.', ',', ';', '!', '》', '】', ']', '\x60']);
                let raw = if raw.ends_with(')') && !raw.contains('(') {
                    &raw[..raw.len() - 1]
                } else {
                    raw
                };
                Some((hit.start(), hit.start() + raw.len(), target(raw, cwd)?))
            })
            .peekable();
        let mut offset = 0;
        for row in group {
            if matches.peek().is_none() && row.runs.iter().all(|r| r.link.is_none()) {
                continue;
            }
            let mut output = Vec::new();
            for mut run in std::mem::take(&mut row.runs) {
                let end = offset + run.text.len();
                if let Some(uri) = run.link.take() {
                    run.link = target(&uri, cwd);
                    output.push(run);
                    offset = end;
                    continue;
                }
                let base = offset;
                while offset < end {
                    while matches.peek().is_some_and(|(_, to, _)| *to <= offset) {
                        matches.next();
                    }
                    let (stop, link) = match matches.peek() {
                        Some((from, _, _)) if *from > offset => (end.min(*from), None),
                        Some((_, to, url)) => (end.min(*to), Some(url.clone())),
                        None => (end, None),
                    };
                    if offset == base && stop == end {
                        run.link = link;
                        output.push(run);
                        offset = end;
                        break;
                    }
                    let text = &run.text[offset - base..stop - base];
                    let width = if stop == end {
                        run.width
                    } else {
                        text.chars()
                            .filter_map(UnicodeWidthChar::width)
                            .sum::<usize>()
                            .min(run.width)
                    };
                    output.push(super::Run {
                        text: text.to_owned(),
                        width,
                        link,
                        fg: run.fg.clone(),
                        bg: run.bg.clone(),
                        style: run.style,
                    });
                    run.width -= width;
                    offset = stop;
                }
            }
            row.runs = output;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Replies, Size};
    use alacritty_terminal::{Term, term::Config, vte::ansi::Processor};
    use std::sync::{Arc, Mutex, mpsc::sync_channel};
    #[test]
    fn links_across_styles_and_wraps() {
        let (tx, _) = sync_channel(8);
        let size = Size(24, 8);
        let mut term = Term::new(
            Config::default(),
            &size,
            Replies {
                tx,
                size: Arc::new(Mutex::new(size)),
            },
        );
        let mut parser: Processor = Processor::new();
        parser.advance(&mut term,b"PS E:\\repo> test\r\nat src/terminal/\x1b[31mmain.rs:42:3\x1b[0m ok\r\n\x1b]8;;file:///E:/a.rs#L8\x1b\\source\x1b]8;;\x1b\\");
        let mut cwd = Directory::default();
        let frame = super::super::Frame::capture_in(&term, false, None, &[], &mut cwd);
        let runs: Vec<_> = frame.rows.iter().flat_map(|row| &row.runs).collect();
        let linked: String = runs
            .iter()
            .filter(|r| r.link.as_deref() == Some("E:\\repo/src/terminal/main.rs:42:3"))
            .map(|r| r.text.as_str())
            .collect();
        assert_eq!(linked, "src/terminal/main.rs:42:3");
        assert!(
            runs.iter()
                .any(|r| r.text == "source" && r.link.as_deref() == Some("file:///E:/a.rs#L8"))
        );
        parser.advance(&mut term, b"\x1b[?1049h\x1b[Hsrc/lib.rs:7");
        let alt = super::super::Frame::capture_in(&term, false, None, &[], &mut cwd);
        assert!(alt.has_link("E:\\repo/src/lib.rs:7"));
        assert!(target("javascript:alert(1)", "").is_none());
    }
}
