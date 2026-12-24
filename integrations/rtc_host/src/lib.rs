//! Easy Connect's peer links: answers a device's WebRTC offer (an offer that was already
//! admitted) and hands over its data channel as a [`Link`].
//!
//! - No trickle: the answer goes out once candidates are gathered (or [`GATHER_WAIT`] passed),
//!   so one signaling round trip is usually enough. Candidates found after the answer went out
//!   are handed over once, together ([`Late`]), and the device's late ones are taken the same
//!   way ([`Rtc::add_candidates`]). No TURN: a pair that cannot reach each other
//!   directly fails, and the device is pointed to Private Connect.
//! - The device opens one ordered, reliable channel named [`CHANNEL`]. A connection whose
//!   channel does not open within [`OPEN_WAIT`] is closed.
//! - One connection per device key: a new offer from the same key (the phone changed network
//!   or came back) replaces the old one. At most [`MAX_PEERS`] at once.
//! - Data channels carry at most 16 KiB per message, so each text message is sent as binary
//!   pieces: a first byte of 1 means more follows, 0 ends the message. A close is sent as the
//!   message `{"t":"closed","code":N}` before the channel closes.

use bytes::BytesMut;
use loom_contract::Link;
use std::{
    sync::{Arc, Mutex, atomic::{AtomicU64, Ordering}},
    time::Duration,
};
use tokio::sync::{Notify, mpsc, oneshot};
use webrtc::{
    data_channel::{DataChannel, DataChannelEvent},
    peer_connection::{
        PeerConnection, PeerConnectionBuilder, PeerConnectionEventHandler, RTCConfigurationBuilder,
        RTCIceCandidateInit, RTCIceGatheringState, RTCIceServer, RTCPeerConnectionIceEvent,
        RTCPeerConnectionState, RTCSessionDescription,
    },
};

pub const CHANNEL: &str = "preset";
pub const MAX_PEERS: usize = 16;
pub const OPEN_WAIT: Duration = Duration::from_secs(30);
pub const GATHER_WAIT: Duration = Duration::from_secs(5);
/// How long after the answer late candidates are collected before they go out.
pub const LATE_WAIT: Duration = Duration::from_secs(10);
/// The most candidates taken from one device message.
pub const MAX_CANDIDATES: usize = 32;
/// The longest message, put back together.
pub const MAX_MESSAGE: usize = 16 << 20;
/// Public STUN servers, so a computer behind NAT can tell its outside address.
pub const DEFAULT_STUN: [&str; 2] = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];
const PIECE: usize = 16 * 1024 - 1;
const INBOX: usize = 64;

type Peer = Arc<dyn PeerConnection>;

struct Entry {
    id: u64,
    key: String,
    session: String,
    peer: Peer,
    closing: Arc<Notify>,
}

/// Answers offers; keeps track of the connections it made.
pub struct Rtc {
    stun: Vec<String>,
    peers: Arc<Mutex<Vec<Entry>>>,
    next: AtomicU64,
}

/// The answer to an offer: its SDP, the channel to come, and the candidates found too late
/// for the SDP.
pub struct Answer {
    pub sdp: String,
    pub opening: Opening,
    pub late: Late,
}

/// Candidates this side found after the answer went out.
pub struct Late {
    found: Arc<Mutex<Found>>,
    gathered: Arc<Notify>,
}

#[derive(Default)]
struct Found {
    answered: bool,
    late: Vec<String>,
}

impl Late {
    /// The late candidates (`candidate:…` lines), once gathering ends or [`LATE_WAIT`] passed;
    /// often none.
    pub async fn found(self) -> Vec<String> {
        let _ = tokio::time::timeout(LATE_WAIT, self.gathered.notified()).await;
        std::mem::take(&mut self.found.lock().unwrap_or_else(|p| p.into_inner()).late)
    }
}

/// A channel on its way to opening.
pub struct Opening {
    opened: oneshot::Receiver<Channel>,
    closing: Arc<Notify>,
}

impl Opening {
    /// The device's channel once open; `None` if it did not open in time (the connection is
    /// then closed).
    pub async fn opened(self) -> Option<Channel> {
        let channel = tokio::time::timeout(OPEN_WAIT, self.opened).await.ok()?.ok();
        if channel.is_none() {
            self.closing.notify_one();
        }
        channel
    }
}

/// The device's data channel as a [`Link`]. Dropping it closes the connection.
pub struct Channel {
    channel: Arc<dyn DataChannel>,
    inbox: mpsc::Receiver<String>,
    closing: Arc<Notify>,
}

impl Drop for Channel {
    fn drop(&mut self) {
        self.closing.notify_one();
    }
}

impl Link for Channel {
    type Text = String;
    async fn recv(&mut self) -> Option<String> {
        self.inbox.recv().await
    }
    async fn send(&mut self, text: &str) -> bool {
        let bytes = text.as_bytes();
        let mut pieces = bytes.chunks(PIECE).peekable();
        if bytes.is_empty() {
            return self.channel.send(BytesMut::from(&[0u8][..])).await.is_ok();
        }
        while let Some(piece) = pieces.next() {
            let mut frame = BytesMut::with_capacity(piece.len() + 1);
            frame.extend_from_slice(&[u8::from(pieces.peek().is_some())]);
            frame.extend_from_slice(piece);
            if self.channel.send(frame).await.is_err() {
                return false;
            }
        }
        true
    }
    async fn close(&mut self, code: u16, _reason: &'static str) {
        let _ = self.send(&format!(r#"{{"t":"closed","code":{code}}}"#)).await;
        // Closing resets the stream, which drops what is still queued: let the close go first.
        for _ in 0..20 {
            if self.channel.outstanding_bytes().await.map_or(true, |bytes| bytes == 0) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        let _ = self.channel.close().await;
    }
}

struct Handler {
    opened: Mutex<Option<oneshot::Sender<Channel>>>,
    closing: Arc<Notify>,
    gathered: Arc<Notify>,
    late_gathered: Arc<Notify>,
    found: Arc<Mutex<Found>>,
}

#[async_trait::async_trait]
impl PeerConnectionEventHandler for Handler {
    async fn on_ice_gathering_state_change(&self, state: RTCIceGatheringState) {
        if state == RTCIceGatheringState::Complete {
            self.gathered.notify_one();
            self.late_gathered.notify_one();
        }
    }

    async fn on_ice_candidate(&self, event: RTCPeerConnectionIceEvent) {
        let mut found = self.found.lock().unwrap_or_else(|p| p.into_inner());
        if found.answered && let Ok(init) = event.candidate.to_json() {
            found.late.push(init.candidate);
        }
    }

    async fn on_connection_state_change(&self, state: RTCPeerConnectionState) {
        if matches!(state, RTCPeerConnectionState::Failed | RTCPeerConnectionState::Closed) {
            self.closing.notify_one();
        }
    }

    async fn on_data_channel(&self, channel: Arc<dyn DataChannel>) {
        if channel.label().await.ok().as_deref() != Some(CHANNEL) {
            let _ = channel.close().await;
            return;
        }
        let Some(opened) = self.opened.lock().unwrap_or_else(|p| p.into_inner()).take() else {
            // One channel per connection.
            let _ = channel.close().await;
            return;
        };
        let closing = self.closing.clone();
        tokio::spawn(read(channel, opened, closing));
    }
}

/// Reads the channel: hands it over when it opens, then puts its messages back together.
async fn read(channel: Arc<dyn DataChannel>, opened: oneshot::Sender<Channel>, closing: Arc<Notify>) {
    let (tx, inbox) = mpsc::channel(INBOX);
    let mut opened = Some((opened, inbox));
    let mut message: Vec<u8> = Vec::new();
    while let Some(event) = channel.poll().await {
        match event {
            DataChannelEvent::OnOpen => {
                if let Some((opened, inbox)) = opened.take() {
                    let link = Channel { channel: channel.clone(), inbox, closing: closing.clone() };
                    if opened.send(link).is_err() {
                        break;
                    }
                }
            }
            DataChannelEvent::OnMessage(piece) => {
                let Some((&more, data)) = piece.data.split_first() else { continue };
                if message.len() + data.len() > MAX_MESSAGE {
                    break;
                }
                message.extend_from_slice(data);
                if more == 0 {
                    let Ok(text) = String::from_utf8(std::mem::take(&mut message)) else { break };
                    if tx.send(text).await.is_err() {
                        break;
                    }
                }
            }
            DataChannelEvent::OnClose => break,
            _ => {}
        }
    }
    closing.notify_one();
}

impl Rtc {
    /// `stun`: STUN server URLs (`stun:host:port`); empty for host candidates only.
    pub fn new(stun: Vec<String>) -> Self {
        Rtc { stun, peers: Arc::new(Mutex::new(Vec::new())), next: AtomicU64::new(1) }
    }

    fn peers(&self) -> std::sync::MutexGuard<'_, Vec<Entry>> {
        self.peers.lock().unwrap_or_else(|p| p.into_inner())
    }

    /// Answers the offer `sdp` from the device `key`: returns the answer's SDP and the channel
    /// to come. Errors are codes the device is told: `BUSY` (too many connections), `OFFER`
    /// (an offer this side cannot take), `FAILED`.
    pub async fn answer(&self, key: &str, session: &str, sdp: &str) -> Result<Answer, &'static str> {
        {
            let peers = self.peers();
            for entry in peers.iter().filter(|e| e.key == key) {
                entry.closing.notify_one();
            }
            if peers.iter().filter(|e| e.key != key).count() >= MAX_PEERS {
                return Err("BUSY");
            }
        }
        let offer = RTCSessionDescription::offer(sdp.to_owned()).map_err(|_| "OFFER")?;
        let closing = Arc::new(Notify::new());
        let (opened_tx, opened) = oneshot::channel();
        let gathered = Arc::new(Notify::new());
        let late_gathered = Arc::new(Notify::new());
        let found = Arc::new(Mutex::new(Found::default()));
        let handler = Arc::new(Handler {
            opened: Mutex::new(Some(opened_tx)),
            closing: closing.clone(),
            gathered: gathered.clone(),
            late_gathered: late_gathered.clone(),
            found: found.clone(),
        });
        let servers = if self.stun.is_empty() { vec![] } else { vec![RTCIceServer { urls: self.stun.clone(), ..Default::default() }] };
        let peer: Peer = Arc::new(
            PeerConnectionBuilder::new()
                .with_configuration(RTCConfigurationBuilder::new().with_ice_servers(servers).build())
                .with_handler(handler)
                .with_udp_addrs(vec!["0.0.0.0:0", "[::]:0"])
                .build()
                .await
                .map_err(|_| "FAILED")?,
        );
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        self.peers().push(Entry { id, key: key.to_owned(), session: session.to_owned(), peer: peer.clone(), closing: closing.clone() });
        // Closes the connection once anything asks to (failed, channel closed or dropped, not
        // opened in time, replaced), and forgets it.
        let peers = self.peers.clone();
        let watched = peer.clone();
        let watch = closing.clone();
        tokio::spawn(async move {
            watch.notified().await;
            let _ = watched.close().await;
            peers.lock().unwrap_or_else(|p| p.into_inner()).retain(|e| e.id != id);
        });
        match answer(&peer, offer, &gathered, &found).await {
            Ok(sdp) => Ok(Answer { sdp, opening: Opening { opened, closing }, late: Late { found, gathered: late_gathered } }),
            Err(code) => {
                closing.notify_one();
                Err(code)
            }
        }
    }

    /// Adds the device's late candidates to its connection for `session`; ignored when there is
    /// no such connection (it was replaced or closed, or never answered).
    pub async fn add_candidates(&self, key: &str, session: &str, candidates: &[String]) {
        let peer = self.peers().iter().find(|e| e.key == key && e.session == session).map(|e| e.peer.clone());
        let Some(peer) = peer else { return };
        for candidate in candidates.iter().take(MAX_CANDIDATES) {
            let init = RTCIceCandidateInit { candidate: candidate.clone(), sdp_mline_index: Some(0), ..Default::default() };
            let _ = peer.add_ice_candidate(init).await;
        }
    }

    /// Connections open now.
    pub fn count(&self) -> usize {
        self.peers().len()
    }

    /// Closes every connection (Easy Connect turned off).
    pub fn close_all(&self) {
        for entry in self.peers().iter() {
            entry.closing.notify_one();
        }
    }
}

async fn answer(peer: &Peer, offer: RTCSessionDescription, gathered: &Notify, found: &Mutex<Found>) -> Result<String, &'static str> {
    peer.set_remote_description(offer).await.map_err(|_| "OFFER")?;
    let answer = peer.create_answer(None).await.map_err(|_| "OFFER")?;
    peer.set_local_description(answer).await.map_err(|_| "FAILED")?;
    // The local description carries the candidates gathered by then; any found from here on are
    // late (one found in between may be in both, which is harmless).
    let _ = tokio::time::timeout(GATHER_WAIT, gathered.notified()).await;
    found.lock().unwrap_or_else(|p| p.into_inner()).answered = true;
    peer.local_description().await.map(|d| d.sdp).ok_or("FAILED")
}

#[cfg(test)]
mod tests;
