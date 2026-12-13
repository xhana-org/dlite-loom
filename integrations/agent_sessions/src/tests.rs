use super::*;
use std::io::Write;

/// A fresh folder under the system temp dir, removed when dropped.
struct Scratch(PathBuf);
impl Scratch {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("agent_sessions-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
    fn write(&self, relative: &str, lines: &[&str]) -> PathBuf {
        let path = self.0.join(relative);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        let mut file = File::create(&path).unwrap();
        for line in lines {
            writeln!(file, "{line}").unwrap();
        }
        path
    }
}
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const SINCE: &str = "2026-12-12T20:00:00.000Z";

#[test]
fn codex_reads_the_last_turn_context_of_this_terminals_session() {
    let root = Scratch::new("codex");
    let since = parse_iso(SINCE).unwrap();
    let meta = |at: &str, cwd: &str| format!(r#"{{"timestamp":"{at}","type":"session_meta","payload":{{"id":"x","timestamp":"{at}","cwd":"{cwd}"}}}}"#);
    let turn = |at: &str, model: &str, effort: &str| format!(r#"{{"timestamp":"{at}","type":"turn_context","payload":{{"cwd":"/w","model":"{model}","effort":"{effort}"}}}}"#);
    // Another folder, an older session, and a later session in the same folder.
    root.write("2026/12/12/rollout-a.jsonl", &[&meta("2026-12-12T20:00:03Z", "/other")]);
    root.write("2026/12/12/rollout-b.jsonl", &[&meta("2026-12-12T19:00:00Z", "/w")]);
    root.write("2026/12/12/rollout-d.jsonl", &[&meta("2026-12-12T20:09:00Z", "/w/"), &turn("2026-12-12T20:09:01Z", "gpt-6-luna", "max")]);
    let mine = root.write("2026/12/12/rollout-c.jsonl", &[
        &meta("2026-12-12T20:00:02Z", "/w"),
        &turn("2026-12-12T20:00:05Z", "gpt-6.2-sol", "high"),
        r#"{"timestamp":"2026-12-12T20:00:06Z","type":"response_item","payload":{}}"#,
        &turn("2026-12-12T20:01:00.250Z", "gpt-6.3-astra", "low"),
        r#"{"timestamp":"2026-12-12T20:01:01Z","type":"event_msg","payload":{}}"#,
    ]);
    // File times are now, well after `since`.
    assert_eq!(codex_log(&root.0, Some("/w"), since), Some(mine.clone()));
    let run = last_line(&mine, 64, codex_turn).unwrap();
    assert_eq!((run.model.as_deref(), run.effort.as_deref()), (Some("gpt-6.3-astra"), Some("low")));
    assert_eq!(run.at_ms, parse_iso("2026-12-12T20:01:00.250Z").unwrap());
    assert_eq!(codex_log(&root.0, Some("/nowhere"), since), None);
}

#[test]
fn claude_reads_the_main_threads_model_and_no_effort() {
    let root = Scratch::new("claude");
    let since = parse_iso(SINCE).unwrap();
    let line = |kind: &str, at: &str, extra: &str| format!(r#"{{"type":"{kind}","timestamp":"{at}","cwd":"/w","sessionId":"s"{extra}}}"#);
    root.write("-other/old.jsonl", &[&line("user", "2026-12-12T18:00:00Z", "")]);
    let mine = root.write("-w/s.jsonl", &[
        r#"{"type":"file-history-snapshot","messageId":"m"}"#,
        &line("user", "2026-12-12T20:00:01Z", ""),
        &line("assistant", "2026-12-12T20:00:04Z", r#","message":{"model":"claude-sonnet-5-5"}"#),
        &line("assistant", "2026-12-12T20:00:05Z", r#","isSidechain":true,"message":{"model":"claude-haiku-5-5"}"#),
        &line("assistant", "2026-12-12T20:00:06Z", r#","message":{"model":"<synthetic>"}"#),
        &line("user", "2026-12-12T20:00:07Z", ""),
    ]);
    assert_eq!(claude_log(&root.0, Some("/w"), since), Some(mine.clone()));
    let run = last_line(&mine, 64, claude_turn).unwrap();
    assert_eq!((run.model.as_deref(), run.effort), (Some("claude-sonnet-5-5"), None));
    assert_eq!(claude_log(&root.0, Some("/other"), since), None);
}

#[test]
fn folders_compare_across_slashes_and_drive_forms() {
    assert!(same_directory("/home/me/repo/", "/home/me/repo"));
    assert!(same_directory("/C:/Users/me", r"C:\Users\me"));
    assert!(!same_directory("/home/me/repo", "/home/me/rep"));
    assert_eq!(cfg!(windows), same_directory(r"C:\Users\Me", "c:/users/me"));
}

#[test]
fn timestamps_keep_milliseconds_and_offsets() {
    assert_eq!(parse_iso("1970-01-01T00:00:01.5Z"), Some(1500));
    assert_eq!(parse_iso("1970-01-01T09:00:00+09:00"), Some(0));
    assert_eq!(parse_iso("1970-01-01T00:00:00.123456Z"), Some(123));
    assert_eq!(parse_iso("yesterday"), None);
}

#[test]
fn only_assistant_output_confirms_the_model_of_a_prompt() {
    let root = Scratch::new("answers");
    let path = root.write("s/claude.jsonl", &[
        r#"{"type":"user","message":{"content":"bad"}}"#,
        r#"{"type":"assistant","isApiErrorMessage":true,"message":{"model":"bad","content":[{"type":"text","text":"error"}]}}"#,
        r#"{"type":"user","message":{"content":"hello"}}"#,
        r#"{"type":"assistant","message":{"model":"next","content":[{"type":"text","text":"ok"}]}}"#,
    ]);
    let turns = turns::read(Agent::Claude, &path).unwrap();
    assert_eq!(turns[0].response_model, None);
    assert_eq!(turns[1].response_model.as_deref(), Some("next"));
    let path = root.write("s/codex.jsonl", &[
        r#"{"type":"turn_context","payload":{"model":"bad"}}"#,
        r#"{"type":"event_msg","payload":{"type":"user_message","message":"bad"}}"#,
        r#"{"type":"turn_context","payload":{"model":"next"}}"#,
        r#"{"type":"event_msg","payload":{"type":"user_message","message":"hello"}}"#,
        r#"{"type":"response_item","payload":{"type":"message","role":"assistant","content":[{"text":"ok"}]}}"#,
    ]);
    let turns = turns::read(Agent::Codex, &path).unwrap();
    assert_eq!(turns[0].response_model, None);
    assert_eq!(turns[1].response_model.as_deref(), Some("next"));
}

#[test]
fn claude_turns_join_each_call_to_its_result() {
    let root = Scratch::new("claude-turns");
    let path = root.write("-w/s.jsonl", &[
        r#"{"type":"user","message":{"role":"user","content":"첫 질문"}}"#,
        r#"{"type":"user","isMeta":true,"message":{"role":"user","content":"caveat"}}"#,
        r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Read","input":{"file_path":"/w/note.txt","limit":3}}]}}"#,
        r#"{"type":"assistant","isSidechain":true,"message":{"content":[{"type":"tool_use","id":"t9","name":"Grep","input":{}}]}}"#,
        r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"1\t사과\n2\t배"}]}}"#,
        r#"{"type":"assistant","message":{"content":[{"type":"text","text":"사과예요."},{"type":"tool_use","id":"t2","name":"Bash","input":{"command":"ls"}}]}}"#,
        r#"{"type":"user","message":{"content":[{"type":"text","text":"둘째"}]}}"#,
    ]);
    let turns = turns::read(Agent::Claude, &path).unwrap();
    assert_eq!(turns.iter().map(|t| t.prompt.as_str()).collect::<Vec<_>>(), ["첫 질문", "둘째"]);
    let calls = &turns[0].calls;
    assert_eq!(calls.len(), 2);
    assert_eq!((calls[0].name.as_str(), calls[0].detail.as_str()), ("Read", "file_path: /w/note.txt\nlimit: 3"));
    assert_eq!(calls[0].output.as_deref(), Some("1\t사과\n2\t배"));
    assert_eq!((calls[1].name.as_str(), calls[1].output.as_deref()), ("Bash", None));
    assert!(turns[1].calls.is_empty());
}

#[test]
fn codex_turns_read_calls_of_any_kind_and_their_outputs() {
    let root = Scratch::new("codex-turns");
    let long = "x\n".repeat(100);
    let output = serde_json::json!({"output": long, "metadata": {"exit_code": 0}}).to_string();
    let lines = [
        r#"{"type":"session_meta","payload":{"cwd":"/w"}}"#.to_owned(),
        r#"{"type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"<environment_context>"}]}}"#.to_owned(),
        r#"{"type":"event_msg","payload":{"type":"user_message","message":"목록 보여줘"}}"#.to_owned(),
        r#"{"type":"response_item","payload":{"type":"function_call","name":"shell","arguments":"{\"command\":[\"ls\"]}","call_id":"c1"}}"#.to_owned(),
        serde_json::json!({"type":"response_item","payload":{"type":"function_call_output","call_id":"c1","output":output}}).to_string(),
        r#"{"type":"response_item","payload":{"type":"custom_tool_call","name":"apply_patch","input":"*** Begin Patch","call_id":"c2"}}"#.to_owned(),
        r#"{"type":"response_item","payload":{"type":"web_search_call","action":{"query":"rust"}}}"#.to_owned(),
    ];
    let path = root.write("2026/12/12/rollout-a.jsonl", &lines.iter().map(String::as_str).collect::<Vec<_>>());
    let turns = turns::read(Agent::Codex, &path).unwrap();
    assert_eq!(turns.len(), 1);
    let calls = &turns[0].calls;
    assert_eq!(calls.iter().map(|c| (c.name.as_str(), c.detail.as_str())).collect::<Vec<_>>(),
        [("shell", r#"command: ["ls"]"#), ("apply_patch", "*** Begin Patch"), ("web_search", "query: rust")]);
    let shown = calls[0].output.as_deref().unwrap();
    assert_eq!(shown.lines().count(), 41);
    assert!(shown.ends_with('…'));
}
