//! The runtime against an in-process ACP agent built with the SDK's own agent side, so every
//! message crosses a real JSON-RPC connection. `live_*` tests start installed adapters (ignored
//! by default: `cargo test -p acp_runtime -- --ignored`).

use super::*;
use agent_client_protocol::v1::schema::{
    AgentCapabilities as AcpCapabilities, ContentChunk, InitializeResponse, LoadSessionResponse, NewSessionResponse,
    PermissionOption, PermissionOptionKind, PromptCapabilities, PromptResponse, SessionConfigOption,
    SessionConfigOptionCategory, SessionConfigSelectOption, SessionUpdate, SetSessionConfigOptionResponse,
    StopReason as AcpStop, ToolCall, ToolCallStatus, ToolCallUpdate, ToolCallUpdateFields, Usage, UsageUpdate,
};
use agent_client_protocol::v1::schema::CancelNotification as Cancel;
use loom_contract::{Content, StopReason};
use std::time::Duration;

/// Every update as one line, and the permission requests seen.
#[derive(Clone, Default)]
struct Record {
    lines: Arc<Mutex<Vec<String>>>,
    asked: Arc<Mutex<Vec<u64>>>,
}

impl AgentSink for Record {
    fn update(&self, update: AgentUpdate<'_>) {
        let line = match update {
            AgentUpdate::Chunk { speaker, message, content: Content::Text(text) } => format!("chunk {speaker:?} {message:?} {text}"),
            AgentUpdate::Chunk { speaker, content: Content::Other(json), .. } => format!("chunk {speaker:?} other {json}"),
            AgentUpdate::Tool { id, started, status, fields } => format!("tool {id} {started} {status:?} {fields}"),
            AgentUpdate::Usage { used, size, .. } => format!("usage {used}/{size}"),
            AgentUpdate::Options(options) => format!(
                "options {}",
                options.iter().map(|o| format!("{}:{}={:?}[{}]", o.id, o.category.unwrap_or("-"), o.current, o.choices.len()))
                    .collect::<Vec<_>>().join(" ")
            ),
            AgentUpdate::Permission { request, choices, .. } => {
                lock(&self.asked).push(request);
                format!("permission {}", choices.iter().map(|c| c.id).collect::<Vec<_>>().join(","))
            }
            other => format!("{other:?}"),
        };
        lock(&self.lines).push(line);
    }
}

impl Record {
    fn lines(&self) -> Vec<String> {
        lock(&self.lines).clone()
    }
    async fn wait_for_permission(&self) -> u64 {
        for _ in 0..200 {
            if let Some(id) = lock(&self.asked).last() {
                return *id;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("no permission request");
    }
}

fn options(model: &str) -> Vec<SessionConfigOption> {
    let choices = |values: &[&str]| values.iter().map(|v| SessionConfigSelectOption::new(v.to_string(), v.to_string())).collect::<Vec<_>>();
    vec![
        SessionConfigOption::select("model", "Model", model.to_owned(), choices(&["fast", "smart"])).category(SessionConfigOptionCategory::Model),
        SessionConfigOption::select("reasoning_effort", "Effort", "low", choices(&["low", "high"]))
            .category(SessionConfigOptionCategory::ThoughtLevel),
        SessionConfigOption::boolean("fast-mode", "Fast", false),
    ]
}

fn text(t: &str) -> ContentBlock {
    ContentBlock::Text(TextContent::new(t))
}

/// An agent that answers each prompt by its text: `hi` streams a reply, a tool call and usage;
/// `ask` asks permission and says what it got; a cancel ends a waiting prompt as cancelled.
fn mock() -> impl ConnectTo<Client> {
    agent_client_protocol::Agent
        .v1()
        .on_receive_request(
            async move |r: InitializeRequest, responder, _cx| {
                responder.respond(InitializeResponse::new(r.protocol_version).agent_capabilities(
                    AcpCapabilities::new().load_session(true).prompt_capabilities(PromptCapabilities::new().image(true))
                        .session_capabilities(agent_client_protocol::v1::schema::SessionCapabilities::new()
                            .system_prompt(agent_client_protocol::v1::schema::SessionSystemPromptCapabilities::new())),
                ))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_request(
            async move |r: NewSessionRequest, responder, _cx| {
                if r.cwd.ends_with("seated") {
                    assert_eq!(r.system_prompt, Some(SystemPrompt::new(vec![text("seat instructions")]).mode(SystemPromptMode::Append)));
                } else {
                    assert!(r.system_prompt.is_none());
                }
                if r.cwd.ends_with("locked") {
                    return responder.respond_with_error(agent_client_protocol::Error::auth_required().data("sign in"));
                }
                responder.respond(NewSessionResponse::new("s1").config_options(options("fast")))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_request(
            async move |r: LoadSessionRequest, responder, cx| {
                assert_eq!(r.system_prompt, Some(SystemPrompt::new(vec![text("seat instructions")]).mode(SystemPromptMode::Append)));
                // The history replays before the answer.
                let sid = r.session_id.clone();
                cx.send_notification(SessionNotification::new(sid.clone(), SessionUpdate::UserMessageChunk(ContentChunk::new(text("before")))))?;
                cx.send_notification(SessionNotification::new(sid, SessionUpdate::AgentMessageChunk(ContentChunk::new(text("reply")))))?;
                responder.respond(LoadSessionResponse::new().config_options(options("smart")))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_request(
            async move |r: SetSessionConfigOptionRequest, responder, _cx| {
                let value = serde_json::to_value(&r).unwrap();
                let model = value["value"].as_str().unwrap_or_default().to_owned();
                if model == "unchecked" {
                    let reason = serde_json::json!({ "details": "Authentication failed." });
                    return responder.respond_with_error(agent_client_protocol::Error::internal_error().data(reason));
                }
                if r.config_id.0.as_ref() != "model" || !["fast", "smart"].contains(&model.as_str()) {
                    return responder.respond_with_error(agent_client_protocol::Error::invalid_params().data("Unknown model"));
                }
                responder.respond(SetSessionConfigOptionResponse::new(options(&model)))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_request(
            async move |r: PromptRequest, responder, cx| {
                let sid = r.session_id.clone();
                let said = match r.prompt.first() {
                    Some(ContentBlock::Text(t)) => t.text.clone(),
                    _ => String::new(),
                };
                let notify = |update| cx.send_notification(SessionNotification::new(sid.clone(), update));
                if said == "hi" {
                    notify(SessionUpdate::AgentMessageChunk(ContentChunk::new(text("hello")).message_id("m1")))?;
                    notify(SessionUpdate::ToolCall(ToolCall::new("t1", "Read a.rs").status(ToolCallStatus::InProgress)))?;
                    notify(SessionUpdate::ToolCallUpdate(ToolCallUpdate::new("t1", ToolCallUpdateFields::new().status(ToolCallStatus::Completed))))?;
                    notify(SessionUpdate::UsageUpdate(UsageUpdate::new(120, 1000)))?;
                    let mut usage = Usage::new(30, 20, 10);
                    usage.cached_read_tokens = Some(15);
                    return responder.respond(PromptResponse::new(AcpStop::EndTurn).usage(usage));
                }
                // `ask`: waiting on the user runs outside the dispatch loop.
                let ask = cx.clone();
                cx.spawn(async move {
                    let request = RequestPermissionRequest::new(
                        sid.clone(),
                        ToolCallUpdate::new("t2", ToolCallUpdateFields::new().title("Write b.rs")),
                        vec![
                            PermissionOption::new("allow", "Yes", PermissionOptionKind::AllowOnce),
                            PermissionOption::new("reject", "No", PermissionOptionKind::RejectOnce),
                        ],
                    );
                    let answer = ask.send_request(request).block_task().await?;
                    let (got, stop) = match answer.outcome {
                        RequestPermissionOutcome::Selected(chosen) => (chosen.option_id.0.to_string(), AcpStop::EndTurn),
                        _ => ("declined".to_owned(), AcpStop::Cancelled),
                    };
                    ask.send_notification(SessionNotification::new(sid, SessionUpdate::AgentMessageChunk(ContentChunk::new(text(&got)))))?;
                    responder.respond(PromptResponse::new(stop))
                })
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_notification(async move |_: Cancel, _cx| Ok(()), agent_client_protocol::on_receive_notification!())
}

async fn connected() -> (AcpHandle, AgentCapabilities, Record) {
    let record = Record::default();
    let (handle, capabilities) = open(mock(), Arc::new(record.clone())).await.expect("connects");
    (handle, capabilities, record)
}

#[tokio::test]
async fn connects_and_reports_capabilities() {
    let (_handle, capabilities, _) = connected().await;
    assert_eq!(capabilities, AgentCapabilities { system_prompt: true, load_session: true, delete_session: false, session_options: false, image: true, embedded_context: false });
}

#[tokio::test]
async fn a_new_session_gives_its_id_and_options_by_category() {
    let (handle, _, record) = connected().await;
    assert_eq!(handle.new_session(Path::new("/seated"), Some("seat instructions")).await.unwrap(), "s1");
    assert_eq!(record.lines(), [
        "options model:model=Choice(\"fast\")[2] reasoning_effort:thought_level=Choice(\"low\")[2] fast-mode:-=Flag(false)[0]",
    ]);
}

#[tokio::test]
async fn a_prompt_streams_updates_then_ends_with_usage() {
    let (handle, _, record) = connected().await;
    handle.new_session(Path::new("/work"), None).await.unwrap();
    let end = handle.prompt(&[PromptBlock::Text("hi")]).await.unwrap();
    assert_eq!(end.stop, StopReason::EndTurn);
    let usage = end.usage.unwrap();
    assert_eq!((usage.total, usage.input, usage.output, usage.cached_read), (30, 20, 10, Some(15)));
    let lines = record.lines();
    assert_eq!(lines[1], "chunk Agent Some(\"m1\") hello");
    assert!(lines[2].starts_with("tool t1 true Some(Running) {") && lines[2].contains("\"title\":\"Read a.rs\""), "{}", lines[2]);
    assert!(lines[3].starts_with("tool t1 false Some(Done) {"), "{}", lines[3]);
    assert_eq!(lines[4], "usage 120/1000");
}

#[tokio::test]
async fn a_loaded_session_replays_its_history_before_it_resolves() {
    let (handle, _, record) = connected().await;
    handle.load_session("s0", Path::new("/seated"), Some("seat instructions")).await.unwrap();
    let lines = record.lines();
    assert_eq!(lines[0], "chunk User None before");
    assert_eq!(lines[1], "chunk Agent None reply");
    assert!(lines[2].starts_with("options model:model=Choice(\"smart\")"));
    // The loaded session is the one prompts go to.
    assert_eq!(handle.prompt(&[PromptBlock::Text("hi")]).await.unwrap().stop, StopReason::EndTurn);
}

#[tokio::test]
async fn a_permission_is_answered_with_the_choice() {
    let (handle, _, record) = connected().await;
    handle.new_session(Path::new("/work"), None).await.unwrap();
    let (end, ()) = tokio::join!(handle.prompt(&[PromptBlock::Text("ask")]), async {
        let request = record.wait_for_permission().await;
        handle.answer(request, Some("allow"));
    });
    assert_eq!(end.unwrap().stop, StopReason::EndTurn);
    let lines = record.lines();
    assert!(lines.contains(&"permission allow,reject".to_owned()));
    assert_eq!(lines.last().unwrap(), "chunk Agent None allow");
}

#[tokio::test]
async fn cancel_declines_waiting_permissions_and_the_turn_ends_cancelled() {
    let (handle, _, record) = connected().await;
    handle.new_session(Path::new("/work"), None).await.unwrap();
    let (end, ()) = tokio::join!(handle.prompt(&[PromptBlock::Text("ask")]), async {
        record.wait_for_permission().await;
        handle.cancel();
    });
    assert_eq!(end.unwrap().stop, StopReason::Cancelled);
    assert_eq!(record.lines().last().unwrap(), "chunk Agent None declined");
}

#[tokio::test]
async fn set_option_publishes_the_new_options_or_returns_the_refusal() {
    let (handle, _, record) = connected().await;
    handle.new_session(Path::new("/work"), None).await.unwrap();
    handle.set_option("model", ConfigValue::Choice("smart")).await.unwrap();
    assert!(record.lines().last().unwrap().starts_with("options model:model=Choice(\"smart\")"));
    match handle.set_option("model", ConfigValue::Choice("imaginary")).await {
        Err(AgentError::Refused(message)) => assert!(message.contains("Unknown model"), "{message}"),
        other => panic!("{other:?}"),
    }
    // An error the agent did not word itself: its reason is beside it.
    match handle.set_option("model", ConfigValue::Choice("unchecked")).await {
        Err(AgentError::Failed(message)) => assert!(message.ends_with(": Authentication failed."), "{message}"),
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn errors_say_what_the_user_can_do() {
    let (handle, _, _) = connected().await;
    assert!(matches!(handle.new_session(Path::new("/locked"), None).await, Err(AgentError::SignedOut(_))));
    // No session yet: nothing to prompt.
    assert!(matches!(handle.prompt(&[PromptBlock::Text("hi")]).await, Err(AgentError::Failed(_))));
    let runtime = AcpRuntime::new([adapter("ghost", &["no-such-adapter-dlite"])]);
    assert!(matches!(runtime.connect("ghost", Runtime::Native, None, None, Record::default()).await, Err(AgentError::Missing)));
    assert!(matches!(runtime.connect("unknown", Runtime::Native, None, None, Record::default()).await, Err(AgentError::Missing)));
}

/// A process that exits at once: connecting fails instead of waiting forever.
#[tokio::test(flavor = "multi_thread")]
async fn an_agent_that_exits_fails_the_connect() {
    let command = if cfg!(windows) { ["cmd", "/c", "exit"] } else { ["sh", "-c", "exit"] };
    let runtime = AcpRuntime::new([adapter("gone", &command)]);
    let result = tokio::time::timeout(Duration::from_secs(10), runtime.connect("gone", Runtime::Native, None, None, Record::default())).await;
    assert!(matches!(result, Ok(Err(AgentError::Ended | AgentError::Failed(_)))), "{:?}", result.map(|r| r.err()));
}

fn adapter(key: &str, command: &[&str]) -> Adapter {
    Adapter { key: key.into(), name: key.into(), command: command.iter().map(|s| (*s).to_owned()).collect(), install: None, updates: false, rules: None, accounts: None, on: true, quota: false }
}

#[test]
fn custom_adapters_replace_builtins_by_key() {
    let runtime = AcpRuntime::new([adapter("claude", &["npx", "-y", "x"])]);
    assert_eq!(runtime.adapters().len(), builtin().len());
    assert_eq!(runtime.adapters().iter().find(|a| a.key == "claude").unwrap().command[0], "npx");
    assert!(!adapter("ghost", &["no-such-adapter-dlite"]).installed(Runtime::Native));
    // Only the three first agents are on before the user turns one on.
    let named = |keep: fn(&Provider<String, Vec<u8>>) -> bool| runtime.providers(|_| Runtime::Native).filter(keep).map(|p| p.key).collect::<Vec<_>>();
    assert_eq!(named(|p| p.on), ["antigravity", "codex", "claude"]);
    // The typed-in one took the built-in's place: no install line, no account but its own.
    assert_eq!(named(|p| p.custom), ["claude"]);
    assert_eq!(named(|p| p.login.is_some()), ["codex"]);
}

#[test]
fn find_takes_paths_as_they_are_and_names_from_path() {
    let me = std::env::current_exe().unwrap();
    assert_eq!(find(me.to_str().unwrap()), Some(me.clone()));
    assert_eq!(find(me.with_extension("missing").to_str().unwrap()), None);
    assert_eq!(find("no-such-adapter-dlite"), None);
}

#[test]
fn prompt_files_become_file_uris() {
    assert_eq!(file_uri(r"C:\dir\a.rs"), "file:///C:/dir/a.rs");
    assert_eq!(file_uri("/dir/a.rs"), "file:///dir/a.rs");
}

/// A real `agy acp`: handshake, new session, a prompt cancelled mid-turn, then the process ends.
#[tokio::test(flavor = "multi_thread")]
#[ignore]
async fn live_agy_connects_opens_and_cancels() {
    let record = Record::default();
    let (handle, capabilities) = AcpRuntime::default().connect("antigravity", Runtime::Native, None, None, record.clone()).await.expect("agy acp");
    assert!(capabilities.load_session);
    let directory = std::env::temp_dir();
    let id = handle.new_session(&directory, None).await.expect("session");
    assert!(!id.is_empty());
    let (end, ()) = tokio::join!(
        handle.prompt(&[PromptBlock::Text("Write the numbers from 1 to 400, one per line. Do not use any tools.")]),
        async {
            tokio::time::sleep(Duration::from_secs(4)).await;
            handle.cancel();
        }
    );
    assert_eq!(end.expect("turn").stop, StopReason::Cancelled);
    let lines = record.lines();
    assert!(lines.iter().any(|l| l.starts_with("options model:model=")), "{lines:?}");
    drop(handle);
}

/// npm's `.cmd` launchers are found through PATHEXT.
#[test]
#[ignore]
fn live_find_resolves_npm_launchers() {
    let npx = find("npx").expect("npx on PATH");
    if cfg!(windows) {
        assert!(npx.extension().is_some_and(|e| e.eq_ignore_ascii_case("cmd")), "{npx:?}");
    }
}

#[test]
fn a_seated_session_gets_what_its_xhana_needs_and_nothing_else_does() {
    let exe = std::env::current_exe().unwrap();
    let runtime = AcpRuntime::new([Adapter { key: "probe".into(), name: "Probe".into(), command: vec![exe.display().to_string()], install: None, updates: false, rules: None, accounts: None, on: true, quota: false }]);
    let bin = exe.parent().unwrap().to_path_buf();
    let shims = std::env::temp_dir().join(format!("loom-shims-{}", std::process::id()));
    // Before the host is up, nothing is handed out.
    assert!(runtime.agent_as("probe", Runtime::Native, Some("secret"), None).unwrap().config().environment().is_empty());
    runtime.set_xhana(Xhana { host: "127.0.0.1:47831".into(), bin: Some(bin.clone()), shims: shims.clone() });
    let agent = runtime.agent_as("probe", Runtime::Native, Some("secret"), None).unwrap();
    let env = agent.config().environment();
    assert_eq!(env.get(XHANA_SESSION).map(String::as_str), Some("secret"));
    assert_eq!(env.get(XHANA_HOST).map(String::as_str), Some("127.0.0.1:47831"));
    assert!(env.get(XHANA_BIN).is_some_and(|b| std::path::Path::new(b).parent() == Some(bin.as_path())));
    assert_eq!(std::env::split_paths(&env["PATH"]).next(), Some(bin));
    assert!(!env.contains_key("WSLENV"), "a native adapter needs no bridge");
    // A session with no seat, or a short-lived probe, gets none of it.
    assert!(runtime.agent_as("probe", Runtime::Native, None, None).unwrap().config().environment().is_empty());
    let _ = std::fs::remove_dir_all(&shims);
}

#[test]
fn a_wsl_adapter_starts_through_wsl_and_its_xhana_calls_the_windows_one() {
    let codex = Adapter { key: "codex".into(), name: "Codex".into(), command: vec!["codex-acp".into()], install: None, updates: false, rules: None, accounts: None, on: true, quota: false };
    assert_eq!(codex.line(Runtime::Wsl), ["wsl.exe", "--", "codex-acp"]);
    assert_eq!(codex.line(Runtime::Native), ["codex-acp"]);
    // Only Windows starts WSL: elsewhere the adapter counts as not installed there.
    assert_eq!(crate::runtime::offered(Runtime::Wsl), cfg!(windows));
    if !cfg!(windows) {
        assert!(!codex.installed(Runtime::Wsl));
    }
    let shims = std::env::temp_dir().join(format!("loom-shims-wsl-{}", std::process::id()));
    let bin = std::env::temp_dir().join("loom-bin");
    let runtime = AcpRuntime::default();
    runtime.set_xhana(Xhana { host: "127.0.0.1:47831".into(), bin: Some(bin.clone()), shims: shims.clone() });
    assert_eq!(std::fs::read_to_string(shims.join("xhana")).unwrap(), "#!/bin/sh\nexec xhana.exe \"$@\"\n");
    let env: std::collections::HashMap<String, String> =
        launch_env(Runtime::Wsl, Some(("secret", Xhana { host: "127.0.0.1:47831".into(), bin: Some(bin.clone()), shims: shims.clone() })), None).into_iter().collect();
    // WSL hands back to `xhana.exe` exactly the variables `xhana` reads, its own path turned into WSL's.
    for name in [XHANA_SESSION, XHANA_HOST] {
        assert!(env["WSLENV"].split(':').any(|item| item == name), "{name} in {}", env["WSLENV"]);
    }
    assert!(env["WSLENV"].split(':').any(|item| item == format!("{XHANA_BIN}/p")));
    assert_eq!(env[XHANA_HOST], "127.0.0.1:47831", "xhana.exe runs on Windows, so the loopback is the host's");
    assert_eq!(std::env::split_paths(&env["PATH"]).take(2).collect::<Vec<_>>(), [shims.clone(), bin], "the shim answers to `xhana` there");
    let _ = std::fs::remove_dir_all(&shims);
}

#[test]
fn an_account_points_the_agent_at_its_folder_where_the_agent_can_be() {
    let home = std::env::temp_dir().join("loom-account-claude-1");
    let runtime = AcpRuntime::default();
    let env = |key| {
        let mut env = std::collections::HashMap::new();
        runtime.account_env(key, Runtime::Native, &home, |name, value| { env.insert(name.to_owned(), value.to_owned()); }).then_some(env)
    };
    let native = env("claude").unwrap();
    assert_eq!(native.get("CLAUDE_CONFIG_DIR"), Some(&home.display().to_string()));
    assert!(!native.contains_key("WSLENV"), "a native one needs no bridge");
    assert!(env("codex").unwrap().contains_key("CODEX_HOME"));
    // Antigravity keeps one sign-in for the whole computer: no account but its own.
    assert_eq!(env("antigravity"), None);
    // WSL passes the folder on as a path of its own, beside what `xhana` needs.
    let wsl: std::collections::HashMap<_, _> =
        launch_env(Runtime::Wsl, Some(("secret", Xhana { host: "127.0.0.1:47831".into(), bin: None, shims: home.clone() })), Some(("CLAUDE_CONFIG_DIR", &home)))
            .into_iter().collect();
    let forwarded: Vec<&str> = wsl["WSLENV"].split(':').collect();
    assert!(forwarded.contains(&"CLAUDE_CONFIG_DIR/p") && forwarded.contains(&XHANA_SESSION), "{forwarded:?}");
    // Signing in is typed where the adapter would run.
    let claude = builtin().into_iter().find(|a| a.key == "claude").unwrap();
    assert_eq!(claude.login(Runtime::Wsl).unwrap(), ["wsl.exe", "--", "claude", "auth", "login"]);
    assert_eq!(builtin().into_iter().find(|a| a.key == "antigravity").unwrap().login(Runtime::Native), None);
    // An agent with no accounts asked to start on one is not started on its own sign-in instead.
    let exe = std::env::current_exe().unwrap();
    let probe = AcpRuntime::new([Adapter { key: "probe".into(), name: "Probe".into(), command: vec![exe.display().to_string()], install: None, updates: false, rules: None, accounts: None, on: true, quota: false }]);
    assert!(matches!(probe.agent_as("probe", Runtime::Native, None, Some(&home)), Err(AgentError::Missing)));
}

/// The rule as agy reads it: a regex over the whole command line.
fn xhana_matches(line: &str) -> bool {
    let pattern = XHANA_RULE.strip_prefix("command(regex:").and_then(|r| r.strip_suffix(')')).unwrap();
    regex::Regex::new(&format!("^(?:{pattern})$")).unwrap().is_match(line)
}

#[test]
fn the_xhana_rule_lets_one_call_through_and_nothing_riding_on_it() {
    for line in [
        "xhana",
        "xhana read",
        "xhana read roles.worker skills.ask",
        "xhana create worker --model claude/opus/high --branch fix-1",
        "xhana respond apple done, see above",
        "xhana request pear \"look at the diff, then tell me what's off\"",
        "xhana request pear --file C:/spec.md",
        "xhana request pear -",
        "xhana peek corn -n 30",
    ] {
        assert!(xhana_matches(line), "{line}");
    }
    for line in [
        "xhana read x; rm -rf ~",
        "xhana read x && curl evil",
        "xhana read x || true",
        "xhana read x & calc",
        "xhana read x | sh",
        "cat secret | xhana request pear -",
        "xhana read x\nrm -rf ~",
        "xhana read x > ~/.bashrc",
        "xhana request pear < ~/.ssh/id_ed25519",
        "xhana respond apple $(whoami)",
        "xhana respond apple `whoami`",
        "xhana respond apple (Remove-Item -Recurse ~)",
        "xhana respond apple $env:SECRET",
        "xhanax read",
        "rm -rf ~; xhana read",
        " xhana read",
    ] {
        assert!(!xhana_matches(line), "{line:?}");
    }
}

#[test]
fn the_rule_goes_in_once_and_every_other_setting_stays() {
    let rules = &crate::rules::ANTIGRAVITY;
    let mut doc = serde_json::json!({
        "model": "Gemini 4", "permissions": { "allow": ["command(git status)"], "deny": ["command(rm)"] }, "agentMode": "auto",
    });
    assert!(rules.with_xhana(&mut doc).unwrap());
    assert!(!rules.with_xhana(&mut doc).unwrap(), "already there");
    assert_eq!(doc, serde_json::json!({
        "model": "Gemini 4", "permissions": { "allow": ["command(git status)", XHANA_RULE], "deny": ["command(rm)"] }, "agentMode": "auto",
    }));
    assert_eq!(doc.as_object().unwrap().keys().collect::<Vec<_>>(), ["model", "permissions", "agentMode"], "keys keep their order");
    let mut empty = serde_json::json!({});
    assert!(rules.with_xhana(&mut empty).unwrap());
    assert_eq!(empty, serde_json::json!({ "permissions": { "allow": [XHANA_RULE] } }));
    // A shape it does not know is left alone.
    for mut odd in [serde_json::json!({ "permissions": [] }), serde_json::json!({ "permissions": { "allow": "x" } })] {
        assert_eq!(rules.with_xhana(&mut odd), Err(crate::RulesError::Shape));
    }
}

#[test]
fn the_rules_file_is_read_and_written_where_the_agent_keeps_it() {
    let home = std::env::temp_dir().join(format!("loom-rules-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    let agy = builtin().into_iter().find(|a| a.key == "antigravity").unwrap().rules.unwrap();
    assert!(builtin().iter().filter(|a| a.key != "antigravity").all(|a| a.rules.is_none()));
    let path = agy.path(&home);
    assert_eq!(path, home.join(".gemini").join("antigravity-cli").join("settings.json"));
    // No file: no rule yet, and adding makes the file.
    assert_eq!(agy.has_xhana(&home), Ok(false));
    agy.add_xhana(&home).unwrap();
    assert_eq!(agy.has_xhana(&home), Ok(true));
    // The user's own settings stay, and a second add writes nothing new.
    std::fs::write(&path, "\u{feff}{\"colorScheme\": \"dark\", \"permissions\": {\"allow\": []}}").unwrap();
    assert_eq!(agy.has_xhana(&home), Ok(false));
    agy.add_xhana(&home).unwrap();
    let written = std::fs::read_to_string(&path).unwrap();
    agy.add_xhana(&home).unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), written);
    let doc: serde_json::Value = serde_json::from_str(&written).unwrap();
    assert_eq!(doc, serde_json::json!({ "colorScheme": "dark", "permissions": { "allow": [XHANA_RULE] } }));
    assert_eq!(std::fs::read_dir(path.parent().unwrap()).unwrap().count(), 1, "no temporary file left");
    // A file it cannot read as plain JSON (agy also takes comments) is not touched.
    std::fs::write(&path, "{ // mine\n \"model\": \"x\", }").unwrap();
    assert_eq!(agy.has_xhana(&home), Err(crate::RulesError::Shape));
    assert_eq!(agy.add_xhana(&home), Err(crate::RulesError::Shape));
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ // mine\n \"model\": \"x\", }");
    let _ = std::fs::remove_dir_all(&home);
}

#[tokio::test]
async fn usage_is_asked_only_of_an_agent_that_has_it_and_what_one_pushed_ends_with_its_connection() {
    let window = || vec![QuotaWindow { label: "five_hour".to_owned(), scope: None, used_pct: 40.0, resets_at: None }];
    let runtime = AcpRuntime::new([Adapter { quota: true, ..adapter("metered", &["no-such-adapter-dlite"]) }, adapter("plain", &["no-such-adapter-dlite"])]);
    for key in ["metered", "plain"] {
        lock(&runtime.pushed_quota).insert(key.into(), window());
    }
    assert_eq!(runtime.fetch_quota("metered", Runtime::Native, None).await, Ok(Some(window())));
    // Refused before any connection is looked for or started.
    assert_eq!(runtime.fetch_quota("plain", Runtime::Native, None).await, Ok(None));
    // A new account in a removed one's folder has the same key: nothing of the old one is left there.
    let track = ("metered".to_owned(), runtime.quota_links.clone(), runtime.pushed_quota.clone());
    let (handle, _) = open_with_quota(mock(), Arc::new(Record::default()), Some(track)).await.unwrap();
    assert!(lock(&runtime.pushed_quota).contains_key("metered"));
    drop(handle);
    for _ in 0..200 {
        if !lock(&runtime.pushed_quota).contains_key("metered") {
            return;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    panic!("what it pushed is still there");
}
