use super::{Block, Frame, Row, chat::Activity, layout::Line};
use crate::patterns::patterns;
use loom_contract::Agent;
fn rule(line: &Line) -> bool {
    line.rule && line.width >= 24 && line.text.trim().starts_with('─')
}

pub(super) fn choice(lines: &[Line], i: usize) -> bool {
    let text = lines[i].text.trim_start();
    let Some(tail) = patterns().input_tail(text) else {
        return false;
    };
    let tail = tail.trim_start();
    !tail.is_empty()
        && (patterns().options.is_match(tail)
            || lines[i.saturating_sub(2)..(i + 6).min(lines.len())]
                .iter()
                .any(|row| patterns().navigation.is_match(&row.text)))
}

// Only paired, matching horizontal edges immediately around the live composer.
// Keep the original row numbers for cursor tracking, selection and links.
pub(super) fn borders(lines: &[Line], cursor: usize, echoes: &[usize]) -> Option<(usize, usize)> {
    let n = lines.len();
    for i in (1..n.saturating_sub(1)).rev() {
        let text = lines[i].text.trim();
        if echoes[i] != 0 || patterns().input_tail(text).is_none() || choice(lines, i) {
            continue;
        }
        // A long draft goes on over indented rows of the TUI's own under the first one.
        let mut last = i;
        while last + 1 < n
            && last - i < 64
            && lines[last + 1].width > 0
            && lines[last + 1].indent > 0
            && !rule(&lines[last + 1])
            && echoes[last + 1] == 0
        {
            last += 1;
        }
        // A TUI that hides the terminal cursor draws its own; its composer is the bottom one,
        // whether it is empty or holds a draft typed in the terminal view.
        if !(i..=last).contains(&cursor)
            && !(cursor == usize::MAX
                && lines[last + 1..].iter().filter(|l| l.width > 0).count() <= 4
                && !lines[last + 1..]
                    .iter()
                    .any(|l| patterns().input_tail(l.text.trim_start()).is_some()))
        {
            continue;
        }
        let top = (i.saturating_sub(2)..i)
            .rev()
            .find(|&j| lines[j].width != 0)?;
        let bottom = (last + 1..(last + 3).min(n)).find(|&j| lines[j].width != 0)?;
        let (a, b) = (&lines[top], &lines[bottom]);
        if rule(a)
            && rule(b)
            && a.indent == b.indent
            && a.width.abs_diff(b.width) <= 1
            && echoes[top] == 0
            && echoes[bottom] == 0
        {
            return Some((top, bottom));
        }
    }
    None
}

use crate::Input;
use std::{
    hash::{DefaultHasher, Hash, Hasher},
    time::{Duration, Instant},
};

fn text(row: &Row) -> String {
    row.runs.iter().map(|r| r.text.as_str()).collect()
}

fn last_content(frame: &Frame) -> usize {
    frame
        .rows
        .iter()
        .rposition(|r| r.runs.iter().any(|run| !run.text.trim().is_empty()))
        .map_or(0, |i| i + 1)
}

fn hash(s: &str) -> u64 {
    let mut h = DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}

fn navigation_changed(previous: &Frame, frame: &Frame) -> bool {
    if previous
        .cursor
        .zip(frame.cursor)
        .is_some_and(|(a, b)| a.0 != b.0)
    {
        return true;
    }
    let mut restyled = 0;
    for (a, b) in previous.rows.iter().zip(&frame.rows) {
        if a == b {
            continue;
        }
        let before = text(a);
        let after = text(b);
        let selected = |s: &str| patterns().is_selected(s.trim_start());
        if selected(&before) != selected(&after) {
            return true;
        }
        if before == after && !before.trim().is_empty() {
            restyled += 1;
        }
    }
    restyled >= 2
}

fn launcher(command: &str) -> bool {
    Agent::from_command(command).is_some()
}

/// What the shell's own marks say when Enter is pressed. `None` means the shell sends no
/// marks, and the prompt's text is all there is to go on.
pub(crate) struct ShellView {
    pub at_prompt: bool,
    pub command: Option<String>,
}

#[derive(Default)]
pub(crate) struct Startup {
    pub(crate) started: bool,
    menu: Option<(usize, usize, Option<u64>)>,
    dismissed: Option<u64>,
    arrow: Option<Instant>,
    /// Session line number (`Frame::first` + row) where the chat starts, until the first
    /// turn's echo shows where it really is.
    before: usize,
    /// The first submission of the conversation. Its echo is where the chat starts, wherever
    /// a redraw or a resize moves it.
    pub(crate) from_turn: Option<u64>,
    /// The agent the user started by typing its command, when this window did not start it.
    pub(crate) agent: Option<Agent>,
}

impl Startup {
    pub fn input(
        &mut self,
        input: &Input,
        screen: Option<&Frame>,
        shell: Option<&ShellView>,
        now: Instant,
    ) -> bool {
        let mut command = String::new();
        match input {
            Input::Key { key, .. } if matches!(key.as_str(), "ArrowUp" | "ArrowDown") => {
                self.arrow = Some(now);
                return false;
            }
            Input::Key { key, .. } if key == "Enter" || key == "Escape" => {
                if key == "Enter"
                    && let Some(view) = shell
                {
                    command = view.command.clone().unwrap_or_default();
                } else if key == "Enter"
                    && let Some(frame) = screen
                    && let Some((i, _)) = frame.cursor
                {
                    let line = text(&frame.rows[i]);
                    command = line
                        .rsplit_once('>')
                        .map_or(line.as_str(), |(_, s)| s)
                        .trim()
                        .to_owned();
                }
            }
            Input::Submit(value) => command = value.trim().to_owned(),
            Input::Text(value) if self.menu.is_some() && patterns().answers.is_match(value) => {}
            Input::Key { key, .. } if self.menu.is_some() && patterns().answers.is_match(key) => {}
            _ => return false,
        }
        self.arrow = None;
        if self.started {
            let at_prompt = match shell {
                Some(view) => view.at_prompt,
                None => screen
                    .and_then(|f| f.cursor.map(|(i, _)| text(&f.rows[i])))
                    .is_some_and(|s| s.starts_with("PS ") || s.starts_with("$ ")),
            };
            if at_prompt && launcher(&command) {
                *self = Self { agent: Agent::from_command(&command), ..Self::default() };
                return true;
            }
            return false;
        }
        if let Some((_, _, key)) = self.menu.take() {
            self.dismissed = key;
            return true;
        }
        if self.dismissed.is_some() && patterns().answers.is_match(&command) {
            return false;
        }
        if command.is_empty() || launcher(&command) {
            if let Some(agent) = Agent::from_command(&command) {
                self.agent = Some(agent);
            }
            return false;
        }
        self.start(screen);
        true
    }

    pub fn start(&mut self, screen: Option<&Frame>) {
        self.started = true;
        if let Some(frame) = screen {
            self.before = frame.first
                + frame
                .blocks
                .iter()
                .rfind(|b| b.kind == "prompt")
                .map_or_else(
                    || {
                        frame
                            .cursor
                            .map_or_else(|| last_content(frame).saturating_sub(1), |c| c.0)
                    },
                    |b| b.start,
                );
        }
    }

    pub fn observe(&mut self, previous: Option<&Frame>, frame: &Frame, now: Instant) -> bool {
        if self.started {
            return false;
        }
        if frame.ended {
            return false;
        }
        let old = self.menu;
        let moved = self
            .arrow
            .is_some_and(|at| now.duration_since(at) < Duration::from_millis(800))
            && previous.is_some_and(|p| navigation_changed(p, frame));
        if moved {
            self.arrow = None
        }
        let end = last_content(frame);
        if end == 0 {
            return false;
        }
        let start = end.saturating_sub(32);
        let lines: Vec<_> = frame.rows[start..end].iter().map(text).collect();
        let notice = lines
            .iter()
            .rposition(|l| patterns().notices.is_match(l) || patterns().navigation.is_match(l));
        let mut options = lines
            .iter()
            .enumerate()
            .filter(|(_, l)| {
                patterns()
                    .options
                    .is_match(patterns().strip_marks(l))
            })
            .map(|(i, _)| i);
        let first = options.next();
        let list = first.filter(|_| options.next().is_some());
        let anchor = match (notice, list) {
            (Some(i), Some(j)) => Some(i.min(j)),
            (i, j) => i.or(j),
        };
        // A live composer below the notice means the agent is waiting for a prompt, not a
        // pick: an informational box above it (an update notice at launch) asks nothing.
        let composer = frame.blocks.iter().rfind(|b| b.kind == "prompt").map(|b| b.start);
        let anchor = anchor.filter(|&i| composer.is_none_or(|row| row < start + i));
        self.menu = if let Some(i) = anchor {
            // Only the question/choice identifies a menu. Surrounding rows are live.
            let key = hash(
                patterns().strip_marks(lines[i].trim()).trim(),
            );
            (moved || self.dismissed != Some(key)).then_some((
                start + i.saturating_sub(3),
                end,
                Some(key),
            ))
        } else {
            self.dismissed = None;
            if moved {
                Some((start.max(end.saturating_sub(10)), end, None))
            } else {
                old.filter(|&(from, _, key)| key.is_none() && from < end)
                    .map(|(from, _, key)| (from, end, key))
            }
        };
        old != self.menu || moved
    }

    /// A menu before the conversation (trust the folder, update) waits for the user's answer.
    pub fn asking(&self) -> bool {
        !self.started && self.menu.is_some()
    }

    /// Numbers the conversation's first submission once the chat has started; `turn` is the
    /// number the next submission gets.
    pub fn begin_at(&mut self, turn: u64) {
        if self.started && self.from_turn.is_none() {
            self.from_turn = Some(turn);
        }
    }

    /// The first chat row of a frame: the echo of the conversation's first submission, or the
    /// row the chat started at until that echo shows.
    pub fn output_start(&self, frame: &Frame) -> usize {
        if !self.started {
            return usize::MAX;
        }
        self.from_turn
            .and_then(|from| {
                frame
                    .blocks
                    .iter()
                    .find(|b| b.turn == Some(from))
            })
            .map_or_else(|| self.before.saturating_sub(frame.first), |b| b.start)
    }

    pub fn present(&self, frame: &mut Frame) {
        if frame.ended {
            return;
        }
        if !self.started {
            frame.blocks.clear();
            frame.activity = Activity {
                line: None,
                state: "idle",
                percent: None,
            };
            if let Some((start, end, _)) = self.menu.filter(|&(_, end, _)| end <= frame.rows.len())
            {
                frame.blocks.push(Block {
                    kind: "choice",
                    start,
                    end,
                    heading_end: end,
                    percent: None,
                    turn: None,
                    owner: None,
                    submission: None,
                });
                frame.activity.state = "choice";
            }
            return;
        }
        let before = self.output_start(frame);
        frame.blocks.retain_mut(|block| {
            if block.end <= before {
                return false;
            }
            block.start = block.start.max(before);
            block.heading_end = block.heading_end.max(block.start + 1);
            true
        });
    }
}

#[cfg(test)]
mod tests {
    use super::Startup;
    use crate::Input;
    use std::time::Instant;

    #[test]
    fn every_agent_launcher_keeps_the_startup_screen() {
        for command in ["claude", "codex", "agy", r"C:\bin\agy.cmd --resume"] {
            let mut gate = Startup::default();
            assert!(!gate.input(&Input::Submit(command.into()), None, None, Instant::now()));
            assert!(!gate.started, "{command}");
        }
        let mut gate = Startup::default();
        gate.input(&Input::Submit("hello".into()), None, None, Instant::now());
        assert!(gate.started);
    }
}
