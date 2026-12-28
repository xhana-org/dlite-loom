//! One duplex channel per authenticated runtime connection. Blocking callers never hold session locks.
use super::subscription::{Control, WorkerStatus};
use super::{Change, GroupCommand, Origin, Refusal, lock};
use loom_contract::{ChatCursor, ChatWindow, Link, Membership, RuntimeIdentity};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, sync::{Arc, Mutex, mpsc, atomic::{AtomicBool, AtomicU64, Ordering}}, time::Duration};
use tokio::sync::{Semaphore, mpsc as queue};

const LIMIT: usize = 32;
const HOP: Duration = Duration::from_secs(loom_contract::XHANA_RPC_SECS);

#[derive(Serialize, Deserialize, Clone)]
pub(super) struct Key {
    pub tab: String,
    pub binding: u64,
}

#[derive(Serialize, Deserialize)]
pub(super) struct Grant {
    pub membership: Membership<String>,
    pub brief: String,
    pub versions: super::DocumentVersions,
}

#[derive(Serialize, Deserialize)]
pub(super) enum Request {
    Start { grant: Grant, workspace: String, model: String, branch: Option<String> },
    Resume(Grant),
    Push(String, Origin),
    Read(ChatCursor, Option<ChatWindow>),
    Follow(bool),
    Prepare,
    Restart,
    Peek(usize),
    Control(Control),
    Refresh(Grant),
    Group(GroupCommand),
    Changed(Change, Option<(String, Option<String>)>, Option<WorkerStatus>),
    Stopped(String),
    UserWrote,
    Closed,
}

impl Request {
    fn timeout(&self) -> Result<Duration, Refusal> {
        let wait = match self {
            Self::Group(GroupCommand::Request { wait, .. }) => wait.unwrap_or(0),
            Self::Group(GroupCommand::Respond { .. }) => 0,
            _ => return Ok(HOP),
        };
        loom_contract::xhana_group_timeout_secs(wait).map(Duration::from_secs).ok_or_else(|| "ARGS".into())
    }

    /// What it is when no receipt came. Only a call that the link took can be uncertain, and a missing
    /// receipt says nothing of the link or the other computer: that is for the link ping alone to tell.
    fn lost_reply(&self) -> &'static str {
        match self {
            Self::Start { .. } => "START_UNCONFIRMED",
            Self::Push(..) | Self::Control(_) | Self::Restart |
                Self::Group(GroupCommand::Request { .. } | GroupCommand::Respond { .. }) => "UNCONFIRMED",
            _ => "UNAVAILABLE",
        }
    }
}

#[test]
fn a_group_call_includes_delivery_before_waiting_for_the_answer() {
    let ask = |wait| Request::Group(GroupCommand::Request {
        to: "peer".into(), text: "check".into(), files: vec![], wait,
    });
    assert_eq!(Request::Push(String::new(), Origin::User).timeout(), Ok(HOP));
    assert_eq!(ask(None).timeout(), Ok(HOP * 2));
    assert_eq!(ask(Some(45)).timeout(), Ok(HOP * 2 + Duration::from_secs(45)));
    assert_eq!(ask(Some(u64::MAX)).timeout().unwrap_err().code, "ARGS");
    assert_eq!(ask(None).lost_reply(), "UNCONFIRMED");
    assert_eq!(Request::Group(GroupCommand::Peers).lost_reply(), "UNAVAILABLE");
}

#[derive(Serialize, Deserialize)]
enum Frame<R = Result<Box<serde_json::value::RawValue>, Value>> {
    Call(u64, Key, Request),
    Reply(u64, R),
}

type Outcome = Result<Box<serde_json::value::RawValue>, Refusal>;
pub(super) type Encoded = Result<String, Refusal>;

/// Encode directly into the final wire frame on the worker that produced the result.
#[derive(Clone, Copy)]
pub(super) struct Reply(u64);

impl Reply {
    pub fn ok(self, value: impl Serialize) -> Encoded {
        if self.0 == 0 { return Ok(String::new()); }
        serde_json::to_string(&Frame::Reply(self.0, Ok::<_, ()>(value))).map_err(|_| "UNAVAILABLE".into())
    }
}

enum Outgoing {
    Call(u64, Key, Request),
    Wake(Key, Arc<AtomicBool>),
    Reply(String),
}

impl Outgoing {
    fn text(self) -> serde_json::Result<String> {
        match self {
            Self::Call(id, key, request) => serde_json::to_string(&Frame::<()>::Call(id, key, request)),
            Self::Wake(key, queued) => {
                // A change during the send must be able to queue the next wake.
                queued.store(false, Ordering::Release);
                let wake = Request::Changed(Change::default(), None, None);
                serde_json::to_string(&Frame::<()>::Call(0, key, wake))
            }
            Self::Reply(text) => Ok(text),
        }
    }
}

pub(super) struct Peer {
    pub identity: RuntimeIdentity<String>,
    /// Present on the side that admitted the controlling device.
    pub device: Option<String>,
    /// Every seat that was there has been asked for again since the link came up. Until then a seat without a
    /// [`Destination`] may only be waiting for its turn.
    pub settled: AtomicBool,
    outgoing: queue::Sender<Outgoing>,
    pending: Mutex<HashMap<u64, mpsc::SyncSender<Outcome>>>,
    next: AtomicU64,
    stop: tokio::sync::Notify,
}

fn refusal(error: Value) -> Refusal {
    let code = error["code"].as_str().unwrap_or_default();
    let code = loom_contract::XHANA_ERRORS.iter().map(|e| e.0)
        .chain(["NO_SEAT", "ARGS", "BUSY", "FULL", "DENIED", "ENDED", "FOLDER", "UNAVAILABLE"])
        .find(|c| *c == code).unwrap_or("UNAVAILABLE");
    let field = |k: &str| error[k].as_str().map(str::to_owned);
    Refusal { code, peer: field("peer"), root: field("root"), detail: field("detail") }
}

impl Peer {
    fn new(identity: RuntimeIdentity<String>, device: Option<String>) -> (Arc<Self>, queue::Receiver<Outgoing>) {
        let (outgoing, rx) = queue::channel(LIMIT);
        let peer = Self { identity, device, settled: AtomicBool::new(false), outgoing, pending: Mutex::default(), next: AtomicU64::new(1), stop: Default::default() };
        (Arc::new(peer), rx)
    }

    pub fn stop(&self) { self.stop.notify_one(); }

    /// As when no receipt comes in time.
    #[cfg(test)]
    pub fn lose_receipts(&self) { lock(&self.pending).clear(); }

    fn enqueue(&self, frame: Outgoing) {
        if self.outgoing.try_send(frame).is_err() { self.stop(); }
    }

    pub fn notify(&self, key: Key, request: Request) {
        self.enqueue(Outgoing::Call(0, key, request));
    }

    pub fn wake(&self, queued: &Arc<AtomicBool>, key: impl FnOnce() -> Key) {
        if !queued.swap(true, Ordering::AcqRel) {
            self.enqueue(Outgoing::Wake(key(), queued.clone()));
        }
    }

    fn reply(&self, id: u64, result: Encoded) {
        if id == 0 { return; }
        let text = match result {
            Ok(text) => text,
            Err(error) => match serde_json::to_string(&Frame::Reply(id, Err::<(), _>(error))) {
                Ok(text) => text,
                Err(_) => return self.stop(),
            }
        };
        self.enqueue(Outgoing::Reply(text));
    }

    pub fn call<T: serde::de::DeserializeOwned>(&self, key: Key, request: Request) -> Result<T, Refusal> {
        let lost = request.lost_reply();
        let raw = self.call_raw(key, request)?;
        serde_json::from_str(raw.get()).map_err(|_| lost.into())
    }

    pub fn call_raw(&self, key: Key, request: Request) -> Outcome {
        let timeout = request.timeout()?;
        let lost = request.lost_reply();
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::sync_channel(1);
        {
            let mut pending = lock(&self.pending);
            if pending.len() >= LIMIT { return Err("BUSY".into()); }
            pending.insert(id, tx);
        }
        let code = match self.outgoing.try_send(Outgoing::Call(id, key, request)) {
            Ok(()) => match rx.recv_timeout(timeout) {
                Ok(answer) => return answer,
                // The link ended. What only reads has done nothing there.
                Err(mpsc::RecvTimeoutError::Disconnected) if lost == "UNAVAILABLE" => "NOT_CONNECTED",
                Err(_) => lost,
            },
            Err(queue::error::TrySendError::Closed(_)) => "NOT_CONNECTED",
            Err(_) => "BUSY",
        };
        lock(&self.pending).remove(&id);
        Err(code.into())
    }
}

pub(super) struct Destination {
    pub peer: Arc<Peer>,
    pub binding: u64,
    pub agent: Option<(String, Option<String>)>,
    pub status: Option<WorkerStatus>,
    /// Saves can overlap the initial grant or a slower refresh of the same seat.
    pub document_refresh: u64,
}

pub(super) async fn serve<L: Link<Text=String>>(
    mut link: L, identity: RuntimeIdentity<String>, device: Option<String>,
    until: impl Future<Output = ()>,
    connected: impl FnOnce(Arc<Peer>),
    receive: impl Fn(&Arc<Peer>, Key, Request, Reply) -> Encoded + Send + Sync + 'static,
    disconnected: impl FnOnce(&Arc<Peer>),
) {
    let (peer, mut rx) = Peer::new(identity, device);
    let permits = Arc::new(Semaphore::new(LIMIT));
    let receive = Arc::new(receive);
    connected(peer.clone());
    let pump = async {
        loop {
            tokio::select! {
                _ = peer.stop.notified() => break,
                Some(frame) = rx.recv() => {
                    let Ok(text) = frame.text() else { break };
                    if !matches!(tokio::time::timeout(HOP, link.send(&text)).await, Ok(true)) { break; }
                }
                next = link.recv() => {
                    let Some(text) = next else { break };
                    let Ok(frame) = serde_json::from_str::<Frame>(&text) else { break };
                    match frame {
                        Frame::Reply(id, result) => {
                            if let Some(tx) = lock(&peer.pending).remove(&id) { let _ = tx.try_send(result.map_err(refusal)); }
                        }
                        Frame::Call(id, key, request) => {
                            // Only group calls run concurrently. A full group must not block
                            // ordered delivery, follow/release or replies on the same link.
                            let concurrent = matches!(request, Request::Group(_));
                            let permit = if concurrent {
                                let Ok(permit) = permits.clone().try_acquire_owned() else {
                                    peer.reply(id, Err("BUSY".into()));
                                    continue;
                                };
                                Some(permit)
                            } else { None };
                            let (peer, receive) = (peer.clone(), receive.clone());
                            let handle = move || {
                                let _permit = permit;
                                let result = receive(&peer, key, request, Reply(id));
                                peer.reply(id, result);
                            };
                            let job = tokio::task::spawn_blocking(handle);
                            if !concurrent && job.await.is_err() { break; }
                        }
                    }
                }
            }
        }
    };
    tokio::select! {
        biased;
        _ = until => (),
        _ = pump => (),
    }
    rx.close();
    lock(&peer.pending).clear();
    disconnected(&peer);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn channel() -> (Arc<Peer>, queue::Receiver<Outgoing>) {
        Peer::new(RuntimeIdentity { id: "remote".into(), platform: "macos".into() }, None)
    }

    #[test]
    fn queued_wakes_are_per_binding_and_rearm_before_send() {
        let (peer, mut rx) = channel();
        let first = Arc::default();
        let second = Arc::default();
        let key = |binding| Key { tab: "seat".into(), binding };
        for _ in 0..LIMIT * 4 {
            peer.wake(&first, || key(1));
        }
        peer.notify(key(1), Request::Changed(Change::default(), Some(("agent".into(), None)), None));
        peer.wake(&second, || key(2));
        assert_eq!(rx.len(), 3);
        let mut next = || serde_json::from_str::<Frame>(&rx.try_recv().unwrap().text().unwrap()).unwrap();
        assert!(matches!(next(), Frame::Call(0, Key { binding: 1, .. }, Request::Changed(_, None, None))));
        peer.wake(&first, || key(1));
        peer.wake(&second, || key(2));
        assert!(matches!(next(), Frame::Call(0, _, Request::Changed(_, Some(_), None))));
        assert!(matches!(next(), Frame::Call(0, Key { binding: 2, .. }, _)));
        assert!(matches!(next(), Frame::Call(0, Key { binding: 1, .. }, _)));
        assert!(rx.is_empty());
    }

    #[test]
    fn replies_move_the_encoded_frame_and_preserve_the_wire_format() {
        let (peer, mut rx) = channel();
        let body = vec!["가\n\"".repeat(8192)];
        let text = Reply(1).ok(&body).unwrap();
        let buffer = text.as_ptr();
        peer.reply(1, Ok(text));
        let sent = rx.try_recv().unwrap().text().unwrap();
        assert_eq!(sent.as_ptr(), buffer);
        let Frame::Reply(1, Ok(raw)) = serde_json::from_str::<Frame>(&sent).unwrap() else { panic!() };
        assert_eq!(raw.get(), serde_json::to_string(&body).unwrap());
        peer.reply(2, Err("BUSY".into()));
        let sent = rx.try_recv().unwrap().text().unwrap();
        let Frame::Reply(2, Err(error)) = serde_json::from_str::<Frame>(&sent).unwrap() else { panic!() };
        assert_eq!(refusal(error).code, "BUSY");
        peer.reply(0, Reply(0).ok(body));
        assert!(rx.is_empty());
    }

    #[tokio::test]
    async fn saturated_group_calls_leave_ordered_requests_live() {
        let (incoming, input) = queue::channel(LIMIT);
        let (output, mut outgoing) = queue::channel(LIMIT);
        let link = crate::tests::TestLink(output, input, None);
        let identity = RuntimeIdentity { id: "remote".into(), platform: "macos".into() };
        let (release, wait) = mpsc::sync_channel::<()>(0);
        let wait = Mutex::new(wait);
        let server = tokio::spawn(serve(link, identity, None, std::future::pending(), |_| {},
            move |_, _, request, reply| {
                if matches!(request, Request::Group(_)) {
                    let _ = lock(&wait).recv();
                }
                reply.ok(true)
            }, |_| {}));
        let call = |id, request| {
            let key = Key { tab: "seat".into(), binding: 1 };
            serde_json::to_string(&Frame::<()>::Call(id, key, request)).unwrap()
        };
        let busy = LIMIT as u64 + 1;
        for id in 1..=busy {
            incoming.send(call(id, Request::Group(GroupCommand::Peers))).await.unwrap();
        }
        incoming.send(call(busy + 1, Request::Follow(false))).await.unwrap();
        for id in [busy, busy + 1] {
            let text = tokio::time::timeout(Duration::from_secs(5), outgoing.recv()).await.unwrap().unwrap();
            let Frame::Reply(actual, result) = serde_json::from_str::<Frame>(&text).unwrap() else { panic!() };
            assert_eq!(actual, id);
            if id == busy { assert_eq!(refusal(result.unwrap_err()).code, "BUSY"); }
            else { assert_eq!(result.unwrap().get(), "true"); }
        }
        drop(incoming);
        server.await.unwrap();
        drop(release);
    }
}
