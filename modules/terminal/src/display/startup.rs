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

fn hash(s: &str) -> u64 {
    let mut h = DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}

/// One record per active screen row, reclassified only when its text changes.
#[derive(Clone, Copy, Default)]
struct Signal {
    label: u64,
    option: bool,
    selected: bool,
    radio: Option<char>,
    binary: bool,
    notice: bool,
    navigation: bool,
}

impl Signal {
    fn read(row: &Row) -> Self {
        let joined;
        let line = match row.runs.as_slice() {
            [] => return Self::default(),
            [run] => run.text.as_str(),
            _ => { joined = text(row); &joined }
        };
        let line = line.trim_matches([' ', '│', '┃']);
        if line.is_empty() { return Self::default(); }
        let marks = patterns();
        let radio = line.chars().next().filter(|c| matches!(c, '◆'|'◇'|'◉'|'○'|'◯'|'●')
            || marks.radio.iter().any(|m| line.starts_with(m)));
        let label = marks.strip_marks(if let Some(c) = radio { &line[c.len_utf8()..] } else { line });
        let suffix = line.trim_end_matches([' ', ':', '?']);
        let binary = suffix.rsplit_once('/').is_some_and(|(left, right)| {
            let left = left.trim_end();
            let Some(before) = left.strip_suffix(['y','Y']) else { return false };
            let Some(after) = right.trim_start().strip_prefix(['n','N']) else { return false };
            matches!((before.chars().last(), after.trim()), (Some('['), "]") | (Some('('), ")"))
                || after.is_empty() && (before.is_empty() || before.trim_end().ends_with('?'))
        });
        Self {
            label: hash(label),
            option: marks.options.is_match(label),
            selected: marks.is_selected(line),
            radio, binary,
            notice: marks.notices.is_match(line),
            navigation: marks.navigation.is_match(line),
        }
    }

    fn pair(self, next: Self) -> bool {
        self.option && next.option || self.radio.is_some() && next.radio.is_some()
    }
}

#[derive(Clone, Copy, PartialEq)]
struct Control {
    start: usize,
    end: usize,
    key: u64,
    binary: bool,
}

impl Control {
    fn detect(lines: &[Signal], start: usize, moved: Option<usize>, launching: bool) -> Option<Self> {
        let edge = lines.last()?;
        let end = start + lines.len();
        if edge.binary {
            return Some(Self { start: end-1, end, key: edge.label, binary: true });
        }
        // A key hint can follow a list across a blank line. Alone it's just prose.
        let last = if edge.navigation {
            lines[..lines.len()-1].iter().rposition(|s| s.label != 0)?
        } else {
            lines.len()-1
        };
        let mut first = last;
        while first > 0 && lines[first-1].pair(lines[first]) { first -= 1; }
        let options = &lines[first..=last];
        let heading = lines[..first].iter().rposition(|s| s.label != 0).unwrap_or(first);
        let marked = options.len() >= 2 && (
            options.iter().filter(|s| s.selected).count() == 1
            || options.iter().any(|s| s.radio != options[0].radio && s.radio.is_some())
            || edge.navigation && options[0].option
            || launching && heading < first && lines[heading].notice && options[0].option
        );
        let (from, to) = if marked { (heading, last) } else {
            let i = moved?;
            (i.saturating_sub(1), i+1)
        };
        // Selection styles and glyphs change on navigation. The question and
        // labels identify a particular request even when the title is reused.
        let mut key = DefaultHasher::new();
        for line in &lines[from..=to] { line.label.hash(&mut key); }
        Some(Self { start: start+from, end, key: key.finish(), binary: false })
    }
}

fn marker_moved(i: usize, lines: &[Signal], prior: &[Row], launching: bool) -> Option<usize> {
    if lines.len() < 2 { return None; }
    for j in [i.wrapping_sub(1), i+1] {
        let Some(row) = prior.get(j) else { continue };
        let old = Signal::read(row);
        if !old.selected { continue; }
        // A launch menu can replace the initial prompt. During a conversation
        // both labels must survive the move.
        if launching || lines.get(j).is_some_and(|s| !s.selected && s.label == old.label)
            && prior.get(i).is_some_and(|r| Signal::read(r).label == lines[i].label) {
            return Some(i.min(j).min(lines.len()-2));
        }
    }
    None
}

/// A direction key followed by a transfer of emphasis between unchanged labels
/// is observable even when the provider draws no printable selection marks.
fn emphasis(row: &Row) -> Option<(&str, &str, u16)> {
    row.runs.iter().find(|r| !r.text.trim().is_empty())
        .map(|r| (r.fg.as_str(), r.bg.as_str(), r.style))
}

fn changed_selection(before: [&Row; 2], after: [&Row; 2]) -> bool {
    let style = before.map(emphasis);
    style[0] != style[1] && after.map(emphasis) == [style[1], style[0]]
        && before.into_iter().zip(after).all(|(a,b)| {
            a.runs.iter().flat_map(|r| r.text.chars()).eq(b.runs.iter().flat_map(|r| r.text.chars()))
        })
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
    menu: Option<Control>,
    base: usize,
    signals: Vec<Signal>,
    dismissed: Option<Control>,
    arrow: Option<Instant>,
    /// The launch screen as the first submission was written over it. Only what it held
    /// stays hidden; everything painted since belongs to the conversation.
    before: Option<std::sync::Arc<super::chat::Before>>,
    /// Lower bound on submission ids belonging to this conversation.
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
        if let Some(control) = self.menu.take() {
            self.dismissed = Some(control);
            return true;
        }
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
        self.before = screen.map(|frame| std::sync::Arc::new(frame.before_send()));
    }

    pub fn observe(&mut self, previous: Option<&Frame>, frame: &Frame, now: Instant) -> bool {
        let old = self.menu;
        let navigating = self.arrow.is_some_and(|at| now.saturating_duration_since(at) < Duration::from_millis(800));
        // Only visible rows after the last input or editor can present a new control.
        let start = frame.blocks.iter().rev().take_while(|b| b.end > frame.history)
            .find(|b| b.turn.is_some() || b.kind == "prompt" &&
                (self.started || !(navigating || old.is_some()) ||
                    patterns().strip_marks(&text(&frame.rows[b.start])).trim().is_empty()))
            .map_or(frame.history, |b| b.end);
        let end = if frame.ended || frame.shell_prompt { start } else {
            frame.rows[start..].iter().rposition(|r| r.runs.iter().any(|s| !s.text.trim().is_empty()))
                .map_or(start, |i| start + i + 1)
        };
        let base = frame.first + start;
        // Keep the overlap when a line scrolls into history. Storage never
        // exceeds the PTY height and comparison uses the already held frame.
        let shift = base.checked_sub(self.base).unwrap_or(self.signals.len()).min(self.signals.len());
        let cached = self.signals.len() - shift;
        if shift > 0 { self.signals.rotate_left(shift); }
        self.base = base;
        self.signals.resize(end - start, Signal::default());
        let rows = &frame.rows[start..end];
        let prior = previous.and_then(|p| base.checked_sub(p.first).and_then(|i| p.rows.get(i..))).unwrap_or_default();
        let mut moved = None;
        let mut last_change = None;
        let mut new_selector = None;
        for (i, row) in rows.iter().enumerate() {
            if i < cached && prior.get(i).is_some_and(|r| r.runs == row.runs) { continue; }
            last_change = Some(start+i);
            let next = Signal::read(row);
            if navigating {
                if i > 0 && i < prior.len() &&
                    changed_selection([&prior[i-1], &prior[i]], [&rows[i-1], row]) {
                    moved = Some(i-1);
                }
                if next.selected && (i >= cached || !self.signals[i].selected) {
                    new_selector = Some(i);
                }
            }
            self.signals[i] = next;
        }
        let changed = cached != rows.len() || last_change.is_some();
        if changed || !navigating { self.arrow = None; }
        let lines = &self.signals;
        if let Some(i) = new_selector {
            moved = marker_moved(i, lines, prior, !self.started).or(moved);
        }
        let mut found = if !changed && shift == 0 && previous.is_some() {
            old.or(self.dismissed).filter(|c| c.end == end)
        } else {
            Control::detect(lines, start, moved, !self.started)
        };
        // Removing an editor can expose an earlier example. It isn't a newly
        // painted control if its cells predate the editor's disappearance.
        if old.is_none() && self.dismissed.is_none() && moved.is_none()
            && let Some(c) = found && let Some(p) = previous
            && let Some(from) = (frame.first+c.start).checked_sub(p.first)
            && p.rows.get(from..from+c.end-c.start) == Some(&frame.rows[c.start..c.end]) {
            found = None;
        }
        if found.map(|c| c.key) != self.dismissed.map(|c| c.key) { self.dismissed = None; }
        self.menu = found.filter(|_| self.dismissed.is_none());
        old != self.menu || self.menu.is_some_and(|c| last_change.is_some_and(|i| i >= c.start))
    }

    pub fn binary(&self) -> bool {
        self.menu.is_some_and(|c| c.binary)
    }

    pub fn awaiting_redraw(&self) -> bool {
        self.dismissed.is_some()
    }

    /// An active interaction waits for the user's answer, including during a turn.
    pub fn asking(&self) -> bool {
        self.menu.is_some()
    }

    /// Numbers the conversation's first submission once the chat has started; `turn` is the
    /// number the next submission gets.
    pub fn begin_at(&mut self, turn: u64) {
        if self.started && self.from_turn.is_none() {
            self.from_turn = Some(turn);
        }
    }

    fn first_echo(&self, frame: &Frame) -> Option<usize> {
        let first = self.from_turn?;
        frame.blocks.iter().find(|b| b.turn.is_some_and(|id| id >= first)).map(|b| b.start)
    }

    /// The first row painted since the conversation's first submission, from the write
    /// alone: an agent that renders, clips or repaints its echo still shows its reply.
    fn first_fresh(&self, frame: &Frame) -> Option<usize> {
        let fresh = self.before.as_deref()?.fresh(frame.first, &frame.rows);
        Some(frame.blocks.iter()
            .filter(|b| !matches!(b.kind, "gap" | "status"))
            .flat_map(|b| b.start..b.end)
            .find(|&i| fresh(i))
            .unwrap_or(frame.rows.len()))
    }

    pub fn present(&self, frame: &mut Frame) {
        if frame.ended {
            return;
        }
        if self.started {
            // Nothing above the conversation's first echo answers it; below that, the
            // echo decides nothing.
            let before = self.first_echo(frame).into_iter()
                .chain(self.first_fresh(frame))
                .min()
                .unwrap_or(0);
            let limit = self.menu.map_or(frame.rows.len(), |c| c.start);
            frame.blocks.retain_mut(|block| {
                if block.end <= before || block.start >= limit || before >= limit { return false; }
                block.start = block.start.max(before);
                block.end = block.end.min(limit);
                block.heading_end = block.heading_end.clamp(block.start + 1, block.end);
                true
            });
        } else {
            frame.blocks.clear();
            frame.activity = Activity { line: None, state: "idle", percent: None };
        }
        if let Some(Control { start, end, binary, .. }) = self.menu {
            frame.blocks.push(Block {
                kind: "choice", start, end, heading_end: end, percent: None,
                turn: None, owner: None, submission: None,
            });
            frame.binary_choice = binary;
            frame.activity = Activity { line: None, state: "choice", percent: None };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Startup;
    use crate::Input;
    use std::time::Instant;

    #[test]
    fn active_controls_are_distinct_from_prose_and_disappear_at_the_editor() {
        use crate::display::chat::tests::with_turns;
        let now = Instant::now();
        let mut gate = Startup::default();
        gate.start(None);
        gate.begin_at(0);
        for (rows, asking) in [
            (vec!["❯ request", "Approval required", "1. option", "2. option"], false),
            (vec!["❯ request", "터미널에서 항목을 선택하려면", "방향키를 사용합니다."], false),
            (vec!["❯ request", "Use the arrow keys to navigate"], false),
            (vec!["❯ request", "Do you want to run /tests?"], false),
            (vec!["❯ request", "Type [y/n] to decide"], false),
            (vec!["❯ request", "操作を続けますか (Y/n):"], true),
            (vec!["❯ request", "Mode", "◆ Always", "◇ Once", "◇ Never"], true),
            (vec!["❯ request", "● first paragraph", "● more text"], false),
            (vec!["❯ request", "Which file?", "→ 1. first", "  2. second"], true),
            (vec!["❯ request", "Which file?", "→ 1. first", "  2. second", "❯ "], false),
            (vec!["› request", "Allow write? [y/n]"], true),
            (vec!["› request", "What is your project name?", "› "], false),
            (vec!["› request", "업데이트 가능", "❯ 1. 지금", "  2. 다음"], true),
        ] {
            let mut frame = with_turns(&rows, &["request"]);
            gate.observe(None, &frame, now);
            gate.present(&mut frame);
            assert_eq!(gate.asking(), asking, "{rows:?}");
            assert_eq!(frame.activity.state == "choice", asking);
            assert_eq!(frame.blocks.iter().any(|b| b.kind == "choice"), asking);
        }
    }

    #[test]
    fn only_a_key_and_a_matching_highlight_transfer_identify_an_unmarked_list() {
        use crate::display::chat::tests::with_turns;
        let now = Instant::now();
        let key = Input::Key { key:"ArrowDown".into(), ctrl:false, alt:false, shift:false };
        let mut before = with_turns(&["Choose", "Alpha", "Beta"], &[]);
        let mut after = before.clone();
        before.rows[1].runs[0].style = 1;
        after.rows[2].runs[0].style = 1;
        let mut gate = Startup::default();
        gate.start(None);
        gate.observe(None, &before, now);
        assert!(!gate.observe(Some(&before), &after, now));
        gate.input(&key, Some(&after), None, now);
        assert!(!gate.observe(Some(&after), &after, now));
        assert!(gate.observe(Some(&after), &before, now));
        assert!(gate.asking());
        assert!(!gate.observe(Some(&before), &before, now));
        let redraw = with_turns(&["Choose", "Gamma", "Delta"], &[]);
        gate.input(&key, Some(&before), None, now);
        gate.observe(Some(&before), &redraw, now);
        assert!(!gate.asking());
    }

    #[test]
    fn old_examples_do_not_become_controls_when_the_editor_is_erased() {
        use crate::display::chat::tests::with_turns;
        let now = Instant::now();
        let mut gate = Startup::default();
        gate.start(None);
        let editor = with_turns(&["Example", "→ 1. Alpha", "  2. Beta", "❯ "], &[]);
        let erased = with_turns(&["Example", "→ 1. Alpha", "  2. Beta", ""], &[]);
        gate.observe(None, &editor, now);
        assert!(!gate.observe(Some(&editor), &erased, now));
        assert!(!gate.asking());
    }

    #[test]
    fn detection_is_bounded_by_the_active_screen_not_a_fixed_line_count() {
        use crate::display::chat::tests::with_turns;
        let mut rows = vec!["history"; 500];
        rows.extend(["Select", "◆ first"]);
        rows.extend(["◇ option"; 64]);
        let mut frame = with_turns(&rows, &[]);
        frame.history = 500;
        let mut gate = Startup::default();
        gate.start(None);
        gate.observe(None, &frame, Instant::now());
        assert_eq!(gate.signals.len(), 66);
        assert_eq!(gate.menu.unwrap().start, 500);
    }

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
