use super::*;
use tokio::net::TcpListener;

/// A relay that hands every event to every connection (no filters).
async fn relay() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let (tx, _) = broadcast::channel::<String>(64);
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            let tx = tx.clone();
            let mut rx = tx.subscribe();
            tokio::spawn(async move {
                let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
                loop {
                    tokio::select! {
                        incoming = ws.next() => match incoming {
                            Some(Ok(Frame::Text(text))) => {
                                let parts: Vec<Value> = serde_json::from_str(text.as_str()).unwrap();
                                if parts[0] == "EVENT" {
                                    let _ = tx.send(json!(["EVENT", "preset", parts[1]]).to_string());
                                }
                            }
                            Some(Ok(_)) => {}
                            _ => return,
                        },
                        out = rx.recv() => if ws.send(Frame::text(out.unwrap())).await.is_err() { return },
                    }
                }
            });
        }
    });
    format!("ws://127.0.0.1:{port}")
}

fn secret() -> String {
    Keys::generate().secret_key().to_secret_hex()
}

async fn ready(signal: &Signal) {
    for _ in 0..100 {
        if signal.connected() > 0 {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("no relay");
}

#[tokio::test]
async fn only_the_addressee_reads_a_message_and_knows_who_sent_it() {
    let url = relay().await;
    let (host_secret, phone_secret, other_secret) = (secret(), secret(), secret());
    let (host, mut host_inbox) = Signal::start(&host_secret, &[url.clone()], Vec::new).unwrap();
    let (phone, mut phone_inbox) = Signal::start(&phone_secret, &[url.clone()], Vec::new).unwrap();
    let (_other, mut other_inbox) = Signal::start(&other_secret, &[url], Vec::new).unwrap();
    ready(&host).await;
    ready(&phone).await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(phone.send(&public_key(&host_secret).unwrap(), "offer"));
    let got = tokio::time::timeout(Duration::from_secs(5), host_inbox.recv()).await.unwrap().unwrap();
    assert_eq!(got, Message { from: public_key(&phone_secret).unwrap(), text: "offer".into() });
    assert!(host.send(&got.from, "answer"));
    let back = tokio::time::timeout(Duration::from_secs(5), phone_inbox.recv()).await.unwrap().unwrap();
    assert_eq!(back.text, "answer");
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(other_inbox.try_recv().is_err());
    assert!(host_inbox.try_recv().is_err(), "the host does not read its own answer");
}

fn shared(secret: &str) -> (Shared, mpsc::Receiver<Message>) {
    let (inbox, rx) = mpsc::channel(4);
    let keys = Keys::parse(secret).unwrap();
    (Shared { keys, greet: Box::new(Vec::new), inbox, seen: Mutex::new(HashMap::new()), connected: Arc::new(AtomicUsize::new(0)) }, rx)
}

fn event(from: &Keys, to: &Keys, text: &str, at: u64) -> Value {
    let content = nip44::encrypt(from.secret_key(), &to.public_key(), text, nip44::Version::V2).unwrap();
    let event = EventBuilder::new(Kind::Custom(KIND), content)
        .tag(Tag::public_key(to.public_key()))
        .custom_created_at(Timestamp::from(at))
        .finalize(from)
        .unwrap();
    serde_json::from_str(&event.as_json()).unwrap()
}

#[test]
fn replays_stale_and_tampered_events_are_dropped() {
    let host_secret = secret();
    let (host, _) = shared(&host_secret);
    let host_keys = Keys::parse(&host_secret).unwrap();
    let phone = Keys::generate();
    let good = event(&phone, &host_keys, "offer", now());
    assert_eq!(host.open(&good).unwrap().text, "offer");
    assert!(host.open(&good).is_none(), "a replay");
    assert!(host.open(&event(&phone, &host_keys, "old", now() - FRESH_SECS - 5)).is_none());
    assert!(host.open(&event(&phone, &host_keys, "ahead", now() + FRESH_SECS + 5)).is_none());
    let mut forged = event(&phone, &host_keys, "x", now());
    forged["pubkey"] = json!(Keys::generate().public_key().to_hex());
    assert!(host.open(&forged).is_none(), "someone else's name on it");
    let mut changed = event(&phone, &host_keys, "x", now());
    changed["content"] = json!(event(&phone, &host_keys, "y", now())["content"]);
    assert!(host.open(&changed).is_none(), "content changed after signing");
    assert!(host.open(&event(&phone, &Keys::generate(), "not for me", now())).is_none());
}

/// A `wss://` relay is reached over TLS with this crate's own crypto provider: a server that does
/// not speak TLS is a failed connection, not a panic (which would end the relay's task for good).
#[tokio::test]
async fn a_secure_relay_that_fails_its_handshake_is_just_a_failed_connection() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        while let Ok((socket, _)) = listener.accept().await {
            drop(socket);
        }
    });
    let attempt = tokio::spawn(async move { connect(&format!("wss://127.0.0.1:{port}")).await.is_err() });
    assert!(attempt.await.expect("no panic"), "not a TLS server");
}

/// What a computer finds after it slept: the connection looks open, and nothing comes over it.
#[tokio::test]
async fn a_relay_gone_silent_is_connected_to_again() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (_signal, _inbox) = Signal::start(&secret(), &[url], Vec::new).unwrap();
    let (stream, _) = listener.accept().await.unwrap();
    // Taken and never read again.
    let _silent = tokio_tungstenite::accept_async(stream).await.unwrap();
    tokio::time::sleep(Duration::from_millis(100)).await;
    tokio::time::pause();
    let again = tokio::time::timeout(PING_EVERY + PONG_WAIT + Duration::from_secs(2), listener.accept()).await;
    assert!(again.is_ok(), "it connects anew");
}

#[tokio::test]
async fn a_relay_that_answers_is_kept() {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("ws://{}", listener.local_addr().unwrap());
    let (_signal, _inbox) = Signal::start(&secret(), &[url], Vec::new).unwrap();
    let (stream, _) = listener.accept().await.unwrap();
    let mut ws = tokio_tungstenite::accept_async(stream).await.unwrap();
    let pings = std::sync::Arc::new(AtomicUsize::new(0));
    let count = pings.clone();
    // Reading is what answers a ping.
    tokio::spawn(async move { while let Some(Ok(frame)) = ws.next().await { if frame.is_ping() { assert!(frame.is_empty(), "it carries nothing"); count.fetch_add(1, Ordering::Relaxed); } } });
    tokio::time::sleep(Duration::from_millis(100)).await;
    tokio::time::pause();
    for _ in 0..40 {
        tokio::time::advance(Duration::from_secs(1)).await;
        tokio::time::resume();
        tokio::time::sleep(Duration::from_millis(5)).await;
        tokio::time::pause();
    }
    tokio::time::resume();
    assert_eq!(pings.load(Ordering::Relaxed), 2, "one each fifteen seconds");
    assert!(tokio::time::timeout(Duration::from_millis(50), listener.accept()).await.is_err(), "no second connection");
}

#[tokio::test]
async fn a_relay_connected_to_gets_the_greeting() {
    let url = relay().await;
    let (host_secret, phone_secret) = (secret(), secret());
    let (phone, mut inbox) = Signal::start(&phone_secret, &[url.clone()], Vec::new).unwrap();
    ready(&phone).await;
    let to = public_key(&phone_secret).unwrap();
    let _host = Signal::start(&host_secret, &[url], move || vec![(to.clone(), "up".into())]).unwrap();
    let got = tokio::time::timeout(Duration::from_secs(5), inbox.recv()).await.unwrap().unwrap();
    assert_eq!(got, Message { from: public_key(&host_secret).unwrap(), text: "up".into() });
}
