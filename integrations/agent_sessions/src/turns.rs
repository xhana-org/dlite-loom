//! Each prompt in an agent's own log and the tool calls it led to, so the chat can show what a
//! one-line summary ("Read 1 file", "Worked for 12s") stands for. Only the logs' own structure is
//! read: prompt lines, call lines and their answers joined by id. Nothing is taken from how the
//! terminal drew them.

use super::*;

type Call = AgentCall<String>;
type Turn = AgentTurn<String, Vec<Call>>;

/// The most of a log read, from its end.
const LOG_BYTES: u64 = 64 << 20;
/// What a call shows of its input and answer.
const DETAIL_CHARS: usize = 2_000;
const OUTPUT_CHARS: usize = 4_000;
const OUTPUT_LINES: usize = 40;

pub(super) fn read(agent: Agent, path: &Path) -> Option<Vec<Turn>> {
    let line = match agent {
        Agent::Claude => claude_line,
        Agent::Codex => codex_line,
        Agent::Antigravity => return None,
    };
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let start = len.saturating_sub(LOG_BYTES);
    file.seek(SeekFrom::Start(start)).ok()?;
    let mut reader = BufReader::new(file);
    let mut log = Log::default();
    let mut buf = Vec::new();
    // Starting inside the file, the first line is cut.
    if start > 0 {
        reader.read_until(b'\n', &mut buf).ok()?;
    }
    loop {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                if let Ok(value) = serde_json::from_slice::<Value>(&buf) {
                    line(&value, &mut log);
                }
            }
        }
    }
    Some(log.turns)
}

#[derive(Default)]
struct Log {
    model: Option<String>,
    turns: Vec<Turn>,
    /// Where each call id is: (turn, call).
    calls: HashMap<String, (usize, usize)>,
}

impl Log {
    fn prompt(&mut self, text: String) {
        self.turns.push(Turn { prompt: text, response_model: None, calls: Vec::new() });
    }
    fn answered(&mut self, model: Option<String>) {
        if let Some(turn) = self.turns.last_mut() {
            turn.response_model = model;
        }
    }
    /// Calls before the first prompt belong to no turn.
    fn call(&mut self, id: Option<&str>, name: String, detail: String) {
        let index = self.turns.len().wrapping_sub(1);
        let Some(turn) = self.turns.last_mut() else { return };
        if let Some(id) = id {
            self.calls.insert(id.to_owned(), (index, turn.calls.len()));
        }
        turn.calls.push(Call { name, detail: cut(&detail, DETAIL_CHARS, usize::MAX), output: None });
    }
    fn output(&mut self, id: &str, text: String) {
        if let Some(&(turn, call)) = self.calls.get(id) {
            self.turns[turn].calls[call].output = Some(cut(&text, OUTPUT_CHARS, OUTPUT_LINES));
        }
    }
}

/// Claude Code: a user line whose content is text is a prompt; `tool_use` items on assistant
/// lines are calls; `tool_result` items on user lines answer them by id. Subagents write to the
/// same file (`isSidechain`) and meta lines are the CLI's own.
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
            if line["isApiErrorMessage"] != true && line["error"].is_null()
                && content.as_array().is_some_and(|items| items.iter().any(|item|
                    item["type"] == "tool_use" || item["text"].as_str().is_some_and(|s| !s.trim().is_empty())))
            {
                log.answered(text(&line["message"]["model"]).filter(|m| !m.starts_with('<')));
            }
            for item in content.as_array().map(Vec::as_slice).unwrap_or_default() {
                if item["type"] == "tool_use" {
                    log.call(item["id"].as_str(), name(&item["name"]), fields(&item["input"]));
                }
            }
        }
        _ => {}
    }
}

/// Codex: `user_message` events are prompts; response items of a `…_call` type are calls and
/// `…_call_output` items answer them by `call_id`.
fn codex_line(line: &Value, log: &mut Log) {
    let payload = &line["payload"];
    let kind = payload["type"].as_str().unwrap_or_default();
    match line["type"].as_str() {
        Some("turn_context") => log.model = text(&payload["model"]),
        Some("response_item") if kind == "message" && payload["role"] == "assistant"
            && payload["content"].as_array().is_some_and(|items| items.iter().any(|i|
                i["text"].as_str().is_some_and(|s| !s.trim().is_empty()))) => {
            log.answered(log.model.clone());
        }
        Some("event_msg") if kind == "agent_message" && payload["message"].as_str().is_some_and(|s| !s.trim().is_empty()) => {
            log.answered(log.model.clone());
        }
        Some("event_msg") if kind == "user_message" => {
            if let Some(text) = payload["message"].as_str() {
                log.prompt(text.to_owned());
            }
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
