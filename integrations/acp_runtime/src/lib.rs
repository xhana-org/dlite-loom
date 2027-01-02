//! Coding agents over the Agent Client Protocol, through the official Rust SDK: starts an agent's
//! adapter process, keeps its connection, and turns its messages into `loom_contract` updates.
//! Implements `AgentRuntime`; which session to open and what to send is the caller's.

mod adapters;
mod needs;
mod quota;
mod rules;
mod sign_in;
mod updates;
#[cfg(test)]
mod tests;

pub use adapters::{Adapter, KEYS, builtin, find};
pub use needs::{Need, need};
pub use sign_in::{Terminal, Way};
pub use rules::{CommandRules, RulesError, XHANA_RULE};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    AuthCapabilities, AuthMethod, AuthMethodId, AuthenticateRequest, ClientCapabilities,
    CancelNotification, ContentBlock, DeleteSessionRequest, ImageContent, InitializeRequest, LoadSessionRequest,
    NewSessionRequest, PromptRequest, QuotaStatusRequest, QuotaStatusUpdateNotification, RequestPermissionOutcome,
    RequestPermissionRequest, RequestPermissionResponse, ResourceLink, SelectedPermissionOutcome,
    SessionConfigOptionValue, SessionId, SessionNotification, SessionOptionsRequest, SetSessionConfigOptionRequest,
    SystemPrompt, SystemPromptMode, TextContent,
};
use agent_client_protocol::{AcpAgent, AcpAgentConfig, Agent, Client, ConnectTo, ErrorCode};
use loom_contract::{
    AgentCapabilities, AgentError, AgentHandle, AgentRuntime, AgentSink, AgentUpdate,
    ConfigValue, PermissionChoice, PromptBlock, Provider, QuotaError, QuotaWindow, TurnEnd, XHANA_BIN, XHANA_HOST, XHANA_SESSION,
};
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;
use tokio::sync::oneshot;

type Error = AgentError<String>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A copyable reference built from the shipped adapters, without user commands or credentials.
pub fn default_settings() -> serde_json::Value {
    let mut document = serde_json::json!({"$schema":"./acp.schema.json", "agents":{}});
    for agent in builtin() {
        let (command, args) = agent.command.split_first().expect("built-in executable");
        let env: std::collections::BTreeMap<_, _> = agent.env.into_iter().collect();
        document["agents"][&agent.key] = serde_json::json!({
            "name": agent.name, "command": command, "args": args, "env": env
        });
    }
    document
}

/// Starts agents from their adapters: the built-in ones, and the user's by key.
#[derive(Clone)]
pub struct AcpRuntime {
    adapters: Arc<Mutex<Vec<Adapter>>>,
    /// Live connections that advertised ACP `quota` capability, by agent and account (`link_key`).
    quota_links: QuotaLinks,
    /// Latest `quota/status_update` a live connection pushed, by agent and account (`link_key`).
    pushed_quota: Arc<Mutex<HashMap<String, Vec<QuotaWindow<String>>>>>,
    /// Whether ACP had usage to tell when an agent was last asked, by agent. An agent that advertises
    /// `quota` may have none: no session open yet, or an account with no quota.
    quota_told: Arc<Mutex<HashMap<String, bool>>>,
    /// Where a session's `xhana` reaches the host, once the host is up.
    xhana: Arc<Mutex<Option<Xhana>>>,
    /// The PATH agents are looked up on and started with; None: the app's own.
    path: Arc<Mutex<Option<OsString>>>,
    /// How each agent lets the user sign in, as it said on its last connection.
    ways: Arc<Mutex<HashMap<String, Vec<Way>>>>,
}

/// What an adapter's environment holds for its agent's `xhana` commands.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Xhana {
    /// The host's loopback address, `127.0.0.1:<port>`.
    pub host: String,
    /// The folder `xhana` is in, put first on the adapter's PATH; None when it is not installed
    /// beside the app (the agent then finds none).
    pub bin: Option<PathBuf>,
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
            quota_told: Arc::new(Mutex::new(HashMap::new())),
            xhana: Arc::new(Mutex::new(None)),
            path: Arc::default(),
            ways: Arc::default(),
        };
        runtime.set_custom(custom);
        runtime
    }

    /// True if this agent has no usage to tell over ACP, as far as it was asked.
    pub fn quota_untold(&self, agent: &str) -> bool {
        lock(&self.quota_told).get(agent) == Some(&false)
    }

    /// Reads an agent's quota over ACP (`quota/status`). `Ok(None)`: it is not installed, does not
    /// advertise the ACP `quota` capability, or has none to tell.
    /// `home`: the folder of the account to read, None for the agent's own.
    pub async fn fetch_quota(&self, agent: &str, home: Option<&Path>) -> Result<Option<Vec<QuotaWindow<String>>>, QuotaError> {
        let link = link_key(agent, home);
        let key = link.as_str();
        // 1. Prefer an existing live connection for this agent that supports `quota/status`.
        let existing = lock(&self.quota_links).get(key).and_then(|links| links.last()).cloned();
        if let Some((owner, cx)) = existing {
            match tokio::time::timeout(Duration::from_secs(10), cx.send_request(QuotaStatusRequest::new()).block_task()).await {
                Ok(Ok(resp)) => {
                    let windows = quota::windows_from_pools(&resp.pools);
                    if !windows.is_empty() {
                        lock(&self.quota_told).insert(agent.to_owned(), true);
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
                    forget_link(&self.quota_links, key, &owner);
                }
                Err(_) => {
                    eprintln!("[quota] acp({key}) live quota/status timed out after 10s");
                    forget_link(&self.quota_links, key, &owner);
                }
            }
        }
        // 2. If a live session recently pushed `quota/status_update`, return it.
        if let Some(windows) = lock(&self.pushed_quota).get(key).cloned().filter(|w| !w.is_empty()) {
            return Ok(Some(windows));
        }
        // Skip spawning a short-lived ACP adapter if we already know it doesn't return quota without a session.
        if self.quota_untold(agent) {
            return Ok(None);
        }
        // 3. Otherwise open a short-lived ACP connection and query `quota/status`.
        let Ok(transport) = self.agent_as(agent, None, home) else {
            return Ok(None);
        };
        let result = tokio::time::timeout(Duration::from_secs(12), fetch_quota_over(key, transport)).await;
        match result {
            Ok(Ok(Some(windows))) if !windows.is_empty() => {
                lock(&self.quota_told).insert(agent.to_owned(), true);
                Ok(Some(windows))
            }
            Ok(Ok(Some(_))) => {
                // Adapters like claude-agent-acp advertise `quota` but only populate pools when a
                // live session exists. Mark it as having none to tell so we fall back cleanly
                // without respawning on every poll; live sessions still use `quota_links` above.
                eprintln!("[quota] acp({key}) short-lived quota/status returned empty pools; falling back");
                lock(&self.quota_told).insert(agent.to_owned(), false);
                Ok(None)
            }
            Ok(Ok(None)) => {
                lock(&self.quota_told).insert(agent.to_owned(), false);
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
        self.configure(custom, []).expect("no launch overrides");
    }

    pub fn configure<'a>(&self, custom: impl IntoIterator<Item = Adapter>,
        changes: impl IntoIterator<Item = loom_contract::AcpLaunch<'a, String, &'a std::collections::BTreeMap<String, String>>>,
    ) -> Result<(), &'static str> {
        let mut adapters = builtin();
        for adapter in custom {
            adapters.retain(|a| a.key != adapter.key);
            adapters.push(adapter);
        }
        for change in changes {
            let adapter = match adapters.iter_mut().find(|a| a.key == change.key) {
                Some(adapter) => adapter,
                None => {
                    adapters.push(Adapter::custom(change.key.into(), change.key.into(), vec![], vec![]));
                    adapters.last_mut().unwrap()
                }
            };
            adapter.apply(change)?;
        }
        *lock(&self.adapters) = adapters;
        Ok(())
    }

    pub fn switch_edit(&self, key: &str, name: &str, enabled: bool) -> Result<Vec<String>, &'static str> {
        lock(&self.adapters).iter().find(|a| a.key == key).ok_or("UNSUPPORTED")?.switch_edit(name, enabled)
    }

    /// Every agent it can start, built-in ones first.
    pub fn adapters(&self) -> Vec<Adapter> {
        lock(&self.adapters).clone()
    }

    /// What a program run beside the agents is handed for its `xhana` to act as `caller`.
    pub fn xhana_env(&self, caller: &str) -> Vec<(String, String)> {
        launch_env(lock(&self.xhana).clone().map(|xhana| (caller, xhana)), None, lock(&self.path).clone())
    }

    pub fn set_xhana(&self, xhana: Xhana) {
        *lock(&self.xhana) = Some(xhana);
    }

    /// How `key` lets the user sign in, as it said on its last connection.
    pub fn sign_in_ways(&self, key: &str) -> Vec<Way> {
        lock(&self.ways).get(key).cloned().unwrap_or_default()
    }

    /// Has the agent sign the user in by its way `way`, one it sees to itself (most open the
    /// browser): resolves once it says it is done.
    pub async fn sign_in(&self, key: &str, way: &str) -> Result<(), Error> {
        let (handle, _) = self.connect(key, None, None, Unheard).await?;
        handle.sign_in(way).await
    }

    /// Agents are looked up on `path` and started with it from now on.
    pub fn set_path(&self, path: OsString) {
        *lock(&self.path) = Some(path);
    }

    pub fn path(&self) -> OsString {
        lock(&self.path).clone().or_else(|| std::env::var_os("PATH")).unwrap_or_default()
    }

    /// Bind the session credential and optional account to the local adapter.
    fn agent_as(&self, key: &str, caller: Option<&str>, home: Option<&Path>) -> Result<AcpAgent, Error> {
        let adapter = lock(&self.adapters).iter().find(|a| a.key == key).cloned().ok_or(AgentError::Missing)?;
        let account = match home {
            None => None,
            Some(home) => Some((adapter.accounts.ok_or(AgentError::Missing)?.folder, home)),
        };
        let program = adapter.program(&self.path()).ok_or(AgentError::Missing)?;
        let xhana = caller.zip(lock(&self.xhana).clone());
        let config = adapter.env.into_iter().chain(launch_env(xhana, account, lock(&self.path).clone()))
            .fold(AcpAgentConfig::new(program).args(&adapter.command[1..]), |config, (name, value)| config.env(name, value));
        Ok(AcpAgent::new(config))
    }

    /// The command that starts `key`'s adapter, as the user has it set up, for what its CLI is asked
    /// besides ACP. None: not installed.
    pub fn launch(&self, key: &str) -> Option<std::process::Command> {
        let adapter = lock(&self.adapters).iter().find(|a| a.key == key).cloned()?;
        let path = self.path();
        let mut command = std::process::Command::new(adapter.program(&path)?);
        command.args(&adapter.command[1..]).envs(adapter.env).env("PATH", path);
        Some(command)
    }
}

/// Session and account credentials are scoped to the child process.
fn launch_env(xhana: Option<(&str, Xhana)>, account: Option<(&str, &Path)>, mut path: Option<OsString>) -> Vec<(String, String)> {
    let mut env = Vec::new();
    if let Some((caller, xhana)) = xhana {
        env.push((XHANA_SESSION.to_owned(), caller.to_owned()));
        env.push((XHANA_HOST.to_owned(), xhana.host));
        if let Some(bin) = xhana.bin {
            let exe = bin.join(if cfg!(windows) { "xhana.exe" } else { "xhana" });
            env.push((XHANA_BIN.to_owned(), exe.display().to_string()));
            let rest = path.clone().or_else(|| std::env::var_os("PATH")).unwrap_or_default();
            if let Ok(all) = std::env::join_paths(std::iter::once(bin).chain(std::env::split_paths(&rest))) {
                path = Some(all);
            }
        }
    }
    if let Some(path) = path {
        env.push(("PATH".to_owned(), path.to_string_lossy().into_owned()));
    }
    if let Some((name, home)) = account {
        env.push((name.to_owned(), home.display().to_string()));
    }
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

    fn connect<K: AgentSink>(&self, key: &str, caller: Option<&str>, home: Option<&Path>, sink: K) -> impl Future<Output = Result<(AcpHandle, AgentCapabilities), Error>> + Send {
        let agent = self.agent_as(key, caller, home);
        let adapter = lock(&self.adapters).iter().find(|a| a.key == key).cloned();
        let ways = self.ways.clone();
        let key = link_key(key, home);
        let quota_links = self.quota_links.clone();
        let pushed_quota = self.pushed_quota.clone();
        let quota_told = self.quota_told.clone();
        async move {
            let connected = open_with_quota(agent?, Arc::new(sink), Some((key, quota_links, pushed_quota))).await?;
            if let Some(adapter) = adapter {
                if !connected.1.quota {
                    lock(&quota_told).insert(adapter.key.clone(), false);
                }
                lock(&ways).insert(adapter.key.clone(), sign_in::ways(&adapter, &connected.0.methods));
            }
            Ok(connected)
        }
    }

    fn knows(&self, key: &str) -> bool {
        lock(&self.adapters).iter().any(|a| a.key == key)
    }

    fn providers<N: Default>(&self) -> impl Iterator<Item = Provider<String, N>> {
        let path = self.path();
        self.adapters().into_iter().map(move |a| {
            Provider {
                custom: a.removable,
                install: a.install.map(|install| install.line(&path)),
                updates: a.updates,
                updated: None,
                on: a.on,
                installed: a.installed(&path),
                login: a.accounts.map(|account| account.login.join(" ")),
                accounts: N::default(),
                key: a.key,
                name: a.name,
            }
        })
    }

    fn account_env<F: FnMut(&str, &str)>(&self, key: &str, home: &Path, mut each: F) -> bool {
        let Some(folder) = lock(&self.adapters).iter().find(|a| a.key == key).and_then(|a| a.accounts).map(|a| a.folder) else { return false };
        each(folder, &home.display().to_string());
        true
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

/// One entry per live quota-capable session. Sleeping one leaves its siblings usable.
type QuotaLinks = Arc<Mutex<HashMap<String, Vec<(Arc<Shared>, ConnectionTo<Agent>)>>>>;

fn forget_link(links: &QuotaLinks, key: &str, owner: &Arc<Shared>) -> bool {
    let mut links = lock(links);
    if let Some(active) = links.get_mut(key) {
        active.retain(|(other, _)| !Arc::ptr_eq(other, owner));
        if !active.is_empty() { return false; }
        links.remove(key);
    }
    true
}

type QuotaTrack = (
    String,
    QuotaLinks,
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
    let cleanup = quota_track.clone();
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
        task_shared.ended.store(true, Ordering::SeqCst);
        if let Some((key, links, pushed)) = cleanup
            && forget_link(&links, &key, &task_shared)
        {
            lock(&pushed).remove(&key);
        }
        lock(&task_shared.permissions).clear();
        let error = result.err().map(|e| message(&e));
        match lock(&ready).take() {
            Some(ready) => drop(ready.send(Err(error.unwrap_or_else(|| "closed".into())))),
            None => task_sink.update(AgentUpdate::Ended { error: error.as_deref() }),
        }
    });

    let cx = connected.await.map_err(|_| AgentError::Ended)?.map_err(AgentError::Failed)?;
    // A sign-in in a terminal is one the app can give.
    let can = ClientCapabilities::new().auth(AuthCapabilities::new().terminal(true));
    let init = cx.send_request(InitializeRequest::new(ProtocolVersion::V1).client_capabilities(can)).block_task().await.map_err(|e| shared.error(e))?;
    let caps = &init.agent_capabilities;
    if caps.quota.is_some()
        && let Some((key, links, _)) = quota_track
    {
        let mut links = lock(&links);
        if !shared.ended.load(Ordering::SeqCst) {
            links.entry(key).or_default().push((shared.clone(), cx.clone()));
        }
    }
    let capabilities = AgentCapabilities {
        system_prompt: caps.session_capabilities.system_prompt.is_some(),
        load_session: caps.load_session,
        delete_session: caps.session_capabilities.delete.is_some(),
        session_options: caps.session_capabilities.options.is_some(),
        image: caps.prompt_capabilities.image,
        embedded_context: caps.prompt_capabilities.embedded_context,
        quota: caps.quota.is_some(),
    };
    Ok((AcpHandle { cx, sink, shared, session: Mutex::new(None), methods: init.auth_methods, _close: close }, capabilities))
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
    /// The ways to sign in it listed.
    methods: Vec<AuthMethod>,
    _close: oneshot::Sender<()>,
}

/// Takes the updates of a connection nobody follows.
struct Unheard;

impl AgentSink for Unheard {
    fn update(&self, _: AgentUpdate<'_>) {}
}

impl AcpHandle {
    async fn sign_in(&self, way: &str) -> Result<(), Error> {
        self.cx.send_request(AuthenticateRequest::new(AuthMethodId::new(way))).block_task().await.map(|_| ()).map_err(|e| self.shared.error(e))
    }

    fn session(&self) -> Result<SessionId, Error> {
        lock(&self.session).clone().ok_or_else(|| AgentError::Failed("no session".into()))
    }
}

/// `file:///C:/dir/a.rs` for `C:\dir\a.rs`, `file:///dir/a.rs` for `/dir/a.rs`.
fn file_uri(path: &str) -> String {
    let path = path.replace('\\', "/");
    if path.starts_with('/') { format!("file://{path}") } else { format!("file:///{path}") }
}

fn append_instructions(text: &str) -> SystemPrompt {
    SystemPrompt::new(vec![ContentBlock::Text(TextContent::new(text))]).mode(SystemPromptMode::Append)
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

    fn new_session(&self, directory: &Path, system_prompt: Option<&str>) -> impl Future<Output = Result<String, Error>> + Send {
        let request = NewSessionRequest::new(directory).system_prompt(system_prompt.map(append_instructions));
        async move {
            let opened = self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))?;
            *lock(&self.session) = Some(opened.session_id.clone());
            if let Some(options) = &opened.config_options {
                updates::options(&*self.sink, options);
            }
            Ok(opened.session_id.0.to_string())
        }
    }

    fn load_session(&self, id: &str, directory: &Path, system_prompt: Option<&str>) -> impl Future<Output = Result<(), Error>> + Send {
        let request = LoadSessionRequest::new(id.to_owned(), directory).system_prompt(system_prompt.map(append_instructions));
        async move {
            let session = request.session_id.clone();
            let loaded = self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))?;
            *lock(&self.session) = Some(session);
            if let Some(options) = &loaded.config_options {
                updates::options(&*self.sink, options);
            }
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
            let request = SetSessionConfigOptionRequest::new(session?, id, value);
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
