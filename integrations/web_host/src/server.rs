//! The host every client talks to: the loopback HTTP/WebSocket server (the desktop window, and
//! devices through the private HTTPS proxy of Private Connect), and the same session over any
//! other [`Link`] handed in with [`Host::serve`] (Easy Connect's peer links).
//!
//! - Binds 127.0.0.1 only. A request is served only for an allowed `Host` (the loopback names,
//!   plus the remote host while remote access is on), which stops DNS rebinding.
//! - A socket opens only from its own origin, or with none straight to loopback (a program on
//!   this computer, never a browser), and signs in with its first message (`hello`): no cookies,
//!   so no cross-site request can act as a signed-in client. The host opens every connection with
//!   a fresh challenge, so a credential signed over it is good for that connection only.
//! - A loopback name is served only to a request that came straight to it: one carrying proxy
//!   headers is refused. Tailscale Serve keeps the client's `Host` and picks its route by TLS SNI,
//!   so a tailnet peer can send `Host: 127.0.0.1:<port>` through the private address; the headers
//!   Serve always adds (`X-Forwarded-Host`, and its identity headers, which it strips from what
//!   clients send) are how such a request is told apart. A forwarder that adds nothing (a TCP
//!   forward, a proxy that rewrites `Host`) cannot be told apart from a program on this computer,
//!   which is why reaching as `Local` only narrows where secrets are taken.
//! - `Local` is granted only to a request that came straight to a loopback name *and* holds the
//!   local secret; coming in over loopback alone grants nothing.
//! - A peer link was admitted before it got here; it signs in with `hello` like a socket.
//! - Every command and event names what it needs ([`Access`]); the host checks it here,
//!   whatever the screen shows.
//! - Each socket has a bounded send queue; a client that cannot keep up is disconnected and
//!   reconnects to read the current state again.
//!
//! Wire protocol (JSON text messages, the same on every link), owner: this crate.
//! host → `{"t":"challenge","nonce":hex,"bundle":s}` first, then
//! client → `{"t":"hello","protocol":N,"credential":string|null}`, then
//! `{"t":"call","id":n,"name":s,"args":{…}}`.
//! host → `{"t":"welcome","principal":{…},"name":string|null}` (the computer's name,
//! null until the client is signed in) or `{"t":"incompatible"}`,
//! `{"t":"reply","id":n,"ok":…}` / `{"t":"reply","id":n,"err":…}`, `{"t":"event","name":s,"data":…}`.
//!
//! A peer link also carries the web UI, so a device shows the one built with this host. At any time,
//! before `hello` and on another protocol too, client → `{"t":"asset","path":s,"at":n}`, host →
//! `{"t":"asset","path":s,"at":n,"size":n|null,"data":s}`: the piece of the file from byte `at`,
//! deflated, in base64; `size` is the whole file's, null for none. `bundle` names the UI.
//! These, `challenge`, `hello` and `incompatible` never change shape, whatever `protocol` says: a
//! device uses them to get the UI that speaks the host's protocol.

use axum::{
    Router,
    body::Body,
    extract::{State, ws::{Message, WebSocket, WebSocketUpgrade}},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use loom_contract::{Access, Link, Principal, Reach};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    borrow::Cow,
    future::Future,
    net::{Ipv4Addr, SocketAddr},
    sync::{Arc, Mutex, atomic::{AtomicU16, AtomicU64, Ordering}},
    time::Duration,
};
use tokio::sync::{Notify, mpsc, watch};

/// Bumped when a message changes shape; a client on another protocol is told to reload.
pub const PROTOCOL_VERSION: u32 = loom_contract::HOST_PROTOCOL;
/// Frames a socket may have waiting to be sent.
pub const SEND_QUEUE: usize = 256;
/// Calls a socket may have running at once.
pub const CALLS_IN_FLIGHT: usize = 32;
pub const MAX_CONNECTIONS: usize = 64;
pub const MAX_MESSAGE: usize = 16 << 20;
const HELLO_WAIT: Duration = Duration::from_secs(10);
/// How long a device that takes the UI may go without asking for a piece of it.
const ASSET_WAIT: Duration = Duration::from_secs(60);
/// Bytes of a UI file in one message, so what the user does gets through in between.
pub const ASSET_PIECE: usize = 128 << 10;

/// Close codes the client acts on.
pub const CLOSE_REVOKED: u16 = 4001;
pub const CLOSE_SLOW: u16 = 4008;
pub const CLOSE_INCOMPATIBLE: u16 = 4009;

pub struct Asset {
    pub bytes: Cow<'static, [u8]>,
    pub mime: &'static str,
    /// Content-hashed file that never changes under its name.
    pub immutable: bool,
    /// An isolated script document embedded by the shell.
    pub sandboxed_frame: bool,
}

/// Encode the typed result once, directly into the frame. The transport appends the
/// correlation id, so command handlers never need to know it.
pub struct Success(Vec<u8>);
pub type Answer = Result<Success, Value>;

pub fn ok<T: Serialize>(value: T) -> Answer {
    let mut frame = br#"{"t":"reply","ok":"#.to_vec();
    serde_json::to_writer(&mut frame, &value).map_err(|_| json!("FORMAT"))?;
    Ok(Success(frame))
}

fn reply_frame(id: Value, result: Answer) -> Arc<String> {
    let mut frame = match result {
        Ok(Success(bytes)) => bytes,
        Err(error) => {
            let mut bytes = br#"{"t":"reply","err":"#.to_vec();
            serde_json::to_writer(&mut bytes, &error).expect("JSON error");
            bytes
        }
    };
    frame.extend_from_slice(br#","id":"#);
    serde_json::to_writer(&mut frame, &id).expect("JSON id");
    frame.push(b'}');
    Arc::new(String::from_utf8(frame).expect("serde_json emits UTF-8"))
}

/// What the host serves; implemented by the composition root.
pub trait Service: Send + Sync + 'static {
    /// Static signaling origins allowed by the shell's connection policy.
    fn signaling_origins(&self) -> &'static [&'static str] { &[] }
    /// State owned by one authenticated connection, released on disconnect.
    type Session: Default + Send + Sync + 'static;
    fn session(&self, _reach: &Reach<String>) -> Self::Session { Self::Session::default() }
    type Id: Clone + PartialEq + Serialize + Send + Sync + 'static;
    /// Who holds `credential`, given the `challenge` this connection opened with and how the
    /// client reached the host.
    fn authenticate(&self, credential: &str, challenge: &str, reach: Reach<&str>) -> Principal<Self::Id>;
    /// What command `name` needs; `None` for a command the host does not serve.
    fn access(&self, name: &str) -> Option<Access>;
    /// Runs a command whose access was already checked. Errors are data the client shows.
    fn call(&self, session: Arc<Self::Session>, caller: &Principal<Self::Id>, name: &str, args: Value) -> impl Future<Output = Answer> + Send;
    /// The remote host name while remote access is on, lowercase as `Host` headers are compared.
    fn remote_host(&self) -> Option<String>;
    fn asset(&self, path: &str) -> Option<Asset>;
    /// Which web UI the host serves now: a page running another one is to be replaced.
    fn bundle(&self) -> String;
    /// This computer's name, told only to signed-in clients.
    fn device_name(&self) -> Option<&str> { None }
}

/// An event for every socket whose caller has `access`.
pub struct Event {
    pub name: &'static str,
    pub access: Access,
    pub data: Value,
}

struct Conn<Id, Session> {
    session: Arc<Session>,
    id: u64,
    reach: Reach<String>,
    principal: Principal<Id>,
    tx: mpsc::Sender<Arc<String>>,
    kill: Arc<Kill>,
}

/// Ends a socket from outside its task, with the close code the client acts on.
#[derive(Default)]
struct Kill {
    notify: Notify,
    code: AtomicU16,
}

impl Kill {
    fn fire(&self, code: u16) {
        let _ = self.code.compare_exchange(0, code, Ordering::Relaxed, Ordering::Relaxed);
        self.notify.notify_one();
    }
}

type Shared<S> = Arc<Conn<<S as Service>::Id, <S as Service>::Session>>;

struct Inner<S: Service> {
    service: S,
    local_hosts: Vec<String>,
    conns: Mutex<Vec<Shared<S>>>,
    next: AtomicU64,
    shutdown: watch::Receiver<bool>,
}

/// Handle to a running host.
pub struct Host<S: Service> {
    inner: Arc<Inner<S>>,
    stop: watch::Sender<bool>,
    port: u16,
}

impl<S: Service> Clone for Host<S> {
    fn clone(&self) -> Self {
        Host { inner: self.inner.clone(), stop: self.stop.clone(), port: self.port }
    }
}

/// Binds 127.0.0.1 at `preferred`, or the next free port among the following `tries`.
pub async fn bind(preferred: u16, tries: u16) -> std::io::Result<tokio::net::TcpListener> {
    let mut last = None;
    for offset in 0..=tries {
        let Some(port) = preferred.checked_add(offset) else { break };
        match tokio::net::TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))).await {
            Ok(listener) => return Ok(listener),
            Err(error) => last = Some(error),
        }
    }
    Err(last.unwrap_or_else(|| std::io::ErrorKind::AddrNotAvailable.into()))
}

impl<S: Service> Host<S> {
    /// Serves `service` on `listener` until [`Host::shutdown`]. `extra_local` adds loopback names
    /// the desktop may use besides `127.0.0.1:<port>` and `localhost:<port>` (a dev server).
    /// Returns the handle and the server's task.
    pub fn start(listener: tokio::net::TcpListener, service: S, extra_local: &[String]) -> std::io::Result<(Self, impl Future<Output = ()> + Send + 'static + use<S>)> {
        let port = listener.local_addr()?.port();
        let (stop, shutdown) = watch::channel(false);
        let mut local_hosts = vec![format!("127.0.0.1:{port}"), format!("localhost:{port}")];
        local_hosts.extend(extra_local.iter().map(|h| h.to_ascii_lowercase()));
        let inner = Arc::new(Inner { service, local_hosts, conns: Mutex::new(Vec::new()), next: AtomicU64::new(1), shutdown });
        let app = Router::new()
            .route("/ws", get(socket::<S>))
            .fallback(get(static_file::<S>))
            .with_state(inner.clone());
        let mut wait = inner.shutdown.clone();
        let server = async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async move { let _ = wait.wait_for(|stop| *stop).await; })
                .await;
        };
        Ok((Host { inner, stop, port }, server))
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn service(&self) -> &S {
        &self.inner.service
    }

    /// Stops taking requests and closes every socket.
    pub fn shutdown(&self) {
        let _ = self.stop.send(true);
    }

    pub fn publish(&self, event: Event) {
        self.publish_where(event, |_| true);
    }

    pub fn publish_where(&self, event: Event, subscribed: impl Fn(&S::Session) -> bool) {
        #[derive(Serialize)]
        struct Notification<'a> { t: &'static str, name: &'static str, data: &'a Value }

        let mut text = None;
        let conns = lock(&self.inner.conns);
        for conn in conns.iter().filter(|c| c.principal.allows(event.access) && subscribed(&c.session)) {
            let frame = text.get_or_insert_with(|| {
                let notification = Notification { t: "event", name: event.name, data: &event.data };
                Arc::new(serde_json::to_string(&notification).expect("JSON event"))
            });
            send(conn, Arc::clone(frame));
        }
    }

    /// Closes the connections `drop` picks (a revoked device; every connection of a way in that
    /// was turned off), telling the client it was revoked.
    pub fn disconnect(&self, drop: impl Fn(&Reach<String>, &Principal<S::Id>) -> bool) {
        let conns = lock(&self.inner.conns);
        for conn in conns.iter().filter(|c| drop(&c.reach, &c.principal)) {
            conn.kill.fire(CLOSE_REVOKED);
        }
    }

    /// Ends the connections `drop` picks with the code that makes a client sign in again at
    /// once (after what a device may do changed).
    pub fn resync(&self, drop: impl Fn(&Reach<String>, &Principal<S::Id>) -> bool) {
        let conns = lock(&self.inner.conns);
        for conn in conns.iter().filter(|c| drop(&c.reach, &c.principal)) {
            conn.kill.fire(CLOSE_SLOW);
        }
    }

    /// Runs one client's session over `link`, a peer link that was admitted for the device
    /// holding `key`. Ends when the client leaves or the host stops.
    pub async fn serve<L: Link>(&self, mut link: L, key: String) {
        if lock(&self.inner.conns).len() >= MAX_CONNECTIONS {
            return link.close(1013, "busy").await;
        }
        connection(self.inner.clone(), link, Reach::Peer(key)).await
    }
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|p| p.into_inner())
}

/// A full queue means the client is too slow: drop it so it reconnects and reads afresh.
fn send<Id, Session>(conn: &Conn<Id, Session>, text: Arc<String>) {
    if conn.tx.try_send(text).is_err() {
        conn.kill.fire(CLOSE_SLOW);
    }
}

/// What a proxy in front of the host says about itself. Tailscale Serve and Funnel always add the
/// `X-Forwarded-*` three (and their identity headers for a signed-in user); the rest are what
/// common reverse proxies add (RFC 7239, nginx's usual `X-Real-IP`, Apache, `Via`).
const PROXY_HEADERS: [&str; 8] = [
    "forwarded", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "tailscale-user-login",
    "x-real-ip", "x-forwarded-server", "via",
];

impl<S: Service> Inner<S> {
    /// Which allowed name the request is for, or None to refuse it. This is the one place a
    /// request is judged local; a request with more than one `Host` names no one name.
    fn reach(&self, headers: &HeaderMap) -> Option<(Reach<String>, String)> {
        let mut hosts = headers.get_all(header::HOST).iter();
        let (Some(host), None) = (hosts.next(), hosts.next()) else { return None };
        let host = host.to_str().ok()?.to_ascii_lowercase();
        if self.local_hosts.contains(&host) {
            let proxied = PROXY_HEADERS.iter().any(|name| headers.contains_key(*name));
            return (!proxied).then_some((Reach::Local, host));
        }
        let remote = self.service.remote_host()?;
        (host == remote || host == format!("{remote}:443")).then_some((Reach::Remote, remote))
    }

    /// A page on a loopback name is `http`, a page on the private address `https`. A socket with no
    /// origin is no browser's (browsers always send one): a program on this computer, such as an
    /// agent's `xhana`, which still signs in like any client.
    fn origin_ok(&self, reach: &Reach<String>, host: &str, headers: &HeaderMap) -> bool {
        let Some(origin) = headers.get(header::ORIGIN) else { return *reach == Reach::Local };
        let Ok(origin) = origin.to_str() else { return false };
        let scheme = if self.local_hosts.iter().any(|h| h == host) { "http" } else { "https" };
        origin.eq_ignore_ascii_case(&format!("{scheme}://{host}"))
    }
}

fn refuse() -> Response {
    (StatusCode::MISDIRECTED_REQUEST, "").into_response()
}

/// `ipc:` and `http://ipc.localhost` are the desktop window's own IPC address (the first on macOS
/// and Linux, the second on Windows); what it may call there is still its capability's to say.
fn secure(response: Response, host: &str) -> Response {
    secure_with_relays(response, host, &[])
}

fn secure_with_relays(mut response: Response, host: &str, origins: &[&str]) -> Response {
    let relays = origins.join(" ");
    let headers = response.headers_mut();
    let csp = format!(
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; \
         font-src 'self' data:; connect-src 'self' ws://{host} wss://{host} {relays} ipc: http://ipc.localhost; worker-src 'self'; manifest-src 'self'; \
         object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    );
    if let Ok(value) = HeaderValue::from_str(&csp) {
        headers.insert(header::CONTENT_SECURITY_POLICY, value);
    }
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    response
}

async fn static_file<S: Service>(State(inner): State<Arc<Inner<S>>>, headers: HeaderMap, uri: axum::http::Uri) -> Response {
    let Some((_, host)) = inner.reach(&headers) else { return refuse() };
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() { "index.html" } else { path };
    if path.starts_with("api/") || path.split('/').any(|part| part == ".." || part.starts_with('.')) {
        return secure((StatusCode::NOT_FOUND, "").into_response(), &host);
    }
    // A screen path (no file extension) gets the app; a missing file stays missing.
    let asset = inner.service.asset(path).or_else(|| {
        (!path.rsplit('/').next().unwrap_or("").contains('.')).then(|| inner.service.asset("index.html")).flatten()
    });
    let Some(asset) = asset else { return secure((StatusCode::NOT_FOUND, "").into_response(), &host) };
    let cache = if asset.immutable { "public, max-age=31536000, immutable" } else { "no-cache" };
    let mut response = Response::new(Body::from(asset.bytes.into_owned()));
    let h = response.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static(asset.mime));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    if asset.sandboxed_frame {
        let mut frame = secure(response, &host);
        let headers = frame.headers_mut();
        headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("SAMEORIGIN"));
        headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(
            "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
        ));
        return frame;
    }
    secure_with_relays(response, &host, inner.service.signaling_origins())
}

async fn socket<S: Service>(State(inner): State<Arc<Inner<S>>>, headers: HeaderMap, upgrade: WebSocketUpgrade) -> Response {
    let Some((reach, host)) = inner.reach(&headers) else { return refuse() };
    if !inner.origin_ok(&reach, &host, &headers) {
        return (StatusCode::FORBIDDEN, "").into_response();
    }
    if lock(&inner.conns).len() >= MAX_CONNECTIONS {
        return (StatusCode::SERVICE_UNAVAILABLE, "").into_response();
    }
    upgrade.max_message_size(MAX_MESSAGE).on_upgrade(move |ws| connection(inner, Socket(ws), reach))
}

fn principal_json<Id: Serialize>(principal: &Principal<Id>) -> Value {
    match principal {
        Principal::Anonymous => json!({"kind":"anonymous"}),
        Principal::Local => json!({"kind":"local"}),
        Principal::Device { id, scope } => json!({"kind":"device","device":id,"scope":scope}),
        Principal::Agent { tab, .. } => json!({"kind":"agent","tab":tab}),
        Principal::Plugin { name } => json!({"kind":"plugin","name":name}),
    }
}

/// A WebSocket as a [`Link`].
struct Socket(WebSocket);

impl Link for Socket {
    type Text = String;
    async fn recv(&mut self) -> Option<String> {
        loop {
            match self.0.recv().await? {
                Ok(Message::Text(text)) => return Some(text.as_str().to_owned()),
                Ok(Message::Close(_)) | Err(_) => return None,
                Ok(_) => {}
            }
        }
    }
    async fn send(&mut self, text: &str) -> bool {
        self.0.send(Message::Text(text.into())).await.is_ok()
    }
    async fn close(&mut self, code: u16, reason: &'static str) {
        let _ = self.0.send(Message::Close(Some(axum::extract::ws::CloseFrame { code, reason: reason.into() }))).await;
    }
}

/// 128 random bits, hex.
fn nonce() -> Option<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// The answer to a device's `asset` message; None when it is not one.
fn asset_piece<S: Service>(service: &S, message: &Value) -> Option<String> {
    if message["t"] != "asset" {
        return None;
    }
    let path = message["path"].as_str()?;
    let at = usize::try_from(message["at"].as_u64()?).ok()?;
    let Some(file) = service.asset(path) else {
        return Some(json!({"t":"asset","path":path,"at":at,"size":null,"data":""}).to_string());
    };
    let rest = file.bytes.get(at..).unwrap_or_default();
    let piece = &rest[..rest.len().min(ASSET_PIECE)];
    let mut deflated = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::fast());
    std::io::Write::write_all(&mut deflated, piece).ok()?;
    let data = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, deflated.finish().ok()?);
    Some(json!({"t":"asset","path":path,"at":at,"size":file.bytes.len(),"data":data}).to_string())
}

/// How far a connection has come.
enum Stage<Id, Session> {
    /// The client has not said who it is.
    Hello,
    Session(Arc<Conn<Id, Session>>),
    /// The client speaks another protocol: a peer may still take the UI that speaks this one.
    Incompatible,
}

async fn connection<S: Service, L: Link>(inner: Arc<Inner<S>>, mut link: L, reach: Reach<String>) {
    let Some(challenge) = nonce() else { return link.close(1011, "random").await };
    if !link.send(&json!({"t":"challenge","nonce":challenge,"bundle":inner.service.bundle()}).to_string()).await {
        return;
    }
    let peer = matches!(reach, Reach::Peer(_));
    let patience = if peer { ASSET_WAIT } else { HELLO_WAIT };
    let (tx, mut rx) = mpsc::channel::<Arc<String>>(SEND_QUEUE);
    let kill = Arc::new(Kill::default());
    let id = inner.next.fetch_add(1, Ordering::Relaxed);
    let in_flight = Arc::new(tokio::sync::Semaphore::new(CALLS_IN_FLIGHT));
    let mut shutdown = inner.shutdown.clone();
    let mut stage = Stage::Hello;
    let end = loop {
        let text = tokio::select! {
            Some(text) = rx.recv() => {
                if link.send(&text).await { continue }
                break None;
            }
            incoming = link.recv() => match incoming {
                Some(text) => text,
                None => break None,
            },
            () = tokio::time::sleep(patience), if !matches!(stage, Stage::Session(_)) => break Some(match stage {
                Stage::Incompatible => (CLOSE_INCOMPATIBLE, "protocol"),
                _ => (1008, "hello"),
            }),
            () = kill.notify.notified() => break Some(match kill.code.load(Ordering::Relaxed) {
                CLOSE_REVOKED => (CLOSE_REVOKED, "revoked"),
                _ => (CLOSE_SLOW, "resync"),
            }),
            () = async { let _ = shutdown.wait_for(|stop| *stop).await; } => break Some((1001, "shutdown")),
        };
        let message = serde_json::from_str::<Value>(text.as_ref()).unwrap_or_default();
        // The UI's files, whatever the session has come to.
        if peer && let Some(piece) = asset_piece(&inner.service, &message) {
            if link.send(&piece).await { continue }
            break None;
        }
        match &stage {
            Stage::Session(conn) => handle(&inner, conn.clone(), message, &in_flight),
            Stage::Incompatible => break Some((CLOSE_INCOMPATIBLE, "protocol")),
            Stage::Hello if message["t"] != "hello" => break Some((1008, "hello")),
            Stage::Hello => {
                if message["protocol"].as_u64() != Some(u64::from(PROTOCOL_VERSION)) {
                    if !link.send(&json!({"t":"incompatible"}).to_string()).await { break None }
                    if !peer { break Some((CLOSE_INCOMPATIBLE, "protocol")) }
                    stage = Stage::Incompatible;
                    continue;
                }
                let credential = message["credential"].as_str();
                let key = match &reach {
                    Reach::Local => Reach::Local,
                    Reach::Remote => Reach::Remote,
                    Reach::Peer(key) => Reach::Peer(key.as_str()),
                };
                let principal = credential.map_or(Principal::Anonymous, |c| inner.service.authenticate(c, &challenge, key));
                let rejected = credential.is_some() && principal == Principal::Anonymous;
                let name = if principal == Principal::Anonymous { None } else { inner.service.device_name() };
                let welcome = json!({"t":"welcome","principal":principal_json(&principal),"rejected":rejected,"name":name});
                if !link.send(&welcome.to_string()).await { break None }
                let session = Arc::new(inner.service.session(&reach));
                let conn = Arc::new(Conn { id, session, reach: reach.clone(), principal, tx: tx.clone(), kill: kill.clone() });
                lock(&inner.conns).push(conn.clone());
                stage = Stage::Session(conn);
            }
        }
    };
    lock(&inner.conns).retain(|c| c.id != id);
    if let Some((code, reason)) = end {
        link.close(code, reason).await;
    }
}

fn handle<S: Service>(inner: &Arc<Inner<S>>, conn: Shared<S>, message: Value, in_flight: &Arc<tokio::sync::Semaphore>) {
    let Value::Object(mut message) = message else { return };
    if message.get("t").and_then(Value::as_str) != Some("call") {
        return;
    }
    let id = message.remove("id").unwrap_or(Value::Null);
    let Some(Value::String(name)) = message.remove("name") else { return };
    let args = message.remove("args").unwrap_or_else(|| json!({}));
    let reply = move |result| reply_frame(id, result);
    let Some(access) = inner.service.access(&name) else { return send(&conn, reply(Err(json!("UNKNOWN")))) };
    if !conn.principal.allows(access) {
        return send(&conn, reply(Err(json!("DENIED"))));
    }
    let Ok(permit) = in_flight.clone().try_acquire_owned() else { return send(&conn, reply(Err(json!("BUSY")))) };
    let inner = inner.clone();
    tokio::spawn(async move {
        let result = inner.service.call(conn.session.clone(), &conn.principal, &name, args).await;
        drop(permit);
        send(&conn, reply(result));
    });
}

#[cfg(test)]
#[path = "tests.rs"]
mod tests;
