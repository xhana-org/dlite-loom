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
                ).auth_methods(vec![AuthMethod::Agent(agent_client_protocol::v1::schema::AuthMethodAgent::new("browser", "Browser"))]))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_request(
            async move |r: AuthenticateRequest, responder, _cx| {
                assert_eq!(r.method_id, AuthMethodId::new("browser"));
                responder.respond(agent_client_protocol::v1::schema::AuthenticateResponse::new())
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
    assert_eq!(capabilities, AgentCapabilities { system_prompt: true, load_session: true, delete_session: false, session_options: false, image: true, embedded_context: false, quota: false });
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
    assert!(matches!(runtime.connect("ghost", None, None, Record::default()).await, Err(AgentError::Missing)));
    assert!(matches!(runtime.connect("unknown", None, None, Record::default()).await, Err(AgentError::Missing)));
}

/// A process that exits at once: connecting fails instead of waiting forever.
#[tokio::test(flavor = "multi_thread")]
async fn an_agent_that_exits_fails_the_connect() {
    let command = if cfg!(windows) { ["cmd", "/c", "exit"] } else { ["sh", "-c", "exit"] };
    let runtime = AcpRuntime::new([adapter("gone", &command)]);
    let result = tokio::time::timeout(Duration::from_secs(10), runtime.connect("gone", None, None, Record::default())).await;
    assert!(matches!(result, Ok(Err(AgentError::Ended | AgentError::Failed(_)))), "{:?}", result.map(|r| r.err()));
}

fn adapter(key: &str, command: &[&str]) -> Adapter {
    Adapter::custom(key.into(), key.into(), command.iter().map(|s| (*s).to_owned()).collect(), vec![])
}

#[test]
fn launch_switches_respect_the_acp_entry_point_and_argument_boundary() {
    let mut agy = builtin().into_iter().find(|a| a.key == "antigravity").unwrap();
    let flag = "--dangerously-skip-permissions";
    let telemetry = "--disable-telemetry";
    assert!(agy.launch_switches()[flag]);
    assert!(!agy.launch_switches()[telemetry]);
    assert_eq!(agy.switch_edit(flag, false).unwrap(), ["acp"]);
    agy.command.truncate(2);
    agy.command.extend(["--disable_telemetry".into(), "--".into(), flag.into()]);
    assert!(agy.launch_switches()[telemetry]);
    assert!(!agy.launch_switches()[flag]);
    assert_eq!(agy.switch_edit(flag, true).unwrap(), ["acp", "--disable_telemetry", flag, "--", flag]);
    agy.command.insert(2, format!("{flag}=true"));
    assert!(agy.launch_switches()[flag]);
    assert_eq!(agy.switch_edit(telemetry, false), Ok(vec!["acp".into(), format!("{flag}=true"), "--".into(), flag.into()]));
    agy.command[0] = "wrapper".into();
    assert!(agy.launch_switches().is_empty());
    assert_eq!(agy.switch_edit(flag, true), Err("UNSUPPORTED"));
    assert!(adapter("custom", &["agy", "acp"]).launch_switches().is_empty());
    for agent in builtin().into_iter().filter(|a| matches!(a.key.as_str(), "claude" | "codex")) {
        assert!(agent.launch_switches().is_empty());
        assert_eq!(agent.switch_edit(flag, true), Err("UNSUPPORTED"));
    }
}

#[test]
fn setups_go_over_what_is_known_of_each_agent_and_start_from_it_again() {
    let runtime = AcpRuntime::default();
    let env = std::collections::BTreeMap::from([("PROFILE".into(), "local".into())]);
    let args = ["--global".into(), "acp".into(), "--custom".into(), "two words".into(), "".into()];
    let base = builtin().into_iter().find(|a| a.key == "claude").unwrap();
    let setup = |key, command, args| AgentSetup { key, enabled: true, name: None, command, args, env: &env, mode: None };
    for _ in 0..2 {
        let mut listed = adapter("listed", &["tool", "old"]);
        listed.env.push(("PROFILE".into(), "old".into()));
        runtime.configure(&[listed, adapter("unused", &["tool"])], [
            setup("claude", None, Some(&args)), setup("mine", Some("my tool"), Some(&args)),
            setup("listed", Some("replacement"), None), AgentSetup { mode: Some(""), ..setup("antigravity", None, Some(&[])) },
            AgentSetup { enabled: false, ..setup("codex", None, None) },
        ]).unwrap();
        let all = runtime.adapters();
        let claude = all.iter().find(|a| a.key == "claude").unwrap();
        assert_eq!(claude.command[0], base.command[0]);
        assert_eq!(claude.command[1..], args);
        assert_eq!(claude.accounts, base.accounts);
        assert_eq!(claude.install, base.install);
        let listed = all.iter().find(|a| a.key == "listed").unwrap();
        assert_eq!(listed.command, ["replacement", "old"]);
        assert_eq!(all.iter().find(|a| a.key == "antigravity").unwrap().command, ["agy"]);
        let mine = all.iter().find(|a| a.key == "mine").unwrap();
        assert_eq!(mine.command[0], "my tool");
        assert_eq!(mine.command[1..], args);
        assert_eq!(listed.env, [("PROFILE".into(), "local".into())]);
        // In use: what is named and not turned off. The user can take away only what the app has nothing on.
        let named = |keep: fn(&Provider<String, Vec<u8>>) -> bool| runtime.providers().filter(keep).map(|p| p.key).collect::<Vec<_>>();
        assert_eq!(named(|p| p.on), ["antigravity", "claude", "mine", "listed"]);
        assert_eq!(named(|p| p.custom), ["mine", "listed"]);
        assert_eq!(named(|p| p.mode.is_some()), [""; 0], "an empty mode is the agent's own");
    }
}

#[test]
fn an_agent_nothing_says_how_to_start_is_not_installed_and_the_others_go_on() {
    let runtime = AcpRuntime::default();
    let (env, args) = (BTreeMap::new(), ["acp".to_owned()]);
    let setup = |key| AgentSetup { key, enabled: true, name: None, command: None, args: Some(&args[..]), env: &env, mode: None };
    runtime.configure(&[], [setup("lost"), setup("goose")]).unwrap();
    let on: Vec<_> = runtime.providers::<Vec<u8>>().filter(|p| p.on).map(|p| (p.key, p.installed && p.custom)).collect();
    assert_eq!(on, [("goose".to_owned(), false), ("lost".to_owned(), false)]);
    assert!(runtime.launch("lost").is_none() && runtime.agent_as("lost", None, None).is_err());
}

#[test]
fn find_takes_paths_as_they_are_and_names_from_path() {
    let me = std::env::current_exe().unwrap();
    let folder = me.parent().unwrap().as_os_str();
    assert_eq!(find(me.to_str().unwrap(), "".as_ref()), Some(me.clone()));
    assert_eq!(find(me.with_extension("missing").to_str().unwrap(), folder), None);
    assert_eq!(find(me.file_name().unwrap().to_str().unwrap(), folder), Some(me.clone()));
    assert_eq!(find("no-such-adapter-dlite", folder), None);
}

/// An agent installed while the app runs: found on the new PATH, and started with it, so that it
/// finds what it runs on (`node`) too.
#[test]
fn an_agent_is_looked_up_and_started_on_the_path_given() {
    let me = std::env::current_exe().unwrap();
    let runtime = AcpRuntime::new([adapter("new", &[me.file_name().unwrap().to_str().unwrap()])]);
    let installed = || runtime.providers::<Vec<u8>>().find(|p| p.key == "new").unwrap().installed;
    runtime.set_path("".into());
    assert!(!installed());
    assert!(runtime.agent_as("new", None, None).is_err());
    let folder = me.parent().unwrap();
    runtime.set_path(folder.into());
    assert!(installed());
    let agent = runtime.agent_as("new", None, None).unwrap();
    assert_eq!(agent.config().environment().get("PATH").map(String::as_str), folder.to_str());
    // For what it is asked besides ACP, the same command line on the same PATH.
    let program = runtime.launch("new").unwrap();
    assert_eq!(program.get_program(), me.as_os_str());
    assert_eq!(program.get_envs().find(|(name, _)| *name == "PATH").unwrap().1, Some(folder.as_os_str()));
    runtime.set_path("".into());
    assert!(runtime.launch("new").is_none());
}

#[test]
fn what_fetches_an_agent_is_needed_only_where_it_is_missing() {
    let nowhere = "".as_ref();
    let named = |a: &Adapter| a.need(nowhere).map(|need| (need.name, need.line.is_some()));
    assert_eq!(named(&adapter("fetched", &["npx", "-y", "x"])), Some(("Node.js", false)), "no package manager to get it with");
    assert_eq!(named(&adapter("python", &["uvx", "x"])), Some(("uv", true)));
    assert_eq!(named(&adapter("own", &["own", "acp"])), None);
    // A built-in one that npm installs, and one with an installer of its own.
    let of = |key: &str| named(builtin().iter().find(|a| a.key == key).unwrap());
    assert_eq!(of("minimax").map(|n| n.0), Some("Node.js"));
    assert_eq!(of("antigravity"), None);
    let me = std::env::current_exe().unwrap();
    assert_eq!(adapter("here", &[me.to_str().unwrap()]).need(nowhere), None);
}

#[tokio::test]
async fn an_agent_signs_the_user_in_its_own_way() {
    let (handle, _) = open_with_quota(mock(), Arc::new(Unheard), None).await.unwrap();
    let ways = sign_in::ways(&adapter("x", &["x"]), &handle.methods);
    assert_eq!(ways.iter().map(|w| (w.id.as_str(), w.terminal.is_some())).collect::<Vec<_>>(), [("browser", false)]);
    assert_eq!(handle.sign_in("browser").await, Ok(()));
}

#[test]
fn a_sign_in_in_a_terminal_is_a_command_line() {
    let methods: Vec<AuthMethod> = serde_json::from_value(serde_json::json!([
        { "id": "a", "name": "A", "type": "terminal", "args": ["--login"], "env": { "MORE": "1" } },
        { "id": "b", "name": "B", "description": "older", "_meta": { "terminal-auth": { "command": "C:/b.exe", "args": ["login"] } } },
    ])).unwrap();
    let agent = Adapter { env: vec![("OWN".into(), "0".into())], ..adapter("x", &["npx", "-y", "@x/y@1"]) };
    let terminal = |command: &[&str], env: &[(&str, &str)]| Some(Terminal {
        command: command.iter().map(|w| (*w).to_owned()).collect(),
        env: env.iter().map(|(n, v)| ((*n).to_owned(), (*v).to_owned())).collect(),
    });
    let ways = sign_in::ways(&agent, &methods);
    assert_eq!(ways[0].terminal, terminal(&["npx", "-y", "@x/y@1", "--login"], &[("OWN", "0"), ("MORE", "1")]));
    assert_eq!((ways[1].terminal.clone(), ways[1].description.as_deref()), (terminal(&["C:/b.exe", "login"], &[]), Some("older")));
}

#[test]
fn a_cli_already_here_is_not_installed_again() {
    let here = std::env::current_exe().unwrap().to_str().unwrap().to_owned().leak();
    let install = |cli| adapters::Install { line: "adapter", cli };
    let path = "".as_ref();
    assert_eq!(install(None).line(path), "adapter");
    assert_eq!(install(Some((here, "both"))).line(path), "adapter");
    assert_eq!(install(Some(("no-such-cli-dlite", "both"))).line(path), "both");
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
    let (handle, capabilities) = AcpRuntime::default().connect("antigravity", None, None, record.clone()).await.expect("agy acp");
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
    let npx = find("npx", &std::env::var_os("PATH").unwrap()).expect("npx on PATH");
    if cfg!(windows) {
        assert!(npx.extension().is_some_and(|e| e.eq_ignore_ascii_case("cmd")), "{npx:?}");
    }
}

#[test]
fn a_seated_session_gets_what_its_xhana_needs_and_nothing_else_does() {
    let exe = std::env::current_exe().unwrap();
    let runtime = AcpRuntime::new([adapter("probe", &[exe.to_str().unwrap()])]);
    let bin = exe.parent().unwrap().to_path_buf();
    // Before the host is up, nothing is handed out.
    assert!(runtime.agent_as("probe", Some("secret"), None).unwrap().config().environment().is_empty());
    runtime.set_xhana(Xhana { host: "127.0.0.1:47831".into(), bin: Some(bin.clone()) });
    let agent = runtime.agent_as("probe", Some("secret"), None).unwrap();
    let env = agent.config().environment();
    assert_eq!(env.get(XHANA_SESSION).map(String::as_str), Some("secret"));
    assert_eq!(env.get(XHANA_HOST).map(String::as_str), Some("127.0.0.1:47831"));
    assert!(env.get(XHANA_BIN).is_some_and(|b| std::path::Path::new(b).parent() == Some(bin.as_path())));
    assert_eq!(std::env::split_paths(&env["PATH"]).next(), Some(bin));
    // A session with no seat, or a short-lived probe, gets none of it.
    assert!(runtime.agent_as("probe", None, None).unwrap().config().environment().is_empty());
}

#[test]
fn an_account_points_the_agent_at_its_folder_where_the_agent_can_be() {
    let home = std::env::temp_dir().join("loom-account-claude-1");
    let runtime = AcpRuntime::default();
    let env = |key| {
        let mut env = std::collections::HashMap::new();
        runtime.account_env(key, &home, |name, value| { env.insert(name.to_owned(), value.to_owned()); }).then_some(env)
    };
    let native = env("claude").unwrap();
    assert_eq!(native.get("CLAUDE_CONFIG_DIR"), Some(&home.display().to_string()));
    assert!(env("codex").unwrap().contains_key("CODEX_HOME"));
    // Antigravity keeps one sign-in for the whole computer: no account but its own.
    assert_eq!(env("antigravity"), None);
    let providers = runtime.providers::<Vec<u8>>().collect::<Vec<_>>();
    let login = |key: &str| providers.iter().find(|p| p.key == key).unwrap().login.as_deref();
    assert_eq!(login("claude"), Some("claude auth login"));
    assert_eq!(login("antigravity"), None);
    // An agent with no accounts asked to start on one is not started on its own sign-in instead.
    let exe = std::env::current_exe().unwrap();
    let probe = AcpRuntime::new([adapter("probe", &[exe.to_str().unwrap()])]);
    assert!(matches!(probe.agent_as("probe", None, Some(&home)), Err(AgentError::Missing)));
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
async fn parking_one_connection_preserves_the_other_for_quota() {
    let links = QuotaLinks::default();
    let (a, _) = open(mock(), Arc::new(Record::default())).await.unwrap();
    let (b, _) = open(mock(), Arc::new(Record::default())).await.unwrap();
    lock(&links).insert("account".into(), vec![
        (a.shared.clone(), a.cx.clone()), (b.shared.clone(), b.cx.clone()),
    ]);
    assert!(!forget_link(&links, "account", &b.shared));
    assert!(Arc::ptr_eq(&lock(&links)["account"][0].0, &a.shared));
    assert!(forget_link(&links, "account", &a.shared));
    assert!(lock(&links).is_empty());
}

/// An agent that advertises `quota` and answers each `quota/status` with the next of `answers`, the
/// percentage used, or with no pool once they run out.
fn told(answers: &[f64]) -> impl ConnectTo<Client> {
    use agent_client_protocol::v1::schema::{QuotaCapabilities, QuotaMeter, QuotaPool, QuotaStatusResponse};
    let answers = Mutex::new(answers.to_vec().into_iter());
    agent_client_protocol::Agent
        .v1()
        .on_receive_request(
            async move |r: InitializeRequest, responder, _cx| {
                responder.respond(InitializeResponse::new(r.protocol_version).agent_capabilities(AcpCapabilities::new().quota(QuotaCapabilities::new())))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .on_receive_request(
            async move |_: QuotaStatusRequest, responder, _cx| {
                let pools = lock(&answers).next().map(|used| QuotaPool::new("plan", vec![QuotaMeter::new("5h").used_percent(used)]));
                responder.respond(QuotaStatusResponse::new(pools.into_iter().collect()))
            },
            agent_client_protocol::on_receive_request!(),
        )
}

/// Any agent, whatever its key: what it says when it connects decides, not a table.
#[tokio::test]
async fn usage_is_asked_of_any_agent_that_says_it_tells_it() {
    let runtime = AcpRuntime::new([adapter("newcomer", &["no-such-adapter-dlite"]), adapter("plain", &["no-such-adapter-dlite"])]);
    let open = async |key: &str, agent: Result<_, ()>| {
        let track = Some((key.to_owned(), runtime.quota_links.clone(), runtime.pushed_quota.clone()));
        match agent {
            Ok(answers) => open_with_quota(told(answers), Arc::new(Unheard), track).await.unwrap(),
            Err(()) => open_with_quota(mock(), Arc::new(Unheard), track).await.unwrap(),
        }
    };
    let (newcomer, can) = open("newcomer", Ok(&[40.0])).await;
    assert!(can.quota);
    let used = |answer: Result<Option<Vec<QuotaWindow<String>>>, QuotaError>| answer.map(|windows| windows.map(|w| w.iter().map(|w| w.used_pct).collect::<Vec<_>>()));
    assert_eq!(used(runtime.fetch_quota("newcomer", None).await), Ok(Some(vec![40.0])));
    assert!(!runtime.quota_untold("newcomer"));
    drop(newcomer);
    let (_plain, can) = open("plain", Err(())).await;
    assert!(!can.quota);
    assert!(!lock(&runtime.quota_links).contains_key("plain"), "never asked: it did not say it tells it");
    assert_eq!(runtime.fetch_quota("plain", None).await, Ok(None));
}

/// As claude-agent-acp before its first turn: it advertises quota and has none to tell. That is not
/// taken for an answer, which would start another process at each poll.
#[tokio::test]
async fn an_open_session_with_no_usage_to_tell_yet_does_not_count_as_told() {
    let runtime = AcpRuntime::new([adapter("quiet", &["no-such-adapter-dlite"])]);
    lock(&runtime.quota_told).insert("quiet".into(), false);
    let track = ("quiet".to_owned(), runtime.quota_links.clone(), runtime.pushed_quota.clone());
    let (_handle, _) = open_with_quota(told(&[]), Arc::new(Unheard), Some(track)).await.unwrap();
    assert_eq!(runtime.fetch_quota("quiet", None).await, Ok(None));
    assert!(runtime.quota_untold("quiet"));
}

#[tokio::test]
async fn what_an_agent_pushed_ends_with_its_connection() {
    let window = || vec![QuotaWindow { label: "five_hour".to_owned(), scope: None, used_pct: 40.0, resets_at: None }];
    let runtime = AcpRuntime::new([adapter("metered", &["no-such-adapter-dlite"])]);
    lock(&runtime.pushed_quota).insert("metered".into(), window());
    assert_eq!(runtime.fetch_quota("metered", None).await, Ok(Some(window())));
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
