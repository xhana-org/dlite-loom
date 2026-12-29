//! Shell integration marks (OSC 133 prompt marks, OSC 7 working directory).
//!
//! alacritty_terminal's parser drops both sequences, so they are taken out of the byte
//! stream before it. The shell reports where its prompt and the user's command are, and
//! nothing has to guess that from the prompt's text.

const LIMIT: usize = 4096;

#[derive(Debug, PartialEq)]
pub(crate) enum Mark {
    /// OSC 133;A: the shell starts drawing a prompt.
    Prompt,
    /// OSC 133;B: the prompt is drawn and the user's command starts at the cursor.
    Input,
    /// OSC 133;C: a command runs.
    Command,
    /// OSC 133;D: it finished, `failed` with an exit status other than 0.
    Done { failed: bool },
    /// OSC 7: the shell's working directory.
    Directory(String),
}

#[derive(Debug, PartialEq)]
pub(crate) enum Piece<'a> {
    Output(&'a [u8]),
    Mark(Mark),
}

#[derive(Default)]
pub(crate) struct Scanner {
    carry: Vec<u8>,
}

impl Scanner {
    /// Hands the output between marks and the marks themselves to `out`, in order. An
    /// unfinished mark at the end waits for the next chunk.
    pub fn scan(&mut self, bytes: &[u8], mut out: impl FnMut(Piece)) {
        let joined;
        let mut rest = if self.carry.is_empty() {
            bytes
        } else {
            self.carry.extend_from_slice(bytes);
            joined = std::mem::take(&mut self.carry);
            &joined[..]
        };
        while let Some(at) = rest.windows(2).position(|w| w == b"\x1b]") {
            let body = &rest[at + 2..];
            let known = [&b"133;"[..], b"7;"];
            if known.iter().any(|p| body.len() < p.len() && p.starts_with(body)) {
                // Too short to tell whether this is a mark.
                out(Piece::Output(&rest[..at]));
                self.carry = rest[at..].to_vec();
                return;
            }
            if !known.iter().any(|p| body.starts_with(p)) {
                out(Piece::Output(&rest[..at + 2]));
                rest = &rest[at + 2..];
                continue;
            }
            let end = body
                .iter()
                .enumerate()
                .find_map(|(i, &b)| match b {
                    0x07 => Some((i, 1)),
                    0x1b if body.get(i + 1) == Some(&b'\\') => Some((i, 2)),
                    _ => None,
                });
            let Some((len, terminator)) = end else {
                if body.len() < LIMIT {
                    out(Piece::Output(&rest[..at]));
                    self.carry = rest[at..].to_vec();
                    return;
                }
                out(Piece::Output(&rest[..at + 2]));
                rest = &rest[at + 2..];
                continue;
            };
            out(Piece::Output(&rest[..at]));
            if let Some(mark) = parse(&body[..len]) {
                out(Piece::Mark(mark));
            }
            rest = &body[len + terminator..];
        }
        // A lone ESC at the end may start the next mark.
        if rest.last() == Some(&0x1b) {
            out(Piece::Output(&rest[..rest.len() - 1]));
            self.carry = vec![0x1b];
        } else {
            out(Piece::Output(rest));
        }
    }
}

fn parse(body: &[u8]) -> Option<Mark> {
    let text = std::str::from_utf8(body).ok()?;
    if let Some(kind) = text.strip_prefix("133;") {
        let mut parts = kind.split(';');
        return match parts.next()? {
            "A" => Some(Mark::Prompt),
            "B" => Some(Mark::Input),
            "C" => Some(Mark::Command),
            "D" => Some(Mark::Done { failed: parts.next().and_then(|code| code.parse::<i64>().ok()).is_some_and(|code| code != 0) }),
            _ => None,
        };
    }
    let uri = text.strip_prefix("7;")?.strip_prefix("file://")?;
    let path = &uri[uri.find('/')?..];
    let path = decode(path)?;
    // file://host/C:/Users -> C:/Users
    let path = match path.as_bytes() {
        [b'/', drive, b':', ..] if drive.is_ascii_alphabetic() => path[1..].to_owned(),
        _ => path,
    };
    (!path.is_empty() && path.len() < LIMIT && !path.chars().any(char::is_control))
        .then_some(Mark::Directory(path))
}

fn decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = std::str::from_utf8(bytes.get(i + 1..i + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// What the shell's marks say right now.
#[derive(Default)]
pub(crate) struct ShellState {
    /// The shell has sent a prompt mark in this session, so its marks can be trusted.
    pub seen: bool,
    /// A prompt is drawn and no command was entered since.
    pub at_prompt: bool,
    /// The last command finished with an error.
    pub failed: bool,
    /// Where the command line starts on the prompt drawn last.
    pub line: Option<crate::command_line::Start>,
    /// Optimistic command line tracked from inputs since the prompt; None when only the shell knows.
    pub typed: Option<crate::command_line::CommandLine>,
    pub directory: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(chunks: &[&[u8]]) -> (Vec<u8>, Vec<Mark>) {
        let mut scanner = Scanner::default();
        let (mut output, mut marks) = (Vec::new(), Vec::new());
        for chunk in chunks {
            scanner.scan(chunk, |piece| match piece {
                Piece::Output(bytes) => output.extend_from_slice(bytes),
                Piece::Mark(mark) => marks.push(mark),
            });
        }
        (output, marks)
    }

    #[test]
    fn marks_leave_the_stream_and_other_sequences_stay() {
        let (output, marks) = run(&[
            b"\x1b]133;D;0\x07\x1b]133;A\x07\x1b]7;file://host/home/me%20x\x1b\\$ \x1b]133;B\x07",
            b"ls\r\n\x1b]0;title\x07\x1b]8;;https://a\x1b\\a\x1b]8;;\x1b\\",
        ]);
        assert_eq!(
            output,
            b"$ ls\r\n\x1b]0;title\x07\x1b]8;;https://a\x1b\\a\x1b]8;;\x1b\\"
        );
        assert_eq!(
            marks,
            [
                Mark::Done { failed: false },
                Mark::Prompt,
                Mark::Directory("/home/me x".into()),
                Mark::Input
            ]
        );
    }

    #[test]
    fn a_mark_split_across_reads_is_joined() {
        let whole: &[u8] = b"out\x1b]7;file://PC/C:/Users/me\x07PS> \x1b]133;B\x07";
        for cut in 1..whole.len() {
            let (output, marks) = run(&[&whole[..cut], &whole[cut..]]);
            assert_eq!(output, b"outPS> ", "cut at {cut}");
            assert_eq!(
                marks,
                [Mark::Directory("C:/Users/me".into()), Mark::Input],
                "cut at {cut}"
            );
        }
    }

    #[test]
    fn an_unterminated_mark_gives_up_at_the_limit() {
        let mut long = b"\x1b]7;file://h/".to_vec();
        long.extend(std::iter::repeat_n(b'a', LIMIT + 10));
        let (output, marks) = run(&[&long]);
        assert!(marks.is_empty());
        assert_eq!(output, long);
    }
}
