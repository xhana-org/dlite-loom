//! WebRTC peer links (Easy Connect, and between runtimes), each an ordered [`Link`].
//!
//! - No TURN. An answer goes out at once and its candidates follow as they are found ([`Found`]);
//!   between runtimes, which exchange one message each, the SDP waits for them.
//! - One connection per key: a new one ends the old with [`CLOSE_ELSEWHERE`] once its channel opens.
//! - A text message goes in binary pieces: first byte 1 = more follows, 0 = last. The last message
//!   before a close is `{"t":"closed","code":N}`.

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
/// The same device connected anew, maybe from another window.
pub const CLOSE_ELSEWHERE: u16 = 4010;
/// A STUN server out of reach would hold gathering up for longer.
const GATHER_WAIT: Duration = Duration::from_secs(5);
/// Candidates found this close together go out as one message.
const BATCH: Duration = Duration::from_millis(100);
/// Per device message.
pub const MAX_CANDIDATES: usize = 32;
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
    /// Set once the channel opened.
    out: Option<Arc<Out>>,
}

/// Tracks inbound and outbound connections.
pub struct Rtc {
    stun: Vec<String>,
    peers: Arc<Mutex<Vec<Entry>>>,
    next: AtomicU64,
}

/// The answer to an offer: its SDP, the channel to come, and the candidates the SDP is without.
pub struct Answer {
    pub sdp: String,
    pub opening: Opening,
    pub found: Found,
}

/// Candidates this side finds after its description was made.
pub struct Found {
    peer: Peer,
    candidates: mpsc::UnboundedReceiver<String>,
}

impl Found {
    /// The next ones (`candidate:…` lines); `None` once there are no more to come.
    pub async fn next(&mut self) -> Option<Vec<String>> {
        let mut found = vec![self.candidates.recv().await?];
        tokio::time::sleep(BATCH).await;
        while found.len() < MAX_CANDIDATES && let Ok(more) = self.candidates.try_recv() {
            found.push(more);
        }
        Some(found)
    }

    /// The description with all of them in it.
    async fn whole(mut self) -> Result<String, &'static str> {
        let _ = tokio::time::timeout(GATHER_WAIT, async { while self.candidates.recv().await.is_some() {} }).await;
        self.peer.local_description().await.map(|d| d.sdp).ok_or("FAILED")
    }
}

/// A channel on its way to opening.
pub struct Opening {
    opened: Option<oneshot::Receiver<Channel>>,
    closing: Arc<Notify>,
}

impl Drop for Opening {
    fn drop(&mut self) {
        if self.opened.is_some() { self.closing.notify_one(); }
    }
}

struct Pending {
    peer: Peer,
    opening: Opening,
}

/// Runtime-owned peer connections. Signaling pages only carry the offer and answer.
pub struct Negotiations {
    rtc: Rtc,
    pending: Arc<Mutex<std::collections::HashMap<String, (String, Pending)>>>,
}

impl Negotiations {
    pub fn new(stun: Vec<String>) -> Self {
        Self { rtc: Rtc::new(stun), pending: Arc::default() }
    }

    pub async fn offer(&self, key: &str, nonce: &str) -> Result<String, &'static str> {
        let (sdp, offered) = self.rtc.offer(&format!("out:{key}"), nonce).await?;
        {
            let mut pending = self.pending.lock().unwrap();
            pending.retain(|_, (id, _)| id != key);
            if pending.len() >= MAX_PEERS { return Err("BUSY"); }
            pending.insert(nonce.into(), (key.into(), offered));
        }
        let (pending, nonce) = (Arc::downgrade(&self.pending), nonce.to_owned());
        tokio::spawn(async move {
            tokio::time::sleep(OPEN_WAIT).await;
            if let Some(pending) = pending.upgrade() { pending.lock().unwrap().remove(&nonce); }
        });
        Ok(sdp)
    }

    pub async fn finish(&self, key: &str, nonce: &str, sdp: String) -> Result<Opening, &'static str> {
        let (expected, pending) = self.pending.lock().unwrap().remove(nonce).ok_or("EXPIRED")?;
        if expected != key { return Err("DENIED"); }
        pending.accept(sdp).await
    }

    pub async fn answer(&self, key: &str, nonce: &str, sdp: &str) -> Result<(String, Opening), &'static str> {
        let answer = self.rtc.answer(&format!("in:{key}"), nonce, sdp).await?;
        Ok((answer.found.whole().await?, answer.opening))
    }

    pub fn shutdown(&self) {
        self.pending.lock().unwrap().clear();
        self.rtc.close_all();
    }
}

impl Drop for Negotiations {
    fn drop(&mut self) { self.shutdown(); }
}

impl Pending {
    async fn accept(self, sdp: String) -> Result<Opening, &'static str> {
        let answer = RTCSessionDescription::answer(sdp).map_err(|_| "ANSWER")?;
        self.peer.set_remote_description(answer).await.map_err(|_| "ANSWER")?;
        Ok(self.opening)
    }
}

impl Opening {
    /// The device's channel once open; `None` if it did not open in time (the connection is
    /// then closed).
    pub async fn opened(mut self) -> Option<Channel> {
        let channel = tokio::time::timeout(OPEN_WAIT, self.opened.as_mut()?).await.ok()?.ok()?;
        self.opened.take();
        Some(channel)
    }
}

/// The device's data channel as a [`Link`]. Dropping it closes the connection.
pub struct Channel {
    out: Arc<Out>,
    inbox: mpsc::Receiver<String>,
    closing: Arc<Notify>,
}

impl Drop for Channel {
    fn drop(&mut self) {
        self.closing.notify_one();
    }
}

/// The sending side of a channel. One message's pieces go out together, whoever sends.
struct Out {
    channel: Arc<dyn DataChannel>,
    turn: tokio::sync::Mutex<()>,
}

impl Out {
    async fn send(&self, text: &str) -> bool {
        let _turn = self.turn.lock().await;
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
    async fn close(&self, code: u16) {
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

impl Link for Channel {
    type Text = String;
    async fn recv(&mut self) -> Option<String> {
        self.inbox.recv().await
    }
    async fn send(&mut self, text: &str) -> bool {
        self.out.send(text).await
    }
    async fn close(&mut self, code: u16, _reason: &'static str) {
        self.out.close(code).await;
    }
}

struct Handler {
    id: u64,
    key: String,
    peers: Arc<Mutex<Vec<Entry>>>,
    opened: Mutex<Option<oneshot::Sender<Channel>>>,
    closing: Arc<Notify>,
    /// Where found candidates go; gone once there are no more to come.
    candidates: Mutex<Option<mpsc::UnboundedSender<String>>>,
}

impl Handler {
    fn candidates(&self) -> std::sync::MutexGuard<'_, Option<mpsc::UnboundedSender<String>>> {
        self.candidates.lock().unwrap_or_else(|p| p.into_inner())
    }
}

#[async_trait::async_trait]
impl PeerConnectionEventHandler for Handler {
    async fn on_ice_gathering_state_change(&self, state: RTCIceGatheringState) {
        if state == RTCIceGatheringState::Complete {
            self.candidates().take();
        }
    }

    async fn on_ice_candidate(&self, event: RTCPeerConnectionIceEvent) {
        if let Some(found) = &*self.candidates() && let Ok(init) = event.candidate.to_json() {
            let _ = found.send(init.candidate);
        }
    }

    /// The link ping, WebRTC's own (every 2 s, over the link itself), went unanswered for 30 s, or the link
    /// was closed. It says that the two are no longer connected, not that the other computer is off.
    async fn on_connection_state_change(&self, state: RTCPeerConnectionState) {
        if matches!(state, RTCPeerConnectionState::Failed | RTCPeerConnectionState::Closed) {
            self.candidates().take();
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
        let out = Arc::new(Out { channel, turn: Default::default() });
        let (id, key, peers) = (self.id, self.key.clone(), self.peers.clone());
        let take_over = { let out = out.clone(); move || take_over(&peers, id, &key, &out) };
        tokio::spawn(read(out, opened, self.closing.clone(), take_over));
    }
}

/// The connection `id` opened: the device's others are told so and close.
fn take_over(peers: &Mutex<Vec<Entry>>, id: u64, key: &str, out: &Arc<Out>) {
    for entry in peers.lock().unwrap_or_else(|p| p.into_inner()).iter_mut().filter(|e| e.key == key) {
        if entry.id == id {
            entry.out = Some(out.clone());
            continue;
        }
        let (out, closing) = (entry.out.clone(), entry.closing.clone());
        tokio::spawn(async move {
            if let Some(out) = out {
                out.close(CLOSE_ELSEWHERE).await;
            }
            closing.notify_one();
        });
    }
}

/// Reads the channel: hands it over when it opens, then puts its messages back together.
async fn read(out: Arc<Out>, opened: oneshot::Sender<Channel>, closing: Arc<Notify>, take_over: impl Fn()) {
    let (tx, inbox) = mpsc::channel(INBOX);
    let mut opened = Some((opened, inbox));
    let mut message: Vec<u8> = Vec::new();
    while let Some(event) = out.channel.poll().await {
        match event {
            DataChannelEvent::OnOpen => {
                if let Some((opened, inbox)) = opened.take() {
                    take_over();
                    let link = Channel { out: out.clone(), inbox, closing: closing.clone() };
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
        let offer = RTCSessionDescription::offer(sdp.to_owned()).map_err(|_| "OFFER")?;
        let (peer, _, opening, candidates) = self.prepare(key, session).await?;
        peer.set_remote_description(offer).await.map_err(|_| "OFFER")?;
        let answer = peer.create_answer(None).await.map_err(|_| "OFFER")?;
        peer.set_local_description(answer).await.map_err(|_| "FAILED")?;
        let mut found = Found { peer, candidates };
        // Those heard of by now are in the description.
        while found.candidates.try_recv().is_ok() {}
        let sdp = found.peer.local_description().await.ok_or("FAILED")?.sdp;
        Ok(Answer { sdp, opening, found })
    }

    async fn offer(&self, key: &str, session: &str) -> Result<(String, Pending), &'static str> {
        let (peer, handler, opening, candidates) = self.prepare(key, session).await?;
        let channel = peer.create_data_channel(CHANNEL, None).await.map_err(|_| "FAILED")?;
        handler.on_data_channel(channel).await;
        let offer = peer.create_offer(None).await.map_err(|_| "FAILED")?;
        peer.set_local_description(offer).await.map_err(|_| "FAILED")?;
        let sdp = Found { peer: peer.clone(), candidates }.whole().await?;
        Ok((sdp, Pending { peer, opening }))
    }

    async fn prepare(&self, key: &str, session: &str) -> Result<(Peer, Arc<Handler>, Opening, mpsc::UnboundedReceiver<String>), &'static str> {
        {
            let peers = self.peers();
            if peers.iter().filter(|e| e.key != key).count() >= MAX_PEERS {
                return Err("BUSY");
            }
        }
        let closing = Arc::new(Notify::new());
        let (opened_tx, opened) = oneshot::channel();
        let (found, candidates) = mpsc::unbounded_channel();
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let handler = Arc::new(Handler {
            id,
            key: key.into(),
            peers: self.peers.clone(),
            opened: Mutex::new(Some(opened_tx)),
            closing: closing.clone(),
            candidates: Mutex::new(Some(found)),
        });
        let servers = if self.stun.is_empty() { vec![] } else { vec![RTCIceServer { urls: self.stun.clone(), ..Default::default() }] };
        let peer: Peer = Arc::new(
            PeerConnectionBuilder::new()
                .with_configuration(RTCConfigurationBuilder::new().with_ice_servers(servers).build())
                .with_handler(handler.clone())
                .with_udp_addrs(vec!["0.0.0.0:0", "[::]:0"])
                .build()
                .await
                .map_err(|_| "FAILED")?,
        );
        let admitted = {
            let mut peers = self.peers();
            if peers.iter().filter(|e| e.key != key).count() >= MAX_PEERS {
                false
            } else {
                // An earlier try still on its way gives up now; an open one stays until this one opens.
                for entry in peers.iter().filter(|e| e.key == key && e.out.is_none()) { entry.closing.notify_one(); }
                peers.push(Entry { id, key: key.into(), session: session.into(), peer: peer.clone(), closing: closing.clone(), out: None });
                true
            }
        };
        if !admitted {
            let _ = peer.close().await;
            return Err("BUSY");
        }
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
        Ok((peer, handler, Opening { opened: Some(opened), closing }, candidates))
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

#[cfg(test)]
mod tests;
