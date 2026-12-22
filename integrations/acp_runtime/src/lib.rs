//! Coding agents over the Agent Client Protocol, through the official Rust SDK: starts an agent's
//! adapter process, keeps its connection, and turns its messages into `loom_contract` updates.
//! Implements `AgentRuntime`; which session to open and what to send is the caller's.

mod adapters;
mod models;
mod quota;
mod rules;
mod runtime;
mod updates;
#[cfg(test)]
mod tests;

pub use adapters::{Adapter, builtin, find};
pub use rules::{CommandRules, RulesError, XHANA_RULE};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, DeleteSessionRequest, ImageContent, InitializeRequest, LoadSessionRequest,
    LoadSessionResponse, NewSessionRequest, NewSessionResponse, PromptRequest, QuotaStatusRequest, QuotaStatusUpdateNotification, RequestPermissionOutcome,
    RequestPermissionRequest, RequestPermissionResponse, ResourceLink, SelectedPermissionOutcome,
    SessionConfigOption, SessionConfigOptionValue, SessionId, SessionNotification, SessionOptionsRequest, SetSessionConfigOptionRequest, TextContent,
};
use agent_client_protocol::{AcpAgent, AcpAgentConfig, Agent, Client, ConnectTo, ErrorCode, UntypedMessage};
use loom_contract::{
    Agent as ContractAgent, AgentCapabilities, AgentError, AgentHandle, AgentRuntime, AgentSink, AgentUpdate,
    ConfigValue, PermissionChoice, PromptBlock, QuotaError, QuotaWindow, Runtime, TurnEnd, XHANA_BIN, XHANA_HOST, XHANA_SESSION,
};
use models::Models;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tokio::sync::oneshot;

type Error = AgentError<String>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Starts agents from their adapters: the built-in ones, and the user's by key.
#[derive(Clone)]
pub struct AcpRuntime {
    adapters: Arc<Mutex<Vec<Adapter>>>,
    /// Live connections that advertised ACP `quota` capability, by agent and account (`link_key`).
    quota_links: Arc<Mutex<HashMap<String, ConnectionTo<Agent>>>>,
    /// Latest pushed `quota/status_update` snapshot, by agent and account (`link_key`).
    pushed_quota: Arc<Mutex<HashMap<String, Vec<QuotaWindow<String>>>>>,
    /// Whether an adapter advertised ACP `quota` on its last probe.
    quota_supported: Arc<Mutex<HashMap<String, bool>>>,
    /// Where a session's `xhana` reaches the host, once the host is up.
    xhana: Arc<Mutex<Option<Xhana>>>,
}

/// What an adapter's environment holds for its agent's `xhana` commands.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Xhana {
    /// The host's loopback address, `127.0.0.1:<port>`.
    pub host: String,
    /// The folder `xhana` is in, put first on the adapter's PATH; None when it is not installed
    /// beside the app (the agent then finds none).
    pub bin: Option<PathBuf>,
    /// A folder of the app's own where the WSL shim of `xhana` is kept.
    pub shims: PathBuf,
}

impl Default for AcpRuntime {
    fn default() -> Self {
        Self::new([])
    }
}

impl AcpRuntime {
    /// The built-in adapters, with `custom` ones replacing a built-in of the same key or adding one.
    pub fn new(custom: impl IntoIterator<Item = Adapter>) -> Self {
        let runtime = Self {
            adapters: Arc::new(Mutex::new(Vec::new())),
            quota_links: Arc::new(Mutex::new(HashMap::new())),
            pushed_quota: Arc::new(Mutex::new(HashMap::new())),
            quota_supported: Arc::new(Mutex::new(HashMap::new())),
            xhana: Arc::new(Mutex::new(None)),
        };
        runtime.set_custom(custom);
        runtime
    }

    /// True if this agent was probed and did not advertise ACP `quota`.
    pub fn quota_unsupported(&self, agent: ContractAgent) -> bool {
        lock(&self.quota_supported).get(agent.key()) == Some(&false)
    }

    /// Reads an agent's quota over ACP (`quota/status`). Returns `Ok(None)` when the adapter is
    /// not installed or does not advertise the ACP `quota` capability so callers can fall back.
    /// `home`: the folder of the account to read, None for the agent's own.
    pub async fn fetch_quota(&self, agent: ContractAgent, runtime: Runtime, home: Option<&Path>) -> Result<Option<Vec<QuotaWindow<String>>>, QuotaError> {
        let link = link_key(agent.key(), home);
        let key = link.as_str();
        // 1. Prefer an existing live connection for this agent that supports `quota/status`.
        let existing = lock(&self.quota_links).get(key).cloned();
        if let Some(cx) = existing {
            match tokio::time::timeout(Duration::from_secs(10), cx.send_request(QuotaStatusRequest::new()).block_task()).await {
                Ok(Ok(resp)) => {
                    lock(&self.quota_supported).insert(agent.key().to_owned(), true);
                    let windows = quota::windows_from_pools(&resp.pools);
                    if !windows.is_empty() {
                        lock(&self.pushed_quota).insert(key.to_owned(), windows.clone());
                        return Ok(Some(windows));
                    }
                    eprintln!("[quota] acp({key}) live quota/status returned empty pools");
                }
                Ok(Err(e)) if e.code == ErrorCode::AUTH_REQUIRED => {
                    eprintln!("[quota] acp({key}) live quota/status auth required: {}", message(&e));
                    return Err(QuotaError::SignedOut);
                }
                Ok(Err(e)) => {
                    eprintln!("[quota] acp({key}) live quota/status rpc error ({:?}): {}", e.code, message(&e));
                    lock(&self.quota_links).remove(key);
                }
                Err(_) => {
                    eprintln!("[quota] acp({key}) live quota/status timed out after 10s");
                    lock(&self.quota_links).remove(key);
                }
            }
        }
        // 2. If a live session recently pushed `quota/status_update`, return it.
        if let Some(windows) = lock(&self.pushed_quota).get(key).cloned().filter(|w| !w.is_empty()) {
            return Ok(Some(windows));
        }
        // Skip spawning a short-lived ACP adapter if we already know it doesn't return quota without a session.
        if self.quota_unsupported(agent) {
            return Ok(None);
        }
        // 3. Otherwise open a short-lived ACP connection and query `quota/status`.
        let Ok(transport) = self.agent_as(agent.key(), runtime, None, home) else {
            return Ok(None);
        };
        let result = tokio::time::timeout(Duration::from_secs(12), fetch_quota_over(key, transport)).await;
        match result {
            Ok(Ok(Some(windows))) if !windows.is_empty() => {
                lock(&self.quota_supported).insert(agent.key().to_owned(), true);
                Ok(Some(windows))
            }
            Ok(Ok(Some(_))) => {
                // Adapters like claude-agent-acp advertise `quota` but only populate pools when a
                // live session exists. Mark short-lived probing unsupported so we fall back cleanly
                // without respawning on every poll; live sessions still use `quota_links` above.
                eprintln!("[quota] acp({key}) short-lived quota/status returned empty pools; falling back");
                lock(&self.quota_supported).insert(agent.key().to_owned(), false);
                Ok(None)
            }
            Ok(Ok(None)) => {
                lock(&self.quota_supported).insert(agent.key().to_owned(), false);
                Ok(None)
            }
            Ok(Err(e)) => Err(e),
            Err(_) => {
                eprintln!("[quota] acp({key}) short-lived quota/status timed out after 12s");
                Err(QuotaError::Failed)
            }
        }
    }

    /// Replaces the user's adapters; sessions started from then on use them.
    pub fn set_custom(&self, custom: impl IntoIterator<Item = Adapter>) {
        let mut adapters = builtin();
        for adapter in custom {
            adapters.retain(|a| a.key != adapter.key);
            adapters.push(adapter);
        }
        *lock(&self.adapters) = adapters;
    }

    /// Every agent it can start, built-in ones first.
    pub fn adapters(&self) -> Vec<Adapter> {
        lock(&self.adapters).clone()
    }

    /// Lets sessions started from now on reach the host with `xhana`, and keeps the shim a runtime
    /// may call it through.
    pub fn set_xhana(&self, xhana: Xhana) {
        let shim = xhana.shims.join("xhana");
        if std::fs::read_to_string(&shim).ok().as_deref() != Some(runtime::SHIM) {
            let _ = std::fs::create_dir_all(&xhana.shims).and_then(|()| std::fs::write(&shim, runtime::SHIM));
        }
        *lock(&self.xhana) = Some(xhana);
    }

    /// The adapter for `key`, started as `runtime` starts it; with `caller`, its environment lets
    /// the agent's `xhana` act as that session; with `home`, its agent signs in with the account
    /// kept there (`Missing` for an agent that cannot be pointed at one).
    fn agent_as(&self, key: &str, runtime: Runtime, caller: Option<&str>, home: Option<&Path>) -> Result<AcpAgent, Error> {
        let adapter = lock(&self.adapters).iter().find(|a| a.key == key).cloned().ok_or(AgentError::Missing)?;
        if !runtime::offered(runtime) {
            return Err(AgentError::Missing);
        }
        let account = match home {
            None => None,
            Some(home) => Some((adapter.accounts.ok_or(AgentError::Missing)?.folder, home)),
        };
        let line = adapter.line(runtime);
        let (program, args) = line.split_first().ok_or(AgentError::Missing)?;
        let program = find(program).ok_or(AgentError::Missing)?;
        let xhana = caller.zip(lock(&self.xhana).clone());
        let config = launch_env(runtime, xhana, account).into_iter()
            .fold(AcpAgentConfig::new(program).args(args), |config, (name, value)| config.env(name, value));
        Ok(AcpAgent::new(config))
    }

}

/// What an adapter in `runtime` is handed: with a caller and the host's `xhana`, what its agent's
/// `xhana` needs to act as that session; with an account, the variable naming the folder its agent
/// signs in from. A runtime that passes on only some variables is told which, each path marked.
fn launch_env(runtime: Runtime, xhana: Option<(&str, Xhana)>, account: Option<(&str, &Path)>) -> Vec<(String, String)> {
    let row = runtime::row(runtime);
    // Each variable set, and whether it is a path.
    let mut set: Vec<(String, String, bool)> = Vec::new();
    let mut path_var = None;
    if let Some((caller, xhana)) = xhana {
        set.push((XHANA_SESSION.to_owned(), caller.to_owned(), false));
        set.push((XHANA_HOST.to_owned(), xhana.host, false));
        if let Some(bin) = xhana.bin {
            let exe = bin.join(if cfg!(windows) { "xhana.exe" } else { "xhana" });
            set.push((XHANA_BIN.to_owned(), exe.display().to_string(), true));
            let path = std::env::var_os("PATH").unwrap_or_default();
            let first = row.shim.then_some(xhana.shims).into_iter().chain([bin]);
            path_var = std::env::join_paths(first.chain(std::env::split_paths(&path))).ok();
        }
    }
    if let Some((name, home)) = account {
        set.push((name.to_owned(), home.display().to_string(), true));
    }
    let mut env: Vec<(String, String)> = Vec::new();
    if let Some(list) = row.forward.filter(|_| !set.is_empty()) {
        let items: Vec<String> = set.iter().map(|(name, _, path)| if *path { format!("{name}/p") } else { name.clone() }).collect();
        let items = items.join(":");
        let value = std::env::var(list).ok().filter(|v| !v.is_empty()).map_or_else(|| items.clone(), |v| format!("{v}:{items}"));
        env.push((list.to_owned(), value));
    }
    env.extend(set.into_iter().map(|(name, value, _)| (name, value)));
    env.extend(path_var.map(|path| ("PATH".to_owned(), path.to_string_lossy().into_owned())));
    env
}

/// What a live connection and its pushed quota are kept under: the agent, and the account folder
/// it signs in from when it is not its own.
fn link_key(key: &str, home: Option<&Path>) -> String {
    home.map_or_else(|| key.to_owned(), |home| format!("{key}@{}", home.display()))
}

impl AgentRuntime for AcpRuntime {
    type Text = String;
    type Directory = Path;
    type Handle = AcpHandle;

    fn connect<K: AgentSink>(&self, key: &str, runtime: Runtime, caller: Option<&str>, home: Option<&Path>, sink: K) -> impl Future<Output = Result<(AcpHandle, AgentCapabilities), Error>> + Send {
        let agent = self.agent_as(key, runtime, caller, home);
        let key = link_key(key, home);
        let quota_links = self.quota_links.clone();
        let pushed_quota = self.pushed_quota.clone();
        async move { open_with_quota(agent?, Arc::new(sink), Some((key, quota_links, pushed_quota))).await }
    }

    fn knows(&self, key: &str) -> bool {
        lock(&self.adapters).iter().any(|a| a.key == key)
    }

    fn shown(&self, key: &str) -> bool {
        lock(&self.adapters).iter().any(|a| a.key == key && a.shown)
    }

    fn installed<F: FnMut(&str)>(&self, runtime: impl Fn(&str) -> Runtime, mut each: F) {
        lock(&self.adapters).iter().filter(|a| a.installed(runtime(&a.key))).for_each(|a| each(&a.key));
    }

    fn takes_accounts(&self, key: &str) -> bool {
        lock(&self.adapters).iter().any(|a| a.key == key && a.accounts.is_some())
    }

    fn account_env<F: FnMut(&str, &str)>(&self, key: &str, runtime: Runtime, home: &Path, mut each: F) -> bool {
        let Some(folder) = lock(&self.adapters).iter().find(|a| a.key == key).and_then(|a| a.accounts).map(|a| a.folder) else { return false };
        launch_env(runtime, None, Some((folder, home))).iter().for_each(|(name, value)| each(name, value));
        true
    }

    fn offers(&self, runtime: Runtime) -> bool {
        runtime::offered(runtime)
    }
}

/// Answers one permission request with a choice's id, or declines it (None).
type Answer = Box<dyn FnOnce(Option<String>) + Send>;

/// What the connection's task and the handle share.
#[derive(Default)]
struct Shared {
    /// Unanswered permission requests.
    permissions: Mutex<HashMap<u64, Answer>>,
    next: AtomicU64,
    ended: AtomicBool,
}

impl Shared {
    fn error(&self, e: agent_client_protocol::Error) -> Error {
        if self.ended.load(Ordering::SeqCst) {
            return AgentError::Ended;
        }
        if let Some(rate_limited) = rate_limit_error(&e) {
            return rate_limited;
        }
        match e.code {
            ErrorCode::AUTH_REQUIRED => AgentError::SignedOut(message(&e)),
            ErrorCode::INVALID_PARAMS => AgentError::Refused(message(&e)),
            _ => AgentError::Failed(message(&e)),
        }
    }
}

fn rate_limit_error(e: &agent_client_protocol::Error) -> Option<Error> {
    let data = e.data.as_ref()?.as_object()?;
    let is_rate_limit = data.get("errorKind").and_then(|v| v.as_str()) == Some("rate_limit")
        || data.contains_key("rateLimit");
    if !is_rate_limit {
        return None;
    }
    let rl = data.get("rateLimit").and_then(|v| v.as_object());
    let resets_at = rl
        .and_then(|r| r.get("resetsAt").and_then(|v| v.as_i64()))
        .or_else(|| data.get("resetsAt").and_then(|v| v.as_i64()))
        .or_else(|| data.get("resetsAt").and_then(|v| v.as_str()).and_then(quota::parse_iso))
        .filter(|&at| at > 0);
    let window = data
        .get("meterId")
        .and_then(|v| v.as_str())
        .or_else(|| rl.and_then(|r| r.get("rateLimitType").and_then(|v| v.as_str())))
        .map(str::to_owned);
    Some(AgentError::RateLimited { resets_at, window })
}

/// What the agent said went wrong. An error it did not word itself comes as its kind alone
/// ("Internal error"), the reason beside it: a string, or the `details` of an object.
fn message(e: &agent_client_protocol::Error) -> String {
    let reason = e.data.as_ref().and_then(|data| data.as_str().or_else(|| data.get("details")?.as_str()));
    match reason.filter(|reason| !reason.is_empty()) {
        Some(reason) => format!("{}: {reason}", e.message),
        None => e.message.clone(),
    }
}

/// Runs a connection to `transport` on its own task and initializes it. The task ends when the
/// agent goes away or the handle is dropped.
#[cfg_attr(not(test), allow(dead_code))]
async fn open<T: ConnectTo<Client> + Send + 'static>(transport: T, sink: Arc<dyn AgentSink>) -> Result<(AcpHandle, AgentCapabilities), Error> {
    open_with_quota(transport, sink, None).await
}

type QuotaTrack = (
    String,
    Arc<Mutex<HashMap<String, ConnectionTo<Agent>>>>,
    Arc<Mutex<HashMap<String, Vec<QuotaWindow<String>>>>>,
);

async fn open_with_quota<T: ConnectTo<Client> + Send + 'static>(
    transport: T,
    sink: Arc<dyn AgentSink>,
    quota_track: Option<QuotaTrack>,
) -> Result<(AcpHandle, AgentCapabilities), Error> {
    let shared = Arc::new(Shared::default());
    let (ready, connected) = oneshot::channel::<Result<ConnectionTo<Agent>, String>>();
    let ready = Arc::new(Mutex::new(Some(ready)));
    let (close, closed) = oneshot::channel::<()>();

    let (task_sink, task_shared, task_ready) = (sink.clone(), shared.clone(), ready.clone());
    let push_target = quota_track.as_ref().map(|(k, _, q)| (k.clone(), q.clone()));
    let cleanup_link = quota_track.as_ref().map(|(k, links, _)| (k.clone(), links.clone()));
    tokio::spawn(async move {
        let (notes, asks, asked) = (task_sink.clone(), task_sink.clone(), task_shared.clone());
        let result = Client
            .v1()
            .name("dlite-loom")
            .on_receive_notification(
                async move |n: SessionNotification, _cx| {
                    updates::forward(&*notes, &n.update);
                    Ok(())
                },
                agent_client_protocol::on_receive_notification!(),
            )
            .on_receive_notification(
                async move |n: QuotaStatusUpdateNotification, _cx| {
                    if let Some((key, store)) = &push_target {
                        let windows = quota::windows_from_pools(&n.pools);
                        lock(store).insert(key.clone(), windows);
                    }
                    Ok(())
                },
                agent_client_protocol::on_receive_notification!(),
            )
            .on_receive_request(
                async move |request: RequestPermissionRequest, responder, _cx| {
                    let id = asked.next.fetch_add(1, Ordering::SeqCst);
                    lock(&asked.permissions).insert(id, Box::new(move |choice: Option<String>| {
                        let outcome = match choice {
                            Some(choice) => RequestPermissionOutcome::Selected(SelectedPermissionOutcome::new(choice)),
                            None => RequestPermissionOutcome::Cancelled,
                        };
                        let _ = responder.respond(RequestPermissionResponse::new(outcome));
                    }));
                    let choices: Vec<_> = request.options.iter().map(|o| PermissionChoice {
                        id: &o.option_id.0,
                        name: &o.name,
                        kind: updates::permission_kind(o.kind),
                    }).collect();
                    asks.update(AgentUpdate::Permission { request: id, tool: &updates::json(&request.tool_call), choices: &choices });
                    Ok(())
                },
                agent_client_protocol::on_receive_request!(),
            )
            .connect_with(transport, async move |cx: ConnectionTo<Agent>| {
                if let Some(ready) = lock(&task_ready).take() {
                    let _ = ready.send(Ok(cx.clone()));
                }
                // Until the handle is dropped or the agent stops talking (its process ended).
                tokio::select! {
                    _ = closed => {}
                    () = cx.incoming_closed() => {}
                }
                Ok(())
            })
            .await;
        if let Some((key, links)) = cleanup_link {
            lock(&links).remove(&key);
        }
        task_shared.ended.store(true, Ordering::SeqCst);
        lock(&task_shared.permissions).clear();
        let error = result.err().map(|e| message(&e));
        match lock(&ready).take() {
            Some(ready) => drop(ready.send(Err(error.unwrap_or_else(|| "closed".into())))),
            None => task_sink.update(AgentUpdate::Ended { error: error.as_deref() }),
        }
    });

    let cx = connected.await.map_err(|_| AgentError::Ended)?.map_err(AgentError::Failed)?;
    let init = cx.send_request(InitializeRequest::new(ProtocolVersion::V1)).block_task().await.map_err(|e| shared.error(e))?;
    let caps = &init.agent_capabilities;
    if caps.quota.is_some()
        && let Some((key, links, _)) = quota_track
    {
        lock(&links).insert(key, cx.clone());
    }
    let capabilities = AgentCapabilities {
        load_session: caps.load_session,
        delete_session: caps.session_capabilities.delete.is_some(),
        session_options: caps.session_capabilities.options.is_some(),
        image: caps.prompt_capabilities.image,
        embedded_context: caps.prompt_capabilities.embedded_context,
    };
    Ok((AcpHandle { cx, sink, shared, session: Mutex::new(None), models: Mutex::new(None), _close: close }, capabilities))
}

async fn fetch_quota_over<T: ConnectTo<Client> + Send + 'static>(
    key: &str,
    transport: T,
) -> Result<Option<Vec<QuotaWindow<String>>>, QuotaError> {
    let (ready, connected) = oneshot::channel::<Result<ConnectionTo<Agent>, String>>();
    let ready = Arc::new(Mutex::new(Some(ready)));
    let (close, closed) = oneshot::channel::<()>();
    let task_ready = ready.clone();
    tokio::spawn(async move {
        let result = Client
            .v1()
            .name("dlite-loom")
            .connect_with(transport, async move |cx: ConnectionTo<Agent>| {
                if let Some(ready) = lock(&task_ready).take() {
                    let _ = ready.send(Ok(cx.clone()));
                }
                tokio::select! {
                    _ = closed => {}
                    () = cx.incoming_closed() => {}
                }
                Ok(())
            })
            .await;
        if let Some(ready) = lock(&ready).take() {
            let reason = result.err().map(|e| message(&e)).unwrap_or_else(|| "connection closed before ready".into());
            let _ = ready.send(Err(reason));
        }
    });
    let cx = match connected.await {
        Ok(Ok(cx)) => cx,
        Ok(Err(reason)) => {
            eprintln!("[quota] acp({key}) connect failed: {reason}");
            return Err(QuotaError::Failed);
        }
        Err(_) => {
            eprintln!("[quota] acp({key}) connect task ended unexpectedly");
            return Err(QuotaError::Failed);
        }
    };
    let init = cx.send_request(InitializeRequest::new(ProtocolVersion::V1)).block_task().await.map_err(|e| {
        eprintln!("[quota] acp({key}) initialize failed ({:?}): {}", e.code, message(&e));
        if e.code == ErrorCode::AUTH_REQUIRED { QuotaError::SignedOut } else { QuotaError::Failed }
    })?;
    if init.agent_capabilities.quota.is_none() {
        drop(close);
        return Ok(None);
    }
    let resp = cx.send_request(QuotaStatusRequest::new()).block_task().await.map_err(|e| {
        eprintln!("[quota] acp({key}) quota/status failed ({:?}): {}", e.code, message(&e));
        if e.code == ErrorCode::AUTH_REQUIRED { QuotaError::SignedOut } else { QuotaError::Failed }
    })?;
    drop(close);
    Ok(Some(quota::windows_from_pools(&resp.pools)))
}

/// A connected agent. Dropping it closes the connection, which ends the adapter process.
pub struct AcpHandle {
    cx: ConnectionTo<Agent>,
    sink: Arc<dyn AgentSink>,
    shared: Arc<Shared>,
    session: Mutex<Option<SessionId>>,
    /// The session's models, from an agent that gives them in place of config options.
    models: Mutex<Option<Models>>,
    _close: oneshot::Sender<()>,
}

impl AcpHandle {
    fn session(&self) -> Result<SessionId, Error> {
        lock(&self.session).clone().ok_or_else(|| AgentError::Failed("no session".into()))
    }

    async fn ask(&self, method: &str, params: impl Serialize) -> Result<serde_json::Value, Error> {
        let request = UntypedMessage::new(method, params).map_err(|e| self.shared.error(e))?;
        self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))
    }

    /// Sends a request that opens a session: its answer, with the models that came in place of config options.
    async fn open<T: DeserializeOwned>(&self, method: &str, request: impl Serialize) -> Result<(T, Option<Models>), Error> {
        let answer = self.ask(method, request).await?;
        let models = answer.get("models").and_then(|m| Models::deserialize(m).ok());
        Ok((serde_json::from_value(answer).map_err(|e| AgentError::Failed(e.to_string()))?, models))
    }

    /// Keeps the session that opened and passes on its options.
    fn opened(&self, session: SessionId, options: Option<Vec<SessionConfigOption>>, models: Option<Models>) {
        *lock(&self.session) = Some(session);
        let models = models.filter(|_| options.is_none());
        if let Some(options) = options.or_else(|| models.as_ref().map(|m| vec![m.option()])) {
            updates::options(&*self.sink, &options);
        }
        *lock(&self.models) = models;
    }

    /// Puts the session on a model of an agent that gives [`Models`].
    async fn set_model(&self, session: SessionId, model: &str) -> Result<(), Error> {
        self.ask("session/set_model", serde_json::json!({ "sessionId": session, "modelId": model })).await?;
        if let Some(models) = &mut *lock(&self.models) {
            models.current_model_id = model.to_owned();
            updates::options(&*self.sink, &[models.option()]);
        }
        Ok(())
    }
}

/// `file:///C:/dir/a.rs` for `C:\dir\a.rs`, `file:///dir/a.rs` for `/dir/a.rs`.
fn file_uri(path: &str) -> String {
    let path = path.replace('\\', "/");
    if path.starts_with('/') { format!("file://{path}") } else { format!("file:///{path}") }
}

fn content(block: &PromptBlock<'_>) -> ContentBlock {
    match *block {
        PromptBlock::Text(text) => ContentBlock::Text(TextContent::new(text)),
        PromptBlock::Image { mime, data } => ContentBlock::Image(ImageContent::new(data, mime)),
        PromptBlock::File { path, name } => ContentBlock::ResourceLink(ResourceLink::new(name, file_uri(path))),
    }
}

impl AgentHandle for AcpHandle {
    type Text = String;
    type Directory = Path;

    fn new_session(&self, directory: &Path) -> impl Future<Output = Result<String, Error>> + Send {
        let request = NewSessionRequest::new(directory);
        async move {
            let (opened, models): (NewSessionResponse, _) = self.open("session/new", request).await?;
            self.opened(opened.session_id.clone(), opened.config_options, models);
            Ok(opened.session_id.0.to_string())
        }
    }

    fn load_session(&self, id: &str, directory: &Path) -> impl Future<Output = Result<(), Error>> + Send {
        let request = LoadSessionRequest::new(id.to_owned(), directory);
        async move {
            let (loaded, models): (LoadSessionResponse, _) = self.open("session/load", &request).await?;
            self.opened(request.session_id, loaded.config_options, models);
            Ok(())
        }
    }

    fn delete_session(&self, id: &str) -> impl Future<Output = Result<(), Error>> + Send {
        let request = DeleteSessionRequest::new(id.to_owned());
        async move {
            self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))?;
            let mut current = lock(&self.session);
            if current.as_ref().is_some_and(|s| s.0.as_ref() == id) {
                *current = None;
            }
            Ok(())
        }
    }

    fn session_options(&self, directory: &Path) -> impl Future<Output = Result<(), Error>> + Send {
        let request = SessionOptionsRequest::new(directory);
        async move {
            let resp = self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))?;
            if let Some(options) = &resp.config_options {
                updates::options(&*self.sink, options);
            }
            Ok(())
        }
    }

    fn prompt(&self, blocks: &[PromptBlock<'_>]) -> impl Future<Output = Result<TurnEnd, Error>> + Send {
        let blocks: Vec<ContentBlock> = blocks.iter().map(content).collect();
        async move {
            let request = PromptRequest::new(self.session()?, blocks);
            let done = self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))?;
            Ok(TurnEnd { stop: updates::stop(done.stop_reason), usage: done.usage.as_ref().map(updates::usage) })
        }
    }

    fn cancel(&self) {
        if let Ok(session) = self.session() {
            let _ = self.cx.send_notification(CancelNotification::new(session));
        }
        let waiting: Vec<_> = lock(&self.shared.permissions).drain().map(|(_, answer)| answer).collect();
        for answer in waiting {
            answer(None);
        }
    }

    fn set_option(&self, id: &str, value: ConfigValue<'_>) -> impl Future<Output = Result<(), Error>> + Send {
        let session = self.session();
        let id = id.to_owned();
        let value: SessionConfigOptionValue = match value {
            ConfigValue::Choice(choice) => choice.into(),
            ConfigValue::Flag(flag) => flag.into(),
        };
        async move {
            let (session, own_list) = (session?, lock(&self.models).is_some());
            if let Some(model) = value.as_value_id().filter(|_| own_list) {
                return self.set_model(session, &model.0).await;
            }
            let request = SetSessionConfigOptionRequest::new(session, id, value);
            let set = self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))?;
            updates::options(&*self.sink, &set.config_options);
            Ok(())
        }
    }

    fn answer(&self, request: u64, choice: Option<&str>) {
        if let Some(answer) = lock(&self.shared.permissions).remove(&request) {
            answer(choice.map(str::to_owned));
        }
    }
}
