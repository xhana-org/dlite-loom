//! Easy Connect's signaling over public Nostr relays: end-to-end encrypted messages between this
//! computer's key and a device's key, used only to exchange the WebRTC offer and answer.
//!
//! - Messages are ephemeral events of [`KIND`] addressed with a `p` tag; the content is NIP-44
//!   (v2) encrypted to the recipient, so a relay sees who talks to whom, never what.
//! - An incoming event counts only if its signature verifies (the sender's identity and the
//!   message's integrity), it is addressed to this key, it is no older or newer than
//!   [`FRESH_SECS`], and its id was not seen before (a replay, or the same event from another
//!   relay).
//! - Every relay is tried; one that drops, or leaves a ping unanswered ([`PONG_WAIT`]), is retried with a
//!   growing pause.

use futures_util::{SinkExt, StreamExt};
use nostr::prelude::{Event, EventBuilder, EventId, FinalizeEvent, Keys, Kind, PublicKey, Tag, Timestamp, nip44};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, atomic::{AtomicUsize, Ordering}},
    time::Duration,
};
use tokio::sync::{broadcast, mpsc, watch};
use tokio_tungstenite::tungstenite::Message as Frame;

/// An ephemeral kind: relays pass it on and keep nothing.
pub const KIND: u16 = 25050;
/// How far an event's time may be from this computer's clock.
pub const FRESH_SECS: u64 = 120;
/// Messages waiting to be read; more are dropped (a device retries).
pub const INBOX: usize = 64;
const MAX_CONTENT: usize = 128 * 1024;
const SEEN_KEPT: usize = 4096;
const CONNECT_WAIT: Duration = Duration::from_secs(10);
/// The relay ping: whether this computer is still on a relay. How often it goes out, and how long the relay
/// has to answer before that one connection is made anew. A computer that slept, or changed networks, is not
/// told that its connections are gone. It carries nothing, and says nothing of any other computer.
const PING_EVERY: Duration = Duration::from_secs(15);
const PONG_WAIT: Duration = Duration::from_secs(5);
const RETRY_MAX: Duration = Duration::from_secs(60);

/// The public key (hex) of a secret key (hex), or `None` if it is not one.
pub fn public_key(secret: &str) -> Option<String> {
    Keys::parse(secret).ok().map(|keys| keys.public_key().to_hex())
}

/// A decrypted message and who signed it (hex public key).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Message {
    pub from: String,
    pub text: String,
}

/// Running signaling. Dropping it disconnects from every relay.
pub struct Signal {
    keys: Keys,
    out: broadcast::Sender<String>,
    connected: Arc<AtomicUsize>,
    _stop: watch::Sender<bool>,
}

/// What to say on a relay each time it is connected to: whom to (hex public key), and the text.
type Greet = dyn Fn() -> Vec<(String, String)> + Send + Sync;

struct Shared {
    keys: Keys,
    greet: Box<Greet>,
    inbox: mpsc::Sender<Message>,
    seen: Mutex<HashMap<EventId, u64>>,
    connected: Arc<AtomicUsize>,
}

fn now() -> u64 {
    Timestamp::now().as_secs()
}

impl Signal {
    /// Connects to `relays` and listens for messages to the key `secret`. Must run inside a
    /// Tokio runtime. `None` when `secret` is not a key. `greet`: the messages each relay gets once connected to.
    pub fn start(secret: &str, relays: &[String], greet: impl Fn() -> Vec<(String, String)> + Send + Sync + 'static) -> Option<(Signal, mpsc::Receiver<Message>)> {
        let keys = Keys::parse(secret).ok()?;
        let (out, _) = broadcast::channel(16);
        let (inbox, messages) = mpsc::channel(INBOX);
        let (stop, stopped) = watch::channel(false);
        let connected = Arc::new(AtomicUsize::new(0));
        let shared = Arc::new(Shared { keys: keys.clone(), greet: Box::new(greet), inbox, seen: Mutex::new(HashMap::new()), connected: connected.clone() });
        for relay in relays {
            tokio::spawn(run_relay(relay.clone(), shared.clone(), out.subscribe(), stopped.clone()));
        }
        Some((Signal { keys, out, connected, _stop: stop }, messages))
    }

    /// Sends `text` to the key `to` (hex) through every connected relay. False when `to` is not
    /// a key or no relay is connected.
    pub fn send(&self, to: &str, text: &str) -> bool {
        event_frame(&self.keys, to, text).is_some_and(|frame| self.out.send(frame).is_ok())
    }

    /// Relays connected now.
    pub fn connected(&self) -> usize {
        self.connected.load(Ordering::Relaxed)
    }
}

/// `text` to the key `to` (hex), as a relay takes it; `None` when `to` is not a key.
fn event_frame(keys: &Keys, to: &str, text: &str) -> Option<String> {
    let to = PublicKey::from_hex(to).ok()?;
    let content = nip44::encrypt(keys.secret_key(), &to, text, nip44::Version::V2).ok()?;
    let event = EventBuilder::new(Kind::Custom(KIND), content).tag(Tag::public_key(to)).finalize(keys).ok()?;
    let event = serde_json::from_str::<Value>(&event.as_json()).ok()?;
    Some(json!(["EVENT", event]).to_string())
}

impl Shared {
    /// The message in `event`, if it is one for this key that has not been seen.
    fn open(&self, event: &Value) -> Option<Message> {
        let event = Event::from_json(event.to_string()).ok()?;
        let me = self.keys.public_key();
        let at = event.created_at.as_secs();
        let fresh = at.abs_diff(now()) <= FRESH_SECS;
        let mine = event.tags.public_keys().any(|key| key == me);
        if event.kind != Kind::Custom(KIND) || !fresh || !mine || event.content.len() > MAX_CONTENT {
            return None;
        }
        event.verify().ok()?;
        {
            let mut seen = self.seen.lock().unwrap_or_else(|p| p.into_inner());
            let oldest = now().saturating_sub(2 * FRESH_SECS);
            seen.retain(|_, &mut seen_at| seen_at >= oldest);
            if seen.len() >= SEEN_KEPT || seen.insert(event.id, at).is_some() {
                return None;
            }
        }
        let text = nip44::decrypt(self.keys.secret_key(), &event.pubkey, &event.content).ok()?;
        Some(Message { from: event.pubkey.to_hex(), text })
    }
}

type Socket = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// TLS for `wss://` relays: the web's root certificates, with this crate's own crypto provider.
fn tls() -> Option<Arc<rustls::ClientConfig>> {
    static TLS: std::sync::OnceLock<Option<Arc<rustls::ClientConfig>>> = std::sync::OnceLock::new();
    TLS.get_or_init(|| {
        let roots = rustls::RootCertStore { roots: webpki_roots::TLS_SERVER_ROOTS.to_vec() };
        let config = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider()))
            .with_safe_default_protocol_versions()
            .ok()?
            .with_root_certificates(roots)
            .with_no_client_auth();
        Some(Arc::new(config))
    })
    .clone()
}

async fn connect(url: &str) -> Result<Socket, tokio_tungstenite::tungstenite::Error> {
    let connector = tls().map(tokio_tungstenite::Connector::Rustls);
    tokio_tungstenite::connect_async_tls_with_config(url, None, false, connector).await.map(|(socket, _)| socket)
}

async fn run_relay(url: String, shared: Arc<Shared>, mut out: broadcast::Receiver<String>, mut stop: watch::Receiver<bool>) {
    let mut pause = Duration::from_secs(1);
    loop {
        if *stop.borrow() {
            return;
        }
        if let Ok(Ok(mut socket)) = tokio::time::timeout(CONNECT_WAIT, connect(&url)).await {
            let filter = json!({"kinds":[KIND],"#p":[shared.keys.public_key().to_hex()],"since":now().saturating_sub(FRESH_SECS)});
            if socket.send(Frame::text(json!(["REQ", "preset", filter]).to_string())).await.is_ok() {
                shared.connected.fetch_add(1, Ordering::Relaxed);
                pause = Duration::from_secs(1);
                for (to, text) in (shared.greet)() {
                    // One that fails shows in the loop below.
                    if let Some(frame) = event_frame(&shared.keys, &to, &text) { let _ = socket.send(Frame::text(frame)).await; }
                }
                let mut pinged = false;
                let mut due = std::pin::pin!(tokio::time::sleep(PING_EVERY));
                loop {
                    tokio::select! {
                        _ = stop.changed() => {
                            let _ = socket.close(None).await;
                            shared.connected.fetch_sub(1, Ordering::Relaxed);
                            return;
                        }
                        frame = out.recv() => match frame {
                            Ok(text) => if socket.send(Frame::text(text)).await.is_err() { break },
                            Err(broadcast::error::RecvError::Lagged(_)) => {}
                            Err(broadcast::error::RecvError::Closed) => break,
                        },
                        _ = &mut due => {
                            if pinged || socket.send(Frame::Ping(Default::default())).await.is_err() { break }
                            pinged = true;
                            due.as_mut().reset(tokio::time::Instant::now() + PONG_WAIT);
                        }
                        incoming = socket.next() => match incoming {
                            Some(Ok(Frame::Text(text))) => {
                                let Ok(Value::Array(parts)) = serde_json::from_str::<Value>(text.as_str()) else { continue };
                                if parts.first().and_then(Value::as_str) == Some("EVENT")
                                    && let Some(message) = parts.get(2).and_then(|event| shared.open(event))
                                {
                                    let _ = shared.inbox.try_send(message);
                                }
                            }
                            Some(Ok(Frame::Close(_))) | Some(Err(_)) | None => break,
                            Some(Ok(Frame::Pong(_))) => {
                                pinged = false;
                                due.as_mut().reset(tokio::time::Instant::now() + PING_EVERY);
                            }
                            Some(Ok(_)) => {}
                        },
                    }
                }
                shared.connected.fetch_sub(1, Ordering::Relaxed);
            }
        }
        tokio::select! {
            _ = stop.changed() => return,
            _ = tokio::time::sleep(pause) => {}
        }
        pause = (pause * 2).min(RETRY_MAX);
    }
}

#[cfg(test)]
mod tests;
