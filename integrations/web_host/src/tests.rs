use super::*;
use futures_util::{SinkExt, StreamExt};
use loom_contract::Scope;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_tungstenite::tungstenite::{self, client::IntoClientRequest};

const REMOTE: &str = "pc.tail1.ts.net";

struct Fake {
    remote: Mutex<Option<String>>,
    runs: std::sync::atomic::AtomicU32,
}

impl Service for Fake {
    type Id = u32;
    fn authenticate(&self, credential: &str, reach: Reach<&str>) -> Principal<u32> {
        match credential {
            "local-secret" if reach == Reach::Local => Principal::Local,
            "peer-token" if reach == Reach::Peer("device-key") => Principal::Device { id: 3, scope: Scope::View },
            "view-token" => Principal::Device { id: 1, scope: Scope::View },
            "input-token" => Principal::Device { id: 2, scope: Scope::Input },
            _ => Principal::Anonymous,
        }
    }
    fn access(&self, name: &str) -> Option<Access> {
        Some(match name {
            "ping" => Access::Public,
            "look" => Access::Device(Scope::View),
            "type" | "count" | "slow" | "fail" => Access::Device(Scope::Input),
            "admin" => Access::Local,
            _ => return None,
        })
    }
    async fn call(&self, _caller: &Principal<u32>, name: &str, args: Value) -> Result<Value, Value> {
        if name == "slow" {
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
        let run = self.runs.fetch_add(1, Ordering::Relaxed) + 1;
        match name {
            "count" | "slow" => Ok(json!(run)),
            "fail" => Err(json!(run)),
            _ => Ok(json!({"name":name,"args":args})),
        }
    }
    fn remote_host(&self) -> Option<String> {
        lock(&self.remote).clone()
    }
    fn asset(&self, path: &str) -> Option<Asset> {
        (path == "index.html").then(|| Asset { bytes: Cow::Borrowed(b"<!doctype html>"), mime: "text/html", immutable: false })
    }
    fn versions(&self) -> Versions {
        Versions { app: "0.1.0".into(), protocol: PROTOCOL_VERSION, asset: "abc".into() }
    }
}

async fn start() -> Host<Fake> {
    let listener = bind(0, 0).await.unwrap();
    let (host, server) = Host::start(listener, Fake { remote: Mutex::new(None), runs: Default::default() }, &[]).unwrap();
    tokio::spawn(server);
    host
}

async fn get(port: u16, path: &str, host: &str) -> String {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let request = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut text = String::new();
    stream.read_to_string(&mut text).await.unwrap();
    text
}

type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn open(port: u16, host: &str, origin: Option<&str>, extra: &[(&str, &str)]) -> Result<Ws, tungstenite::Error> {
    let mut request = format!("ws://127.0.0.1:{port}/ws").into_client_request().unwrap();
    let headers = request.headers_mut();
    headers.insert("host", host.parse().unwrap());
    if let Some(origin) = origin {
        headers.insert("origin", origin.parse().unwrap());
    }
    for (k, v) in extra {
        headers.insert(tungstenite::http::HeaderName::from_bytes(k.as_bytes()).unwrap(), v.parse().unwrap());
    }
    tokio_tungstenite::connect_async(request).await.map(|(ws, _)| ws)
}

async fn next(ws: &mut Ws) -> Value {
    loop {
        match ws.next().await.unwrap().unwrap() {
            tungstenite::Message::Text(text) => return serde_json::from_str(text.as_str()).unwrap(),
            tungstenite::Message::Close(frame) => return json!({"t":"closed","code":frame.map(|f| u16::from(f.code))}),
            _ => {}
        }
    }
}

async fn say(ws: &mut Ws, value: Value) {
    ws.send(tungstenite::Message::Text(value.to_string().into())).await.unwrap();
}

async fn signed_in(port: u16, credential: Option<&str>, extra: &[(&str, &str)]) -> (Ws, Value) {
    let host = format!("127.0.0.1:{port}");
    let mut ws = open(port, &host, Some(&format!("http://{host}")), extra).await.unwrap();
    say(&mut ws, json!({"t":"hello","protocol":PROTOCOL_VERSION,"credential":credential})).await;
    let welcome = next(&mut ws).await;
    (ws, welcome)
}

async fn call(ws: &mut Ws, id: u32, name: &str) -> Value {
    say(ws, json!({"t":"call","id":id,"name":name,"args":{"x":1}})).await;
    next(ws).await
}

#[tokio::test]
async fn only_allowed_hosts_are_served() {
    let host = start().await;
    let port = host.port();
    let ok = get(port, "/", &format!("127.0.0.1:{port}")).await;
    assert!(ok.starts_with("HTTP/1.1 200"), "{ok}");
    assert!(ok.to_ascii_lowercase().contains("content-security-policy"));
    assert!(ok.to_ascii_lowercase().contains("frame-ancestors 'none'"));
    // A rebinding name pointing at 127.0.0.1 is refused.
    assert!(get(port, "/", "evil.example:80").await.starts_with("HTTP/1.1 421"));
    // The remote host only while remote access is on.
    assert!(get(port, "/", REMOTE).await.starts_with("HTTP/1.1 421"));
    *lock(&host.service().remote) = Some(REMOTE.into());
    assert!(get(port, "/", REMOTE).await.starts_with("HTTP/1.1 200"));
    // Screen paths get the app; dot files and api paths do not.
    assert!(get(port, "/pair", REMOTE).await.starts_with("HTTP/1.1 200"));
    assert!(get(port, "/.env", REMOTE).await.starts_with("HTTP/1.1 404"));
    assert!(get(port, "/missing.js", REMOTE).await.starts_with("HTTP/1.1 404"));
    let version = get(port, "/api/version", REMOTE).await;
    assert!(version.contains("\"protocol\":1"), "{version}");
}

#[tokio::test]
async fn sockets_need_their_own_origin() {
    let host = start().await;
    let port = host.port();
    let local = format!("127.0.0.1:{port}");
    assert!(open(port, &local, None, &[]).await.is_err());
    assert!(open(port, &local, Some("https://evil.example"), &[]).await.is_err());
    *lock(&host.service().remote) = Some(REMOTE.into());
    assert!(open(port, REMOTE, Some(&format!("http://{local}")), &[]).await.is_err());
    assert!(open(port, REMOTE, Some(&format!("https://{REMOTE}")), &[]).await.is_ok());
}

#[tokio::test]
async fn another_protocol_is_told_to_reload() {
    let host = start().await;
    let port = host.port();
    let local = format!("127.0.0.1:{port}");
    let mut ws = open(port, &local, Some(&format!("http://{local}")), &[]).await.unwrap();
    say(&mut ws, json!({"t":"hello","protocol":PROTOCOL_VERSION + 1,"credential":"local-secret"})).await;
    assert_eq!(next(&mut ws).await["t"], "incompatible");
    assert_eq!(next(&mut ws).await["code"], CLOSE_INCOMPATIBLE);
}

#[tokio::test]
async fn local_needs_the_secret_and_no_proxy() {
    let host = start().await;
    let port = host.port();
    let (mut ws, welcome) = signed_in(port, Some("local-secret"), &[]).await;
    assert_eq!(welcome["principal"]["kind"], "local");
    assert_eq!(call(&mut ws, 1, "admin").await["ok"]["name"], "admin");

    let (mut ws, welcome) = signed_in(port, Some("local-secret"), &[("x-forwarded-for", "100.64.0.2")]).await;
    assert_eq!(welcome["principal"]["kind"], "anonymous");
    assert_eq!(welcome["rejected"], true);
    assert_eq!(call(&mut ws, 1, "admin").await["err"], "DENIED");
    let (_, welcome) = signed_in(port, Some("local-secret"), &[("tailscale-user-login", "a@b")]).await;
    assert_eq!(welcome["principal"]["kind"], "anonymous");

    // Straight to loopback without the secret, or with a wrong one, gets nothing local.
    for credential in [None, Some(""), Some("guess")] {
        let (mut ws, welcome) = signed_in(port, credential, &[]).await;
        assert_eq!(welcome["principal"]["kind"], "anonymous");
        assert_eq!(call(&mut ws, 1, "admin").await["err"], "DENIED");
    }
}

#[tokio::test]
async fn every_call_is_checked() {
    let host = start().await;
    let port = host.port();
    let (mut anon, _) = signed_in(port, None, &[]).await;
    assert_eq!(call(&mut anon, 1, "ping").await["ok"]["args"]["x"], 1);
    assert_eq!(call(&mut anon, 2, "look").await["err"], "DENIED");
    assert_eq!(call(&mut anon, 3, "nope").await["err"], "UNKNOWN");
    let (mut view, welcome) = signed_in(port, Some("view-token"), &[]).await;
    assert_eq!(welcome["principal"]["scope"], "view");
    assert_eq!(call(&mut view, 1, "look").await["id"], 1);
    assert_eq!(call(&mut view, 2, "type").await["err"], "DENIED");
    assert_eq!(call(&mut view, 3, "admin").await["err"], "DENIED");
    let (mut input, _) = signed_in(port, Some("input-token"), &[]).await;
    assert!(call(&mut input, 1, "type").await.get("ok").is_some());
    assert_eq!(call(&mut input, 2, "admin").await["err"], "DENIED");
}

async fn call_once(ws: &mut Ws, id: u32, name: &str, once: &str) -> Value {
    say(ws, json!({"t":"call","id":id,"name":name,"args":{},"once":once})).await;
    next(ws).await
}

#[tokio::test]
async fn a_call_sent_again_with_its_once_key_runs_once() {
    let host = start().await;
    let port = host.port();
    let (mut first, _) = signed_in(port, Some("input-token"), &[]).await;
    assert_eq!(call_once(&mut first, 1, "count", "a").await["ok"], 1);
    // A retry on a new connection gets the first reply; the command does not run again.
    drop(first);
    let (mut again, _) = signed_in(port, Some("input-token"), &[]).await;
    let retried = call_once(&mut again, 7, "count", "a").await;
    assert_eq!((retried["id"].clone(), retried["ok"].clone()), (json!(7), json!(1)));
    // Another key, or another caller with the same key, is a call of its own.
    assert_eq!(call_once(&mut again, 2, "count", "b").await["ok"], 2);
    let (mut other, _) = signed_in(port, Some("view-token"), &[]).await;
    assert_eq!(call_once(&mut other, 1, "look", "a").await["ok"]["name"], "look");
    // A key sent while its call is still running is told so.
    say(&mut again, json!({"t":"call","id":3,"name":"slow","args":{},"once":"c"})).await;
    assert_eq!(call_once(&mut again, 4, "slow", "c").await["err"], "PENDING");
    assert_eq!(next(&mut again).await["ok"], 4);
    assert_eq!(call_once(&mut again, 5, "slow", "c").await["ok"], 4);
    // A call that failed is forgotten and runs again.
    assert_eq!(call_once(&mut again, 6, "fail", "d").await["err"], 5);
    assert_eq!(call_once(&mut again, 8, "fail", "d").await["err"], 6);
}

#[tokio::test]
async fn events_follow_access_and_revoking_closes_the_socket() {
    let host = start().await;
    let port = host.port();
    let (mut local, _) = signed_in(port, Some("local-secret"), &[]).await;
    let (mut view, _) = signed_in(port, Some("view-token"), &[]).await;
    host.publish(Event { name: "secret", access: Access::Local, data: json!(1) });
    host.publish(Event { name: "shared", access: Access::Device(Scope::View), data: json!(2) });
    assert_eq!(next(&mut local).await["name"], "secret");
    assert_eq!(next(&mut local).await["name"], "shared");
    assert_eq!(next(&mut view).await["name"], "shared");
    // A changed scope: only that device signs in again, and is told so with the resync code.
    let (mut input, _) = signed_in(port, Some("input-token"), &[]).await;
    host.resync(|_, p| matches!(p, Principal::Device { id: 2, .. }));
    assert_eq!(next(&mut input).await["code"], CLOSE_SLOW);
    assert!(call(&mut view, 8, "look").await.get("ok").is_some());
    host.disconnect(|_, p| matches!(p, Principal::Device { id: 1, .. }));
    assert_eq!(next(&mut view).await["code"], CLOSE_REVOKED);
    // The desktop stays.
    assert!(call(&mut local, 9, "look").await.get("ok").is_some());
}

#[tokio::test]
async fn a_client_that_falls_behind_is_dropped() {
    let host = start().await;
    let port = host.port();
    let (mut view, _) = signed_in(port, Some("view-token"), &[]).await;
    // Flood without reading: the queue fills and the socket is closed for a resync.
    let big = json!("x".repeat(64 * 1024));
    for _ in 0..(SEND_QUEUE * 8) {
        host.publish(Event { name: "flood", access: Access::Device(Scope::View), data: big.clone() });
    }
    let mut code = None;
    for _ in 0..(SEND_QUEUE * 8 + 2) {
        let message = next(&mut view).await;
        if message["t"] == "closed" {
            code = message["code"].as_u64();
            break;
        }
    }
    assert_eq!(code, Some(u64::from(CLOSE_SLOW)));
}

#[tokio::test]
async fn shutdown_closes_sockets() {
    let host = start().await;
    let (mut ws, _) = signed_in(host.port(), Some("local-secret"), &[]).await;
    host.shutdown();
    assert_eq!(next(&mut ws).await["code"], 1001);
}

/// A link made of two channels, standing in for a peer link.
struct Pipe {
    from: mpsc::Receiver<String>,
    to: mpsc::Sender<String>,
}

impl Link for Pipe {
    type Text = String;
    async fn recv(&mut self) -> Option<String> {
        self.from.recv().await
    }
    async fn send(&mut self, text: &str) -> bool {
        self.to.send(text.to_owned()).await.is_ok()
    }
    async fn close(&mut self, code: u16, _: &'static str) {
        let _ = self.to.send(json!({"t":"closed","code":code}).to_string()).await;
    }
}

async fn peer(host: &Host<Fake>, key: &str) -> (mpsc::Sender<String>, mpsc::Receiver<String>) {
    let (tx, from) = mpsc::channel(8);
    let (to, rx) = mpsc::channel(8);
    let host = host.clone();
    let key = key.to_owned();
    tokio::spawn(async move { host.serve(Pipe { from, to }, key).await });
    (tx, rx)
}

async fn heard(rx: &mut mpsc::Receiver<String>) -> Value {
    serde_json::from_str(&tokio::time::timeout(Duration::from_secs(5), rx.recv()).await.unwrap().unwrap()).unwrap()
}

#[tokio::test]
async fn a_peer_link_runs_the_same_session_with_its_key() {
    let host = start().await;
    let (tx, mut rx) = peer(&host, "device-key").await;
    tx.send(json!({"t":"hello","protocol":PROTOCOL_VERSION,"credential":"peer-token"}).to_string()).await.unwrap();
    assert_eq!(heard(&mut rx).await["principal"]["device"], 3);
    tx.send(json!({"t":"call","id":1,"name":"look","args":{}}).to_string()).await.unwrap();
    assert!(heard(&mut rx).await.get("ok").is_some());
    tx.send(json!({"t":"call","id":2,"name":"admin","args":{}}).to_string()).await.unwrap();
    assert_eq!(heard(&mut rx).await["err"], "DENIED");
    // The desktop's secret is nothing over a peer link, and a token is bound to its key.
    let (tx2, mut rx2) = peer(&host, "other-key").await;
    tx2.send(json!({"t":"hello","protocol":PROTOCOL_VERSION,"credential":"peer-token"}).to_string()).await.unwrap();
    assert_eq!(heard(&mut rx2).await["rejected"], true);
    let (tx3, mut rx3) = peer(&host, "device-key").await;
    tx3.send(json!({"t":"hello","protocol":PROTOCOL_VERSION,"credential":"local-secret"}).to_string()).await.unwrap();
    assert_eq!(heard(&mut rx3).await["principal"]["kind"], "anonymous");
    // Turning a way in off closes its links only.
    host.disconnect(|reach, _| matches!(reach, Reach::Peer(_)));
    assert_eq!(heard(&mut rx).await["code"], CLOSE_REVOKED);
}
