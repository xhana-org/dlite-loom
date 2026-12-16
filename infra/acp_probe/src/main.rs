//! Phase 0 probe: runs one ACP agent through init → new → (prompt) → (set option) → (cancel)
//! → restart → load, logging every response and notification as raw JSON lines.
//!
//! usage: acp_probe <label> <out_dir> <cwd> [--prompt] [--cancel] [--load] [--set id=value]... -- <command...>

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, InitializeRequest, LoadSessionRequest, NewSessionRequest,
    PromptRequest, RequestPermissionOutcome, RequestPermissionRequest, RequestPermissionResponse,
    SessionNotification, SetSessionConfigOptionRequest, TextContent,
};
use agent_client_protocol::{AcpAgent, Agent};
use serde_json::{Value, json};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Instant;

#[derive(Clone)]
struct Log {
    file: Arc<Mutex<std::fs::File>>,
    start: Instant,
    updates: Arc<Mutex<u32>>,
}

impl Log {
    fn put(&self, step: &str, data: Value) {
        let line = json!({ "ms": self.start.elapsed().as_millis() as u64, "step": step, "data": data });
        let mut f = self.file.lock().unwrap();
        let _ = writeln!(f, "{line}");
        eprintln!("[{:>6}ms] {step}", self.start.elapsed().as_millis());
    }
}

fn to_json<T: serde::Serialize>(v: &T) -> Value {
    serde_json::to_value(v).unwrap_or_else(|e| json!({ "serialize_error": e.to_string() }))
}

struct Args {
    label: String,
    out: PathBuf,
    cwd: PathBuf,
    prompt: bool,
    cancel: bool,
    load: bool,
    sets: Vec<(String, String)>,
    command: Vec<String>,
}

fn parse() -> Args {
    let mut it = std::env::args().skip(1);
    let label = it.next().expect("label");
    let out = PathBuf::from(it.next().expect("out"));
    let cwd = PathBuf::from(it.next().expect("cwd"));
    let (mut prompt, mut cancel, mut load, mut sets, mut command) = (false, false, false, vec![], vec![]);
    while let Some(a) = it.next() {
        match a.as_str() {
            "--prompt" => prompt = true,
            "--cancel" => cancel = true,
            "--load" => load = true,
            "--set" => {
                let kv = it.next().expect("id=value");
                let (k, v) = kv.split_once('=').expect("id=value");
                sets.push((k.into(), v.into()));
            }
            "--" => {
                command = it.by_ref().collect();
                break;
            }
            _ => panic!("unknown arg {a}"),
        }
    }
    Args { label, out, cwd, prompt, cancel, load, sets, command }
}

fn text(s: &str) -> Vec<ContentBlock> {
    vec![ContentBlock::Text(TextContent::new(s.to_owned()))]
}

/// One connection's run. Returns the session id it made or loaded.
async fn run(args: &Args, log: Log, phase: &'static str, load_id: Option<String>) -> Result<Option<String>, String> {
    let agent = AcpAgent::from_args(args.command.clone()).map_err(|e| format!("spawn: {e}"))?;
    let nlog = log.clone();
    let plog = log.clone();
    let endlog = log.clone();
    let cwd = args.cwd.clone();
    let spawned = Instant::now();
    let mut made: Option<String> = None;
    let made_ref = &mut made;
    let result = agent_client_protocol::Client
        .v1()
        .on_receive_notification(
            async move |n: SessionNotification, _cx| {
                *nlog.updates.lock().unwrap() += 1;
                nlog.put(&format!("{phase}.notify"), to_json(&n));
                Ok(())
            },
            agent_client_protocol::on_receive_notification!(),
        )
        .on_receive_request(
            async move |request: RequestPermissionRequest, responder, _c| {
                // Probe never grants anything: it records the prompt and cancels.
                plog.put(&format!("{phase}.permission_request"), to_json(&request));
                responder.respond(RequestPermissionResponse::new(RequestPermissionOutcome::Cancelled))
            },
            agent_client_protocol::on_receive_request!(),
        )
        .connect_with(agent, |cx: ConnectionTo<Agent>| async move {
            let t = Instant::now();
            let init = cx.send_request(InitializeRequest::new(ProtocolVersion::V1)).block_task().await;
            log.put(&format!("{phase}.initialize"), match &init {
                Ok(r) => json!({ "ok": to_json(r), "elapsed_ms": t.elapsed().as_millis() as u64, "since_spawn_ms": spawned.elapsed().as_millis() as u64 }),
                Err(e) => json!({ "err": format!("{e:?}") }),
            });
            let init = match init { Ok(i) => i, Err(_) => return Ok(()) };

            let session = if let Some(id) = load_id {
                if !init.agent_capabilities.load_session {
                    log.put(&format!("{phase}.load_skipped"), json!("loadSession=false"));
                    return Ok(());
                }
                *log.updates.lock().unwrap() = 0;
                let t = Instant::now();
                let r = cx.send_request(LoadSessionRequest::new(id.clone(), cwd.clone())).block_task().await;
                let replayed = *log.updates.lock().unwrap();
                log.put(&format!("{phase}.load"), match &r {
                    Ok(r) => json!({ "ok": to_json(r), "elapsed_ms": t.elapsed().as_millis() as u64, "replayed_updates": replayed }),
                    Err(e) => json!({ "err": format!("{e:?}") }),
                });
                if r.is_err() { return Ok(()); }
                id
            } else {
                let t = Instant::now();
                let r = cx.send_request(NewSessionRequest::new(cwd.clone())).block_task().await;
                log.put(&format!("{phase}.new"), match &r {
                    Ok(r) => json!({ "ok": to_json(r), "elapsed_ms": t.elapsed().as_millis() as u64 }),
                    Err(e) => json!({ "err": format!("{e:?}") }),
                });
                match r { Ok(r) => r.session_id.to_string(), Err(_) => return Ok(()) }
            };
            *made_ref = Some(session.clone());

            for (k, v) in &args.sets {
                let r = cx.send_request(SetSessionConfigOptionRequest::new(session.clone(), k.clone(), v.as_str())).block_task().await;
                log.put(&format!("{phase}.set_config_option"), match &r {
                    Ok(r) => json!({ "id": k, "value": v, "ok": to_json(r) }),
                    Err(e) => json!({ "id": k, "value": v, "err": format!("{e:?}") }),
                });
            }

            if args.prompt {
                let ask = if phase == "load" {
                    "What single word did you reply with in your previous answer in this conversation? Reply with that word only."
                } else {
                    Box::leak(std::env::var("PROBE_PROMPT").unwrap_or_else(|_| "Reply with exactly the word OK and nothing else. Do not use any tools.".into()).into_boxed_str())
                };
                let t = Instant::now();
                let r = cx.send_request(PromptRequest::new(session.clone(), text(ask))).block_task().await;
                log.put(&format!("{phase}.prompt"), match &r {
                    Ok(r) => json!({ "ok": to_json(r), "elapsed_ms": t.elapsed().as_millis() as u64 }),
                    Err(e) => json!({ "err": format!("{e:?}") }),
                });
            }

            if args.cancel && phase == "first" {
                let sent = cx.send_request(PromptRequest::new(
                    session.clone(),
                    text("Write the numbers from 1 to 400, one per line, slowly. Do not use any tools."),
                ));
                let cancel_cx = cx.clone();
                let sid = session.clone();
                let clog = log.clone();
                let canceller = async move {
                    tokio::time::sleep(std::time::Duration::from_secs(4)).await;
                    clog.put("first.cancel_sent", json!(null));
                    let _ = cancel_cx.send_notification(CancelNotification::new(sid));
                };
                let t = Instant::now();
                let (r, ()) = tokio::join!(sent.block_task(), canceller);
                log.put("first.cancel_prompt", match &r {
                    Ok(r) => json!({ "ok": to_json(r), "elapsed_ms": t.elapsed().as_millis() as u64 }),
                    Err(e) => json!({ "err": format!("{e:?}") }),
                });
            }
            Ok(())
        })
        .await;
    endlog.put(&format!("{phase}.closed"), json!({ "result": format!("{result:?}") }));
    Ok(made)
}

#[tokio::main]
async fn main() {
    let args = parse();
    std::fs::create_dir_all(&args.out).unwrap();
    let file = std::fs::File::create(args.out.join(format!("{}.jsonl", args.label))).unwrap();
    let log = Log { file: Arc::new(Mutex::new(file)), start: Instant::now(), updates: Default::default() };
    log.put("command", json!(args.command));

    let first = tokio::time::timeout(std::time::Duration::from_secs(240), run(&args, log.clone(), "first", None)).await;
    let id = match first {
        Ok(Ok(id)) => id,
        Ok(Err(e)) => { log.put("first.error", json!(e)); None }
        Err(_) => { log.put("first.timeout", json!(240)); None }
    };
    if args.load {
        if let Some(id) = id {
            let second = tokio::time::timeout(std::time::Duration::from_secs(240), run(&args, log.clone(), "load", Some(id))).await;
            if let Err(_) | Ok(Err(_)) = second {
                log.put("load.error", json!(format!("{:?}", second.map(|r| r.err()))));
            }
        }
    }
    log.put("done", json!(null));
}
