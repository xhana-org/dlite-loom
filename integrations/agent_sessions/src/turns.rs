//! Each prompt in an agent's own log and what it led to, in order: the answer's text as the model
//! wrote it (markdown) and the tool calls, so the chat can show a finished turn without reading
//! the terminal, and what a one-line summary ("Read 1 file", "Worked for 12s") stands for. Only
//! the logs' own structure is read: prompt lines, answer and call lines, call answers joined by
//! id, and the line that ends a turn. Nothing is taken from how the terminal drew them.

use super::*;

type Call = AgentCall<String>;
type Item = AgentItem<String>;
type Turn = AgentTurn<String, Vec<Item>>;

/// The most of a log read, from its end.
const LOG_BYTES: u64 = 64 << 20;
/// What a call shows of its input and answer.
const DETAIL_CHARS: usize = 2_000;
const OUTPUT_CHARS: usize = 4_000;
const OUTPUT_LINES: usize = 40;

/// Reads a log's turns, then on each later read only the lines appended since.
pub(super) struct Reader {
    line: fn(&Value, &mut Log),
    /// Where the next line starts.
    offset: u64,
    log: Log,
}

impl Reader {
    pub(super) fn new(agent: Agent) -> Self {
        let line = match agent {
            Agent::Claude => claude_line,
            Agent::Codex => codex_line,
            Agent::Antigravity => |_: &Value, _: &mut Log| {},
        };
        Self { line, offset: 0, log: Log::default() }
    }

    pub(super) fn read(&mut self, path: &Path) -> Option<Vec<Turn>> {
        let mut file = File::open(path).ok()?;
        let len = file.metadata().ok()?.len();
        if len < self.offset {
            // Rewritten from the start.
            self.offset = 0;
            self.log = Log::default();
        }
        let mut start = self.offset;
        let mut cut = false;
        if start == 0 && len > LOG_BYTES {
            start = len - LOG_BYTES;
            cut = true;
        }
        file.seek(SeekFrom::Start(start)).ok()?;
        let mut reader = BufReader::new(file);
        let mut buf = Vec::new();
        let mut at = start;
        // Starting inside the file, the first line is cut.
        if cut {
            at += reader.read_until(b'\n', &mut buf).ok()? as u64;
        }
        loop {
            buf.clear();
            let n = reader.read_until(b'\n', &mut buf).ok()?;
            // A line still being written is read again next time.
            if n == 0 || buf.last() != Some(&b'\n') {
                break;
            }
            at += n as u64;
            if let Ok(value) = serde_json::from_slice::<Value>(&buf) {
                (self.line)(&value, &mut self.log);
            }
        }
        self.offset = at;
        Some(self.log.turns.clone())
    }
}

/// Every turn in a log, read whole.
#[cfg(test)]
pub(super) fn read(agent: Agent, path: &Path) -> Option<Vec<Turn>> {
    Reader::new(agent).read(path)
}

#[derive(Default)]
struct Log {
    turns: Vec<Turn>,
    /// Where each call id is: (turn, item).
    calls: HashMap<String, (usize, usize)>,
}

impl Log {
    /// A new prompt ends the one before it.
    fn prompt(&mut self, text: String) {
        if let Some(last) = self.turns.last_mut() {
            last.done = true;
        }
        self.turns.push(Turn { prompt: text, items: Vec::new(), done: false });
    }
    /// The agent ended its turn.
    fn done(&mut self) {
        if let Some(last) = self.turns.last_mut() {
            last.done = true;
        }
    }
    /// Answer text and calls before the first prompt belong to no turn.
    fn text(&mut self, text: &str) {
        if text.trim().is_empty() {
            return;
        }
        if let Some(turn) = self.turns.last_mut() {
            turn.items.push(Item::Text(text.to_owned()));
        }
    }
    fn call(&mut self, id: Option<&str>, name: String, detail: String) {
        let index = self.turns.len().wrapping_sub(1);
        let Some(turn) = self.turns.last_mut() else { return };
        if let Some(id) = id {
            self.calls.insert(id.to_owned(), (index, turn.items.len()));
        }
        turn.items.push(Item::Call(Call { name, detail: cut(&detail, DETAIL_CHARS, usize::MAX), output: None }));
    }
    fn output(&mut self, id: &str, text: String) {
        if let Some(&(turn, item)) = self.calls.get(id)
            && let Some(Item::Call(call)) = self.turns[turn].items.get_mut(item)
        {
            call.output = Some(cut(&text, OUTPUT_CHARS, OUTPUT_LINES));
        }
    }
}

/// Claude Code: a user line whose content is text is a prompt; `text` and `tool_use` items on
/// assistant lines are the answer and its calls; `tool_result` items on user lines answer calls
/// by id. An assistant line that stops with `end_turn`, or the `turn_duration` line the CLI
/// writes after a turn, ends it. Subagents write to the same file (`isSidechain`) and meta lines
/// are the CLI's own.
fn claude_line(line: &Value, log: &mut Log) {
    if line["isSidechain"] == true {
        return;
    }
    let content = &line["message"]["content"];
    match line["type"].as_str() {
        Some("user") => {
            if let Some(text) = content.as_str() {
                if line["isMeta"] != true {
                    log.prompt(text.to_owned());
                }
                return;
            }
            let items = content.as_array().map(Vec::as_slice).unwrap_or_default();
            let mut prompt = Vec::new();
            for item in items {
                match item["type"].as_str() {
                    Some("tool_result") => {
                        if let Some(id) = item["tool_use_id"].as_str() {
                            log.output(id, texts(&item["content"]));
                        }
                    }
                    Some("text") => prompt.extend(item["text"].as_str()),
                    _ => {}
                }
            }
            if !prompt.is_empty() && line["isMeta"] != true && !items.iter().any(|i| i["type"] == "tool_result") {
                log.prompt(prompt.join("\n"));
            }
        }
        Some("assistant") => {
            for item in content.as_array().map(Vec::as_slice).unwrap_or_default() {
                match item["type"].as_str() {
                    Some("text") => log.text(item["text"].as_str().unwrap_or_default()),
                    Some("tool_use") => log.call(item["id"].as_str(), name(&item["name"]), fields(&item["input"])),
                    _ => {}
                }
            }
            if line["message"]["stop_reason"] == "end_turn" {
                log.done();
            }
        }
        Some("system") if line["subtype"] == "turn_duration" => log.done(),
        _ => {}
    }
}

/// Codex: `user_message` events are prompts; assistant `message` response items are the answer
/// (their `output_text` parts), response items of a `…_call` type are calls and `…_call_output`
/// items answer them by `call_id`; a `task_complete` or `turn_aborted` event ends the turn.
fn codex_line(line: &Value, log: &mut Log) {
    let payload = &line["payload"];
    let kind = payload["type"].as_str().unwrap_or_default();
    match line["type"].as_str() {
        Some("event_msg") if kind == "user_message" => {
            if let Some(text) = payload["message"].as_str() {
                log.prompt(text.to_owned());
            }
        }
        Some("event_msg") if matches!(kind, "task_complete" | "turn_aborted") => log.done(),
        Some("response_item") if kind == "message" && payload["role"] == "assistant" => {
            let parts = payload["content"].as_array().map(Vec::as_slice).unwrap_or_default();
            let text: Vec<&str> = parts.iter().filter(|p| p["type"] == "output_text").filter_map(|p| p["text"].as_str()).collect();
            log.text(&text.join(""));
        }
        Some("response_item") if kind.ends_with("_call_output") => {
            if let Some(id) = payload["call_id"].as_str() {
                log.output(id, output(&payload["output"]));
            }
        }
        Some("response_item") if kind.ends_with("_call") => {
            let name = payload["name"].as_str().map_or_else(|| kind.trim_end_matches("_call").to_owned(), str::to_owned);
            let input = [&payload["arguments"], &payload["input"], &payload["action"]]
                .into_iter()
                .find(|v| !v.is_null())
                .map(fields)
                .unwrap_or_default();
            log.call(payload["call_id"].as_str(), name, input);
        }
        _ => {}
    }
}

fn name(value: &Value) -> String {
    value.as_str().unwrap_or("?").to_owned()
}

/// A call's input as `key: value` lines; a string holding a JSON object is read as one.
fn fields(value: &Value) -> String {
    let parsed;
    let value = match value.as_str().map(serde_json::from_str::<Value>) {
        Some(Ok(object @ Value::Object(_))) => {
            parsed = object;
            &parsed
        }
        _ => value,
    };
    match value {
        Value::Object(map) => map
            .iter()
            .map(|(key, v)| match v {
                Value::String(s) => format!("{key}: {s}"),
                other => format!("{key}: {other}"),
            })
            .collect::<Vec<_>>()
            .join("\n"),
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        other => other.to_string(),
    }
}

/// A tool result's text: a string, or the text items of a list.
fn texts(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().filter_map(|i| i["text"].as_str()).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// A call output: text, or a JSON object whose `output` is the text.
fn output(value: &Value) -> String {
    let text = texts(value);
    match serde_json::from_str::<Value>(&text) {
        Ok(Value::Object(map)) if map.get("output").is_some_and(Value::is_string) => map["output"].as_str().unwrap().to_owned(),
        _ => text,
    }
}

/// At most `lines` lines and `chars` characters, marked when cut.
fn cut(text: &str, chars: usize, lines: usize) -> String {
    let text = text.trim_end();
    let mut end = text.len();
    if let Some((at, _)) = text.match_indices('\n').nth(lines.saturating_sub(1)) {
        end = at;
    }
    if let Some((at, _)) = text.char_indices().nth(chars) {
        end = end.min(at);
    }
    if end < text.len() { format!("{}\n…", &text[..end]) } else { text.to_owned() }
}
