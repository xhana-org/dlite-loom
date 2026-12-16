//! Coding agents over the Agent Client Protocol, through the official Rust SDK: starts an agent's
//! adapter process, keeps its connection, and turns its messages into `loom_contract` updates.
//! Implements `AgentRuntime`; which session to open and what to send is the caller's.

mod adapters;
mod updates;
#[cfg(test)]
mod tests;

pub use adapters::{Adapter, builtin, find};

use agent_client_protocol::schema::ProtocolVersion;
use agent_client_protocol::v1::ConnectionTo;
use agent_client_protocol::v1::schema::{
    CancelNotification, ContentBlock, ImageContent, InitializeRequest, LoadSessionRequest, NewSessionRequest,
    PromptRequest, RequestPermissionOutcome, RequestPermissionRequest, RequestPermissionResponse, ResourceLink,
    SelectedPermissionOutcome, SessionConfigOptionValue, SessionId, SessionNotification, SetSessionConfigOptionRequest, TextContent,
};
use agent_client_protocol::{AcpAgent, AcpAgentConfig, Agent, Client, ConnectTo, ErrorCode};
use loom_contract::{
    AgentCapabilities, AgentError, AgentHandle, AgentRuntime, AgentSink, AgentUpdate, ConfigValue, PermissionChoice,
    PromptBlock, TurnEnd,
};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tokio::sync::oneshot;

type Error = AgentError<String>;

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Starts agents from their adapters: the built-in ones, and the user's by key.
pub struct AcpRuntime {
    adapters: Mutex<Vec<Adapter>>,
}

impl Default for AcpRuntime {
    fn default() -> Self {
        Self::new([])
    }
}

impl AcpRuntime {
    /// The built-in adapters, with `custom` ones replacing a built-in of the same key or adding one.
    pub fn new(custom: impl IntoIterator<Item = Adapter>) -> Self {
        let runtime = Self { adapters: Mutex::new(Vec::new()) };
        runtime.set_custom(custom);
        runtime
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

    fn agent(&self, key: &str) -> Result<AcpAgent, Error> {
        let command = lock(&self.adapters).iter().find(|a| a.key == key).ok_or(AgentError::Missing)?.command.clone();
        let (program, args) = command.split_first().ok_or(AgentError::Missing)?;
        let program = find(program).ok_or(AgentError::Missing)?;
        Ok(AcpAgent::new(AcpAgentConfig::new(program).args(args)))
    }
}

impl AgentRuntime for AcpRuntime {
    type Text = String;
    type Directory = Path;
    type Handle = AcpHandle;

    fn connect<K: AgentSink>(&self, key: &str, sink: K) -> impl Future<Output = Result<(AcpHandle, AgentCapabilities), Error>> + Send {
        let agent = self.agent(key);
        async move { open(agent?, Arc::new(sink)).await }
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
        match e.code {
            ErrorCode::AUTH_REQUIRED => AgentError::SignedOut(message(&e)),
            ErrorCode::INVALID_PARAMS => AgentError::Refused(message(&e)),
            _ => AgentError::Failed(message(&e)),
        }
    }
}

fn message(e: &agent_client_protocol::Error) -> String {
    match &e.data {
        Some(serde_json::Value::String(data)) => format!("{}: {data}", e.message),
        Some(data) => format!("{}: {data}", e.message),
        None => e.message.clone(),
    }
}

/// Runs a connection to `transport` on its own task and initializes it. The task ends when the
/// agent goes away or the handle is dropped.
async fn open<T: ConnectTo<Client> + Send + 'static>(transport: T, sink: Arc<dyn AgentSink>) -> Result<(AcpHandle, AgentCapabilities), Error> {
    let shared = Arc::new(Shared::default());
    let (ready, connected) = oneshot::channel::<Result<ConnectionTo<Agent>, String>>();
    let ready = Arc::new(Mutex::new(Some(ready)));
    let (close, closed) = oneshot::channel::<()>();

    let (task_sink, task_shared, task_ready) = (sink.clone(), shared.clone(), ready.clone());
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
    let capabilities = AgentCapabilities {
        load_session: caps.load_session,
        image: caps.prompt_capabilities.image,
        embedded_context: caps.prompt_capabilities.embedded_context,
    };
    Ok((AcpHandle { cx, sink, shared, session: Mutex::new(None), _close: close }, capabilities))
}

/// A connected agent. Dropping it closes the connection, which ends the adapter process.
pub struct AcpHandle {
    cx: ConnectionTo<Agent>,
    sink: Arc<dyn AgentSink>,
    shared: Arc<Shared>,
    session: Mutex<Option<SessionId>>,
    _close: oneshot::Sender<()>,
}

impl AcpHandle {
    fn session(&self) -> Result<SessionId, Error> {
        lock(&self.session).clone().ok_or_else(|| AgentError::Failed("no session".into()))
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
            let opened = self.cx.send_request(request).block_task().await.map_err(|e| self.shared.error(e))?;
            *lock(&self.session) = Some(opened.session_id.clone());
            if let Some(options) = &opened.config_options {
                updates::options(&*self.sink, options);
            }
            Ok(opened.session_id.0.to_string())
        }
    }

    fn load_session(&self, id: &str, directory: &Path) -> impl Future<Output = Result<(), Error>> + Send {
        let request = LoadSessionRequest::new(id.to_owned(), directory);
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
