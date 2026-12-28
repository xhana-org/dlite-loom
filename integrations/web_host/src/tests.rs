use super::*;
use futures_util::{SinkExt, StreamExt};
use loom_contract::Scope;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio_tungstenite::tungstenite::{self, client::IntoClientRequest};

const REMOTE: &str = "pc.tail1.ts.net";

struct Fake {
    remote: Mutex<Option<String>>,
}

impl Service for Fake {
    fn signaling_origins(&self) -> &'static [&'static str] { &["wss://relay.example"] }
    type Id = u32;
    type Session = Mutex<Option<String>>;
    fn authenticate(&self, credential: &str, challenge: &str, reach: Reach<&str>) -> Principal<u32> {
        match credential {
            signed if signed == format!("signed:{challenge}") => Principal::Device { id: 4, scope: Scope::View },
            "local-secret" if reach == Reach::Local => Principal::Local,
            "peer-token" if reach == Reach::Peer("device-key") => Principal::Device { id: 3, scope: Scope::View },
            "view-token" => Principal::Device { id: 1, scope: Scope::View },
            "manage-token" => Principal::Device { id: 2, scope: Scope::Manage },
            "agent-credential" if reach == Reach::Local => Principal::Agent { tab: 7, binding: 1 },
            _ => Principal::Anonymous,
        }
    }
    fn access(&self, name: &str) -> Option<Access> {
        Some(match name {
            "ping" => Access::Public,
            "look" | "follow" | "unfollow" => Access::Device(Scope::View),
            "type" => Access::Device(Scope::Manage),
            "admin" => Access::Local,
            "talk" => Access::Agent,
            _ => return None,
        })
    }
    async fn call(&self, session: Arc<Self::Session>, _caller: &Principal<u32>, name: &str, args: Value) -> Answer {
        if name == "follow" || name == "unfollow" {
            *lock(&session) = (name == "follow").then(|| args["tab"].as_str().unwrap().to_owned());
            return ok(());
        }
        ok(json!({"name":name,"args":args}))
    }
    fn remote_host(&self) -> Option<String> {
        lock(&self.remote).clone()
    }
    fn asset(&self, path: &str) -> Option<Asset> {
        matches!(path, "index.html" | "frame.html").then(|| Asset {
            bytes: Cow::Borrowed(b"<!doctype html>"), mime: "text/html", immutable: false,
            sandboxed_frame: path == "frame.html",
        })
    }
    fn bundle(&self) -> String {
        "b1".into()
    }
    fn device_name(&self) -> Option<&str> {
        Some("desk")
    }
}

#[tokio::test]
async fn only_signed_in_clients_hear_the_computer_name() {
    let host = start().await;
    for (credential, name) in [(None, json!(null)), (Some("wrong"), json!(null)), (Some("view-token"), json!("desk")), (Some("local-secret"), json!("desk"))] {
        let (_, welcome) = signed_in(host.port(), credential, &[]).await;
        assert_eq!(welcome["name"], name, "{credential:?}");
    }
}

async fn start() -> Host<Fake> {
    let listener = bind(0, 0).await.unwrap();
    let (host, server) = Host::start(listener, Fake { remote: Mutex::new(None) }, &[]).unwrap();
    tokio::spawn(server);
    host
}

async fn get(port: u16, path: &str, host: &str) -> String {
    get_with(port, path, host, &[]).await
}

async fn get_with(port: u16, path: &str, host: &str, extra: &[(&str, &str)]) -> String {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    let extra: String = extra.iter().map(|(k, v)| format!("{k}: {v}\r\n")).collect();
    let request = format!("GET {path} HTTP/1.1\r\nHost: {host}\r\n{extra}Connection: close\r\n\r\n");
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

/// The challenge a connection opens with.
async fn challenge(ws: &mut Ws) -> String {
    let first = next(ws).await;
    assert_eq!(first["t"], "challenge");
    first["nonce"].as_str().unwrap().to_owned()
}

/// Signs in with `credential`, where `{nonce}` stands for this connection's challenge.
async fn signed_in(port: u16, credential: Option<&str>, extra: &[(&str, &str)]) -> (Ws, Value) {
    let host = format!("127.0.0.1:{port}");
    let mut ws = open(port, &host, Some(&format!("http://{host}")), extra).await.unwrap();
    let nonce = challenge(&mut ws).await;
    let credential = credential.map(|c| c.replace("{nonce}", &nonce));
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
    let frame = get(port, "/frame.html", &format!("127.0.0.1:{port}")).await;
    assert!(frame.contains("sandbox allow-scripts; default-src 'none'"));
    assert!(frame.contains("frame-ancestors 'self'"));
    assert!(ok.contains("wss://relay.example"));
    assert!(!frame.contains("wss://relay.example"));
    assert!(!frame.contains("allow-same-origin"));
    assert!(!ok.contains("script-src 'unsafe-inline'"));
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
    assert!(get(port, "/api/any", REMOTE).await.starts_with("HTTP/1.1 404"));
}

#[tokio::test]
async fn sockets_need_their_own_origin() {
    let host = start().await;
    let port = host.port();
    let local = format!("127.0.0.1:{port}");
    // No origin is no browser: a program on this computer, straight to loopback, may sign in.
    assert!(open(port, &local, None, &[]).await.is_ok());
    assert!(open(port, &local, None, &[("x-forwarded-for", "10.0.0.2")]).await.is_err());
    assert!(open(port, &local, Some("https://evil.example"), &[]).await.is_err());
    *lock(&host.service().remote) = Some(REMOTE.into());
    assert!(open(port, REMOTE, None, &[]).await.is_err());
    assert!(open(port, REMOTE, Some(&format!("http://{local}")), &[]).await.is_err());
    assert!(open(port, REMOTE, Some(&format!("https://{REMOTE}")), &[]).await.is_ok());
}

#[tokio::test]
async fn another_protocol_is_told_to_reload() {
    let host = start().await;
    let port = host.port();
    let local = format!("127.0.0.1:{port}");
    let mut ws = open(port, &local, Some(&format!("http://{local}")), &[]).await.unwrap();
    challenge(&mut ws).await;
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

    // A loopback name reached through a proxy (Tailscale Serve passes on the client's Host) is
    // refused outright, with remote access on or off.
    let local = format!("127.0.0.1:{port}");
    for remote in [None, Some(REMOTE)] {
        *lock(&host.service().remote) = remote.map(Into::into);
        for proxy in [("x-forwarded-host", REMOTE), ("x-forwarded-for", "100.64.0.2"), ("tailscale-user-login", "a@b")] {
            assert!(open(port, &local, Some(&format!("http://{local}")), &[proxy]).await.is_err(), "{proxy:?}");
            assert!(get_with(port, "/", &local, &[proxy]).await.starts_with("HTTP/1.1 421"), "{proxy:?}");
        }
    }

    // Straight to loopback without the secret, or with a wrong one, gets nothing local.
    for credential in [None, Some(""), Some("guess")] {
        let (mut ws, welcome) = signed_in(port, credential, &[]).await;
        assert_eq!(welcome["principal"]["kind"], "anonymous");
        assert_eq!(call(&mut ws, 1, "admin").await["err"], "DENIED");
    }
}

#[tokio::test]
async fn a_signature_is_good_for_its_own_connection_only() {
    let host = start().await;
    let port = host.port();
    let (_, welcome) = signed_in(port, Some("signed:{nonce}"), &[]).await;
    assert_eq!(welcome["principal"]["device"], 4);
    // Each connection opens with a fresh challenge; one signed for another is refused.
    let local = format!("127.0.0.1:{port}");
    let mut first = open(port, &local, Some(&format!("http://{local}")), &[]).await.unwrap();
    let mut second = open(port, &local, Some(&format!("http://{local}")), &[]).await.unwrap();
    let (old, new) = (challenge(&mut first).await, challenge(&mut second).await);
    assert_ne!(old, new);
    say(&mut second, json!({"t":"hello","protocol":PROTOCOL_VERSION,"credential":format!("signed:{old}")})).await;
    assert_eq!(next(&mut second).await["rejected"], true);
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
    let (mut input, _) = signed_in(port, Some("manage-token"), &[]).await;
    assert!(call(&mut input, 1, "type").await.get("ok").is_some());
    assert_eq!(call(&mut input, 2, "admin").await["err"], "DENIED");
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
    let (mut input, _) = signed_in(port, Some("manage-token"), &[]).await;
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
    let mut rx = rx;
    let first = heard(&mut rx).await;
    assert_eq!((&first["t"], &first["bundle"]), (&json!("challenge"), &json!("b1")));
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

#[tokio::test]
async fn a_peer_gets_the_ui_in_pieces_whatever_its_protocol() {
    let host = start().await;
    let ask = |path: &str, at: usize| json!({"t":"asset","path":path,"at":at}).to_string();
    let inflate = |answer: &Value| {
        let bytes = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, answer["data"].as_str().unwrap()).unwrap();
        let mut text = String::new();
        std::io::Read::read_to_string(&mut flate2::read::DeflateDecoder::new(&bytes[..]), &mut text).unwrap();
        text
    };
    for (protocol, opening) in [(PROTOCOL_VERSION, "welcome"), (PROTOCOL_VERSION + 1, "incompatible")] {
        let (tx, mut rx) = peer(&host, "device-key").await;
        tx.send(json!({"t":"hello","protocol":protocol,"credential":null}).to_string()).await.unwrap();
        assert_eq!(heard(&mut rx).await["t"], opening);
        tx.send(ask("index.html", 0)).await.unwrap();
        let whole = heard(&mut rx).await;
        assert_eq!((inflate(&whole).as_str(), &whole["size"]), ("<!doctype html>", &json!(15)));
        tx.send(ask("index.html", 9)).await.unwrap();
        assert_eq!(inflate(&heard(&mut rx).await), " html>");
        // Past the end, and a file that is not there.
        tx.send(ask("index.html", 99)).await.unwrap();
        assert_eq!(inflate(&heard(&mut rx).await), "");
        tx.send(ask("none.js", 0)).await.unwrap();
        assert_eq!(heard(&mut rx).await["size"], json!(null));
    }
    // Before it says who it is, a peer may take the UI, and nothing else.
    let (tx, mut rx) = peer(&host, "device-key").await;
    tx.send(ask("index.html", 0)).await.unwrap();
    assert_eq!(inflate(&heard(&mut rx).await), "<!doctype html>");
    tx.send(json!({"t":"call","id":1,"name":"ping"}).to_string()).await.unwrap();
    assert_eq!(heard(&mut rx).await["code"], 1008);
    // On another protocol nothing else is served.
    let (tx, mut rx) = peer(&host, "device-key").await;
    tx.send(json!({"t":"hello","protocol":PROTOCOL_VERSION + 1,"credential":"peer-token"}).to_string()).await.unwrap();
    assert_eq!(heard(&mut rx).await["t"], "incompatible");
    tx.send(json!({"t":"call","id":1,"name":"look"}).to_string()).await.unwrap();
    assert_eq!(heard(&mut rx).await["code"], CLOSE_INCOMPATIBLE);
}

/// An agent's `xhana` on this computer: no origin, its session's credential, one call.
#[cfg(feature = "client")]
#[test]
fn a_lost_reply_after_sign_in_is_not_a_connection_refusal() {
    use crate::client::{Unanswered, call};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap().to_string();
    let server = std::thread::spawn(move || {
        let mut socket = tungstenite::accept(listener.accept().unwrap().0).unwrap();
        socket.read().unwrap();
        socket.send(tungstenite::Message::text(r#"{"t":"welcome"}"#)).unwrap();
        let message = socket.read().unwrap();
        assert_eq!(serde_json::from_str::<Value>(message.to_text().unwrap()).unwrap()["t"], "call");
    });
    let result = call(&address, "agent", "talk", json!({}), Duration::ZERO);
    server.join().unwrap();
    assert_eq!(result, Err(Unanswered::Unconfirmed));
}

#[cfg(feature = "client")]
#[tokio::test(flavor = "multi_thread")]
async fn a_program_here_makes_one_call_as_its_agent() {
    use crate::client::{Unanswered, call};
    let host = start().await;
    let address = format!("127.0.0.1:{}", host.port());
    let run = |credential: &'static str, name: &'static str| {
        let address = address.clone();
        tokio::task::spawn_blocking(move || call(&address, credential, name, json!({"to":"kiwi"}), Duration::ZERO))
    };
    assert_eq!(run("agent-credential", "talk").await.unwrap(), Ok(Ok(json!({"name":"talk","args":{"to":"kiwi"}}))));
    // An agent reaches its own commands only; a credential the host does not know is turned away.
    assert_eq!(run("agent-credential", "look").await.unwrap(), Ok(Err(json!("DENIED"))));
    assert_eq!(run("manage-token", "talk").await.unwrap(), Ok(Err(json!("DENIED"))));
    assert_eq!(run("nobody", "talk").await.unwrap(), Err(Unanswered::Rejected));
    host.shutdown();
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    assert_eq!(run("agent-credential", "talk").await.unwrap(), Err(Unanswered::Unreachable));
}

/// Who `credential` signs in as over a socket opened with this `Host`, origin and headers; `None`
/// when the request is refused before any sign-in.
async fn who(port: u16, host: &str, origin: Option<&str>, extra: &[(&str, &str)], credential: &str) -> Option<String> {
    let mut ws = open(port, host, origin, extra).await.ok()?;
    challenge(&mut ws).await;
    say(&mut ws, json!({"t":"hello","protocol":PROTOCOL_VERSION,"credential":credential})).await;
    Some(next(&mut ws).await["principal"]["kind"].as_str()?.to_owned())
}

async fn raw(port: u16, head: &str) -> String {
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port)).await.unwrap();
    stream.write_all(format!("{head}Connection: close\r\n\r\n").as_bytes()).await.unwrap();
    let mut text = String::new();
    let _ = stream.read_to_string(&mut text).await;
    text
}

/// Every way in that ends at this loopback port, and what it must never pass for. Only a request
/// straight to a listed loopback name, with no proxy's headers, reaches as `Local`; and even that
/// is only where the desktop's secret and an agent's credential are accepted, never a grant.
#[tokio::test]
async fn no_way_in_but_straight_to_loopback_passes_for_local() {
    let host = start().await;
    let port = host.port();
    *lock(&host.service().remote) = Some(REMOTE.into());
    let local = format!("127.0.0.1:{port}");
    let local_page = format!("http://{local}");
    let remote_page = format!("https://{REMOTE}");

    // Tailscale Serve and Funnel (one proxy: it keeps the client's Host and always adds these),
    // and a user's own reverse proxy that says it is one (nginx's usual X-Real-IP, Apache's
    // X-Forwarded-Server and Via, RFC 7239 Forwarded), carrying a loopback Host: refused.
    let proxied: [(&str, &str); 8] = [
        ("x-forwarded-host", REMOTE),
        ("x-forwarded-for", "100.64.0.2"),
        ("x-forwarded-proto", "https"),
        ("tailscale-user-login", "a@b"),
        ("forwarded", "for=100.64.0.2"),
        ("x-real-ip", "192.168.0.9"),
        ("x-forwarded-server", "proxy.lan"),
        ("via", "1.1 proxy.lan"),
    ];
    for header in proxied {
        for name in [local.clone(), format!("localhost:{port}"), format!("LOCALHOST:{port}")] {
            assert!(get_with(port, "/", &name, &[header]).await.starts_with("HTTP/1.1 421"), "{name} {header:?}");
            for credential in ["local-secret", "agent-credential"] {
                assert_eq!(who(port, &name, None, &[header], credential).await, None, "{name} {header:?}");
                assert_eq!(who(port, &name, Some(&local_page), &[header], credential).await, None, "{name} {header:?}");
            }
        }
    }

    // The private address, as Serve and Funnel deliver it: a device's way in, never the desktop's
    // or an agent's, and never a socket without its page's origin.
    for name in [REMOTE.to_owned(), format!("{REMOTE}:443"), REMOTE.to_ascii_uppercase()] {
        let headers = [("x-forwarded-host", name.as_str()), ("x-forwarded-for", "100.64.0.2")];
        assert_eq!(who(port, &name, None, &headers, "local-secret").await, None, "{name}");
        for credential in ["local-secret", "agent-credential"] {
            assert_eq!(who(port, &name, Some(&remote_page), &headers, credential).await.as_deref(), Some("anonymous"), "{name}");
        }
    }

    // Names that point at this computer but are not the listed loopback names (a proxy that keeps
    // its own public name, another loopback spelling, a rebinding name): refused.
    for name in [
        "loom.example.com".to_owned(),
        "127.0.0.1".to_owned(),
        format!("127.0.0.1:{port}."),
        format!("127.0.0.2:{port}"),
        format!("[::1]:{port}"),
        format!("0.0.0.0:{port}"),
        format!("localhost.:{port}"),
        format!("{REMOTE}:{port}"),
    ] {
        assert!(get(port, "/", &name).await.starts_with("HTTP/1.1 421"), "{name}");
        assert_eq!(who(port, &name, None, &[], "local-secret").await, None, "{name}");
    }

    // No Host, or two (a smuggled loopback name beside the real one), is no allowed name.
    assert!(!raw(port, "GET / HTTP/1.1\r\n").await.starts_with("HTTP/1.1 200"));
    for (first, second) in [(REMOTE, local.as_str()), (local.as_str(), REMOTE)] {
        let answer = raw(port, &format!("GET / HTTP/1.1\r\nHost: {first}\r\nHost: {second}\r\n")).await;
        assert!(!answer.starts_with("HTTP/1.1 200"), "{first} {second}: {answer}");
    }

    // What no server can tell apart: a TCP forwarder on this computer (`tailscale serve --tcp`,
    // `ssh -L`, `netsh portproxy`, socat) or a proxy that rewrites Host and adds nothing. It reaches
    // as `Local`, and gets only what anyone gets: the secrets are the gate, not the address.
    for credential in ["", "guess", "signed:other"] {
        assert_eq!(who(port, &local, None, &[], credential).await.as_deref(), Some("anonymous"));
    }
}

#[tokio::test]
async fn only_a_subscribed_connection_receives_updates_and_new_connections_start_empty() {
    let host = start().await;
    let (mut a, _) = signed_in(host.port(), Some("view-token"), &[]).await;
    let (mut b, _) = signed_in(host.port(), Some("view-token"), &[]).await;
    let publish = |tab: &str| {
        host.publish_where(Event { name: "changed", access: Access::Device(Scope::View), data: json!(tab) },
            |session| lock(session).as_deref() == Some(tab));
    };
    say(&mut a, json!({"t":"call","id":1,"name":"follow","args":{"tab":"t1"}})).await;
    assert_eq!(next(&mut a).await, json!({"t":"reply","id":1,"ok":null}));
    publish("t2");
    publish("t1");
    assert_eq!(next(&mut a).await["data"], "t1");
    assert_eq!(call(&mut b, 2, "look").await["id"], 2);
    assert_eq!(call(&mut a, 3, "unfollow").await["id"], 3);
    publish("t1");
    assert_eq!(call(&mut a, 4, "look").await["id"], 4);
}
