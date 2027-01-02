//! Remote access: whether this computer is reachable from the user's own devices, which
//! devices are paired with what scope, and the one-time codes that pair them.
//!
//! Pairing: the desktop shows a six-digit code ([`Remote::new_code`]); the phone, from the
//! installed web app, claims it with a device name and its public key ([`Remote::claim`]) and
//! waits with the request id it got ([`Remote::collect`]); the desktop approves with a scope
//! ([`Remote::approve`]) and the phone collects its device id. The private key never leaves the
//! phone: it signs in by signing the challenge of each connection ([`Remote::authenticate`]).
//!
//! Two ways in share the devices and pairing: Private Connect (the private network's HTTPS
//! address, [`Remote::enable`]) and Easy Connect (a direct WebRTC link negotiated over public
//! Nostr relays, [`Remote::easy_enable`]). Easy Connect's QR link carries a one-time ticket
//! ([`Remote::ticket`]) that lets a new device in and stands in for the code; a paired device
//! is let in by the key that signs its offers ([`Remote::admit`]), and it signs in over a peer
//! link only with that key.
//!
//! Every change that is saved is written first and takes effect only once the write succeeds.
//! Times are Unix milliseconds passed in by the caller.

use loom_contract::{ExposeError, KeyStore, Reach, RemoteExposure, Scope};
use ring::signature::{self, UnparsedPublicKey, VerificationAlgorithm};
use serde::{Deserialize, Serialize};
use std::{sync::{Arc, Mutex}, time::Duration};

/// A code lives this long and allows this many wrong tries before it is burned.
pub const CODE_TTL_MS: u64 = 5 * 60 * 1000;
pub const CODE_TRIES: u8 = 5;
/// Claims of any code, right or wrong, allowed per minute.
pub const CLAIMS_PER_MINUTE: usize = 10;
/// A claimed request waits this long for the desktop to answer.
pub const REQUEST_TTL_MS: u64 = 5 * 60 * 1000;
pub const MAX_REQUESTS: usize = 4;
/// A device not seen for this long is dropped and has to pair again.
pub const IDLE_EXPIRY_MS: u64 = 30 * 24 * 60 * 60 * 1000;
pub const MAX_DEVICES: usize = 32;
/// An Easy Connect ticket lets devices in for this long, and pairs one of them.
pub const TICKET_TTL_MS: u64 = 5 * 60 * 1000;
/// Easy Connect offers answered per minute (from paired keys and ticket holders together).
pub const OFFERS_PER_MINUTE: usize = 30;
/// Refusals sent back per minute: anyone can sign an offer, and each refusal is a message this
/// computer publishes to the relays.
pub const REFUSALS_PER_MINUTE: usize = 10;
/// The Easy Connect envelope version both sides speak.
pub const EASY_VERSION: u64 = 1;
/// Relays used when `remote.json` names none.
pub const DEFAULT_RELAYS: [&str; 3] = ["wss://relay.damus.io", "wss://nos.lol", "wss://relay.primal.net"];
/// The waits between tries to get the address back: the first, and the longest.
const RESTORE_FIRST: Duration = Duration::from_secs(2);
const RESTORE_MOST: Duration = Duration::from_secs(60);
const SDP_BYTES: usize = 64 * 1024;

/// `last_seen` is saved at most this often; it only has to be good enough for the expiry.
const SEEN_SAVE_MS: u64 = 60 * 60 * 1000;
const NAME_CHARS: usize = 40;

pub type Result<T> = std::result::Result<T, &'static str>;

/// The [`KeyStore`] name of this computer's Easy Connect signing key.
pub const EASY_KEY: &str = "easy-key";

/// `remote.json`.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    /// Private Connect is on.
    pub enabled: bool,
    /// Easy Connect is on.
    pub easy: bool,
    /// Relays Easy Connect negotiates over; empty means [`DEFAULT_RELAYS`].
    pub relays: Vec<String>,
    /// Paired devices, each with the public key it signs in with.
    pub paired: Vec<Device>,
}

impl Default for Saved {
    fn default() -> Self {
        Self { enabled: false, easy: true, relays: Vec::new(), paired: Vec::new() }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub scope: Scope,
    /// What the device signs in with.
    pub key: DeviceKey,
    pub created_ms: u64,
    pub last_seen_ms: u64,
    /// The key the device signs Easy Connect offers with, bound when it first signs in over a
    /// peer link.
    #[serde(default)]
    pub peer: Option<String>,
    /// The way in it last signed in by.
    #[serde(default)]
    pub way: Option<Way>,
}

/// A way in: Private Connect (the private network's HTTPS address) or Easy Connect (a peer link).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Way {
    Private,
    Easy,
}

/// A device's public key. The private key stays in the device's own store, which can only sign
/// with it. A device on a kind this computer no longer knows pairs again.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeviceKey {
    pub kind: KeyKind,
    /// Hex.
    pub public: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KeyKind {
    /// ECDSA P-256 with SHA-256: an uncompressed public point, signatures as `r ‖ s` (WebCrypto).
    P256,
}

impl KeyKind {
    /// How each kind verifies, and the length of its public key.
    fn spec(self) -> (&'static dyn VerificationAlgorithm, usize) {
        match self {
            KeyKind::P256 => (&signature::ECDSA_P256_SHA256_FIXED, 65),
        }
    }
}

impl DeviceKey {
    fn public_bytes(&self) -> Option<Vec<u8>> {
        unhex(&self.public).filter(|bytes| bytes.len() == self.kind.spec().1)
    }

    /// Whether `signature` (hex) signs `message` with this key.
    pub fn verifies(&self, message: &[u8], signature: &str) -> bool {
        let (Some(public), Some(signature)) = (self.public_bytes(), unhex(signature)) else { return false };
        UnparsedPublicKey::new(self.kind.spec().0, public).verify(message, &signature).is_ok()
    }
}

/// A device as the desktop lists it (no key).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct DeviceView {
    pub id: String,
    pub name: String,
    pub scope: Scope,
    pub created_ms: u64,
    pub last_seen_ms: u64,
    pub way: Option<Way>,
}

/// The code the desktop shows.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Code {
    pub code: String,
    pub expires_ms: u64,
}

/// A device that claimed the code and waits for the desktop.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Request {
    pub id: String,
    pub name: String,
    pub created_ms: u64,
}

/// What a waiting device gets back.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Collected {
    Waiting,
    /// Given once; the request is gone after this.
    Approved { device: String, scope: Scope },
    Denied,
    /// Unknown, expired or already collected.
    Gone,
}

/// Whether the computer is reachable and where.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Status {
    pub enabled: bool,
    /// Host name devices reach it at, once exposed.
    pub host: Option<String>,
    /// Why exposing failed (stable code; `detail` carries the tool's own words for `FAILED`), or
    /// `WITHDRAW` when turning off could not take the exposure back.
    pub problem: Option<&'static str>,
    pub detail: Option<String>,
}

struct Pending {
    request: Request,
    key: DeviceKey,
    answer: Option<std::result::Result<(String, Scope), ()>>,
}

/// Easy Connect as the desktop shows it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct EasyStatus {
    pub enabled: bool,
}

/// What the app needs to run Easy Connect's signaling.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EasySetup {
    pub key: String,
    pub relays: Vec<String>,
}

/// The ticket the QR link carries.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Ticket {
    pub ticket: String,
    pub expires_ms: u64,
}

struct LiveTicket {
    value: String,
    expires_ms: u64,
    claimed: bool,
}

/// An Easy Connect offer, as the device sends it (decrypted).
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct Offer {
    pub session: String,
    pub sdp: String,
    pub ticket: Option<String>,
}

#[derive(Deserialize)]
struct Envelope {
    v: u64,
    #[serde(rename = "type")]
    kind: String,
}

impl Offer {
    /// Reads an offer. `OUTDATED` for another envelope version;
    /// `BAD` for anything else that is not a usable offer, including an SDP with no DTLS
    /// fingerprint, which the signed envelope is there to vouch for.
    pub fn parse(text: &str) -> Result<Offer> {
        let envelope: Envelope = serde_json::from_str(text).map_err(|_| "BAD")?;
        if envelope.v != EASY_VERSION {
            return Err("OUTDATED");
        }
        let offer: Offer = serde_json::from_str(text).map_err(|_| "BAD")?;
        let fingerprint = offer.sdp.lines().any(|line| line.starts_with("a=fingerprint:sha-256 "));
        let session_ok = !offer.session.is_empty() && offer.session.len() <= 64;
        if envelope.kind != "offer" || !session_ok || offer.sdp.len() > SDP_BYTES || !fingerprint {
            return Err("BAD");
        }
        Ok(offer)
    }

    pub fn answer(&self, sdp: &str) -> String {
        serde_json::json!({"v":EASY_VERSION,"type":"answer","session":self.session,"sdp":sdp}).to_string()
    }
}

/// Candidates one side found after its offer or answer went out, a few together:
/// `{v, type:"candidates", session, candidates:["candidate:…", …]}`.
#[derive(Debug, PartialEq, Eq, Deserialize)]
pub struct Candidates {
    pub session: String,
    pub candidates: Vec<String>,
}

impl Candidates {
    /// Reads a candidates message; `None` for anything else (an offer, or not usable).
    pub fn parse(text: &str) -> Option<Candidates> {
        let envelope: Envelope = serde_json::from_str(text).ok()?;
        if envelope.v != EASY_VERSION || envelope.kind != "candidates" {
            return None;
        }
        let found: Candidates = serde_json::from_str(text).ok()?;
        let usable = !found.session.is_empty() && found.session.len() <= 64 && found.candidates.len() <= 32
            && found.candidates.iter().all(|c| c.starts_with("candidate:") && c.len() <= 512);
        usable.then_some(found)
    }

    pub fn text(session: &str, candidates: &[String]) -> String {
        serde_json::json!({"v":EASY_VERSION,"type":"candidates","session":session,"candidates":candidates}).to_string()
    }
}

/// `{v, type:"ask", session}`: a device asks whether this computer is there. The answer is
/// `{v, type:"here", session, version}`, and says nothing else. Neither ever changes: devices and
/// computers of any version ask each other. It is for a list of computers on a screen: no command goes by it.
#[derive(Debug, PartialEq, Eq, Deserialize)]
pub struct Ask {
    pub session: String,
}

impl Ask {
    /// Reads a question; `None` for anything else.
    pub fn parse(text: &str) -> Option<Ask> {
        let envelope: Envelope = serde_json::from_str(text).ok()?;
        if envelope.v != EASY_VERSION || envelope.kind != "ask" {
            return None;
        }
        serde_json::from_str(text).ok().filter(|ask: &Ask| !ask.session.is_empty() && ask.session.len() <= 64)
    }

    pub fn here(&self, version: Option<&str>) -> String {
        serde_json::json!({"v":EASY_VERSION,"type":"here","session":self.session,"version":version}).to_string()
    }
}

/// Tells a paired device that this computer can be reached (again), so that one waiting for it connects now.
pub fn up() -> String {
    serde_json::json!({"v":EASY_VERSION,"type":"up"}).to_string()
}

/// Tells a device why it was not let in (`session` may be unknown when the offer did not parse).
pub fn refusal(session: Option<&str>, code: &str) -> String {
    serde_json::json!({"v":EASY_VERSION,"type":"error","session":session,"code":code}).to_string()
}

/// The link the QR code carries: the web app at `site`, with this computer's public key, the
/// relays, the ticket and its name after `#`, so they never reach the site's server.
pub fn easy_link(site: &str, host_key: &str, ticket: &str, relays: &[String], name: Option<&str>) -> String {
    let relays: Vec<String> = relays.iter().map(|r| percent(r)).collect();
    let name = name.map(|n| format!("&n={}", percent(&clean_name(n)))).unwrap_or_default();
    format!("{}#h={host_key}&t={ticket}&r={}{name}", site.split('#').next().unwrap_or(site), relays.join(","))
}

fn percent(text: &str) -> String {
    text.bytes().map(|b| match b {
        b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => (b as char).to_string(),
        _ => format!("%{b:02X}"),
    }).collect()
}

struct LiveCode {
    digits: String,
    expires_ms: u64,
    tries: u8,
}

#[derive(Default)]
struct State {
    saved: Saved,
    /// One current expiry per paired device with active execution links, bounded by MAX_DEVICES.
    execution: std::collections::HashMap<String, tokio::sync::watch::Sender<u64>>,
    code: Option<LiveCode>,
    claims: Vec<u64>,
    requests: Vec<Pending>,
    ticket: Option<LiveTicket>,
    offers: Vec<u64>,
    refusals: Vec<u64>,
    host: Option<String>,
    problem: Option<(&'static str, Option<String>)>,
}

/// A device's existing Easy Connect approval. No secret or new credential is issued.
pub struct RuntimeAccess(tokio::sync::watch::Receiver<u64>);

impl RuntimeAccess {
    pub async fn ended(mut self, now: impl Fn() -> u64) {
        loop {
            let remaining = (*self.0.borrow_and_update()).saturating_sub(now());
            if remaining == 0 { return; }
            let delay = std::time::Duration::from_millis(remaining);
            if !matches!(tokio::time::timeout(delay, self.0.changed()).await, Ok(Ok(()))) { return; }
        }
    }
}

impl Device {
    fn runtime_expiry(&self) -> Option<u64> {
        (self.scope == Scope::Manage && self.peer.is_some()).then(|| self.last_seen_ms.saturating_add(IDLE_EXPIRY_MS))
    }
}

pub struct Remote<E> {
    exposure: E,
    /// Keeps the Easy Connect key ([`EASY_KEY`]); asked on every use, never while `state` is held,
    /// since a system store can wait on the user.
    keys: Arc<dyn KeyStore + Send + Sync>,
    state: Mutex<State>,
    /// Turning on, off and restoring run one at a time. The exposure tool can take seconds, so
    /// `state` is never held across it: status, pairing and sign-in keep answering meanwhile.
    changing: Mutex<()>,
}

fn random_bytes<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| "RANDOM")?;
    Ok(bytes)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// A random, URL-safe secret of `N` bytes.
pub fn secret<const N: usize>() -> Result<String> {
    Ok(hex(&random_bytes::<N>()?))
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) {
        return None;
    }
    (0..text.len()).step_by(2).map(|at| u8::from_str_radix(text.get(at..at + 2)?, 16).ok()).collect()
}

/// Compares without stopping at the first difference.
pub fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn six_digits() -> Result<String> {
    loop {
        let n = u32::from_le_bytes(random_bytes::<4>()?);
        // Drop the top of the range so every code is equally likely.
        if n < 4_000_000_000 {
            return Ok(format!("{:06}", n % 1_000_000));
        }
    }
}

/// Device names are shown on the desktop: one line, at most 40 characters.
fn clean_name(name: &str) -> String {
    name.chars().filter(|c| !c.is_control()).take(NAME_CHARS).collect::<String>().trim().to_owned()
}

fn expose_code<S: AsRef<str>>(error: &ExposeError<S>) -> (&'static str, Option<String>) {
    match error {
        ExposeError::Missing => ("MISSING", None),
        ExposeError::Stopped => ("STOPPED", None),
        ExposeError::NoHttps => ("NO_HTTPS", None),
        ExposeError::Taken => ("TAKEN", None),
        ExposeError::Public => ("PUBLIC", None),
        ExposeError::Gone => ("GONE", None),
        ExposeError::Consent(link) => ("CONSENT", Some(link.as_ref().to_owned())),
        ExposeError::Failed(detail) => ("FAILED", Some(detail.as_ref().to_owned())),
    }
}

impl<E: RemoteExposure> Remote<E> {
    pub fn new(exposure: E, saved: Saved, keys: Arc<dyn KeyStore + Send + Sync>) -> Self {
        Remote { exposure, keys, state: Mutex::new(State { saved, ..State::default() }), changing: Mutex::new(()) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn commit(state: &mut State, next: Saved, save: impl FnOnce(&Saved) -> Result<()>) -> Result<()> {
        save(&next)?;
        state.execution.retain(|id, expiry| {
            if !next.easy || expiry.receiver_count() == 0 { return false; }
            let Some(until) = next.paired.iter().find(|d| d.id == *id).and_then(Device::runtime_expiry) else { return false };
            if *expiry.borrow() != until { expiry.send_replace(until); }
            true
        });
        state.saved = next;
        Ok(())
    }

    pub fn status(&self) -> Status {
        let state = self.lock();
        Status {
            enabled: state.saved.enabled,
            host: state.host.clone(),
            problem: state.problem.as_ref().map(|p| p.0),
            detail: state.problem.as_ref().and_then(|p| p.1.clone()),
        }
    }

    /// The host name devices reach this computer at, while remote access is on and exposed.
    pub fn host(&self) -> Option<String> {
        self.lock().host.clone()
    }

    /// The tool that exposes, as the user runs it by hand.
    pub fn tool(&self) -> E::Text {
        self.exposure.tool()
    }

    fn changing(&self) -> std::sync::MutexGuard<'_, ()> {
        self.changing.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Records what exposing gave: the host, or why there is none.
    fn exposed(state: &mut State, result: std::result::Result<E::Text, ExposeError<E::Text>>) -> bool {
        match result {
            Ok(host) => {
                state.host = Some(host.as_ref().to_owned());
                state.problem = None;
                true
            }
            Err(error) => {
                state.host = None;
                state.problem = Some(expose_code(&error));
                false
            }
        }
    }

    /// Turns remote access on: exposes `port`, then saves. Nothing is saved when exposing fails,
    /// and the status tells why. A write that fails takes the exposure back: a host is kept only
    /// while remote access is on.
    pub fn enable(&self, port: u16, save: impl FnOnce(&Saved) -> Result<()>) -> Status {
        let _one = self.changing();
        let result = self.exposure.expose(port);
        let unsaved = {
            let mut state = self.lock();
            let turning_on = Self::exposed(&mut state, result) && !state.saved.enabled;
            let next = Saved { enabled: true, ..state.saved.clone() };
            match turning_on.then(|| Self::commit(&mut state, next, save)) {
                Some(Err(code)) => {
                    state.host = None;
                    state.problem = Some((code, None));
                    true
                }
                _ => false,
            }
        };
        if unsaved {
            // The write is the problem shown; withdrawing only tidies, and is retried by any later toggle.
            let _ = self.exposure.withdraw(port);
        }
        self.status()
    }

    /// Turns remote access off. Devices lose access at once, before the exposure is withdrawn;
    /// it is off for this run even if withdrawing fails (the server then refuses the remote host
    /// anyway), and the status tells why it could not be withdrawn.
    pub fn disable(&self, port: u16, save: impl FnOnce(&Saved) -> Result<()>) -> Status {
        let _one = self.changing();
        let saved = {
            let mut state = self.lock();
            let next = Saved { enabled: false, ..state.saved.clone() };
            let saved = Self::commit(&mut state, next, save);
            state.saved.enabled = false;
            state.host = None;
            if !Self::on(&state) {
                state.code = None;
                state.requests.clear();
            }
            saved
        };
        let withdrawn = self.exposure.withdraw(port);
        {
            let mut state = self.lock();
            state.problem = match (withdrawn, saved) {
                // Its own code: what is left is to take the exposure off, not to set it up.
                (Err(error), _) => Some(("WITHDRAW", expose_code(&error).1)),
                (Ok(()), Err(code)) => Some((code, None)),
                (Ok(()), Ok(())) => None,
            };
        }
        self.status()
    }

    /// At start, and after an address was lost: exposes while remote access is on and there is no
    /// address. Answers how long to wait before asking again, longer after each of `tries`, when the
    /// tool is not up yet (a computer that just started, say); `None` when there is nothing to wait
    /// for: there is an address, or only the user can do something about it.
    pub fn restore(&self, port: u16, tries: u32) -> Option<Duration> {
        let waits = |state: &State| state.saved.enabled && state.host.is_none() && matches!(state.problem, None | Some(("STOPPED" | "FAILED", _)));
        let _one = self.changing();
        if !waits(&self.lock()) {
            return None;
        }
        let result = self.exposure.expose(port);
        let mut state = self.lock();
        Self::exposed(&mut state, result);
        waits(&state).then(|| RESTORE_FIRST.saturating_mul(1 << tries.min(16)).min(RESTORE_MOST))
    }

    /// When the desktop looks: while remote access is on, reads what is served now and changes
    /// nothing there, so the status never shows an address that stopped working and nothing the
    /// user turned off comes back by looking. A read that fails without saying the address is
    /// gone keeps the address (devices keep working) and shows the problem.
    pub fn check(&self, port: u16) -> Status {
        let _one = self.changing();
        if self.lock().saved.enabled {
            match self.exposure.served(port) {
                Err(error @ ExposeError::Failed(_)) => self.lock().problem = Some(expose_code(&error)),
                result => {
                    Self::exposed(&mut self.lock(), result);
                }
            }
        }
        self.status()
    }

    /// A new code, replacing any earlier one. Only while remote access is on.
    pub fn new_code(&self, now: u64) -> Result<Code> {
        let mut state = self.lock();
        if !Self::on(&state) {
            return Err("REMOTE_OFF");
        }
        let digits = six_digits()?;
        let expires_ms = now + CODE_TTL_MS;
        state.code = Some(LiveCode { digits: digits.clone(), expires_ms, tries: CODE_TRIES });
        Ok(Code { code: digits, expires_ms })
    }

    /// Ends the shown code early.
    pub fn drop_code(&self) {
        self.lock().code = None;
    }

    fn prune(state: &mut State, now: u64) {
        if state.code.as_ref().is_some_and(|c| now >= c.expires_ms || c.tries == 0) {
            state.code = None;
        }
        if state.ticket.as_ref().is_some_and(|t| now >= t.expires_ms) {
            state.ticket = None;
        }
        state.offers.retain(|&at| now < at + 60_000);
        state.refusals.retain(|&at| now < at + 60_000);
        state.claims.retain(|&at| now < at + 60_000);
        state.requests.retain(|p| now < p.request.created_ms + REQUEST_TTL_MS);
    }

    /// A device claims the shown code with the public key it will sign in with. The right code
    /// is used up at once; a wrong one costs a try, and the code is burned when the tries run
    /// out. Returns the request id the device keeps to collect its answer.
    pub fn claim(&self, code: &str, name: &str, key: DeviceKey, now: u64) -> Result<String> {
        if key.public_bytes().is_none() {
            return Err("KEY");
        }
        let mut state = self.lock();
        Self::prune(&mut state, now);
        if !Self::on(&state) {
            return Err("REMOTE_OFF");
        }
        if state.claims.len() >= CLAIMS_PER_MINUTE {
            return Err("BUSY");
        }
        state.claims.push(now);
        let ticket = state.ticket.as_ref().is_some_and(|t| !t.claimed && same(&t.value, code.trim()));
        if ticket {
            if state.requests.len() >= MAX_REQUESTS {
                return Err("BUSY");
            }
            if let Some(t) = state.ticket.as_mut() {
                t.claimed = true;
                // Its device may drop and come back while the request waits for approval: the
                // ticket lets it back in for as long as the request lasts.
                t.expires_ms = t.expires_ms.max(now + REQUEST_TTL_MS);
            }
            return Self::request(&mut state, name, key, now);
        }
        let Some(live) = state.code.as_mut() else { return Err("CODE_INVALID") };
        if !same(&live.digits, code.trim()) {
            live.tries -= 1;
            if live.tries == 0 {
                state.code = None;
            }
            return Err("CODE_INVALID");
        }
        if state.requests.len() >= MAX_REQUESTS {
            return Err("BUSY");
        }
        state.code = None;
        Self::request(&mut state, name, key, now)
    }

    fn request(state: &mut State, name: &str, key: DeviceKey, now: u64) -> Result<String> {
        let id = secret::<16>()?;
        state.requests.push(Pending {
            request: Request { id: id.clone(), name: clean_name(name), created_ms: now },
            key,
            answer: None,
        });
        Ok(id)
    }

    /// Requests waiting for the desktop's answer.
    pub fn requests(&self, now: u64) -> Vec<Request> {
        let mut state = self.lock();
        Self::prune(&mut state, now);
        state.requests.iter().filter(|p| p.answer.is_none()).map(|p| p.request.clone()).collect()
    }

    /// Pairs the device that made `request` with `scope`.
    pub fn approve(&self, request: &str, scope: Scope, now: u64, save: impl FnOnce(&Saved) -> Result<()>) -> Result<DeviceView> {
        let mut state = self.lock();
        Self::prune(&mut state, now);
        if !Self::on(&state) {
            return Err("REMOTE_OFF");
        }
        let index = state.requests.iter().position(|p| p.request.id == request && p.answer.is_none()).ok_or("UNKNOWN")?;
        let mut next = state.saved.clone();
        Self::forget_idle(&mut next, now);
        if next.paired.len() >= MAX_DEVICES {
            return Err("FULL");
        }
        let device = Device {
            id: secret::<8>()?,
            name: state.requests[index].request.name.clone(),
            scope,
            key: state.requests[index].key.clone(),
            created_ms: now,
            last_seen_ms: now,
            peer: None,
            way: None,
        };
        let view = Self::view(&device);
        next.paired.push(device);
        Self::commit(&mut state, next, save)?;
        state.requests[index].answer = Some(Ok((view.id.clone(), scope)));
        Ok(view)
    }

    pub fn deny(&self, request: &str) -> Result<()> {
        let mut state = self.lock();
        let pending = state.requests.iter_mut().find(|p| p.request.id == request && p.answer.is_none()).ok_or("UNKNOWN")?;
        pending.answer = Some(Err(()));
        Ok(())
    }

    /// The answer for `request`; an approval is handed out once.
    pub fn collect(&self, request: &str, now: u64) -> Collected {
        let mut state = self.lock();
        Self::prune(&mut state, now);
        let Some(index) = state.requests.iter().position(|p| same(&p.request.id, request)) else {
            return Collected::Gone;
        };
        match &state.requests[index].answer {
            None => Collected::Waiting,
            Some(_) => match state.requests.remove(index).answer {
                Some(Ok((device, scope))) => Collected::Approved { device, scope },
                _ => Collected::Denied,
            },
        }
    }

    fn forget_idle(saved: &mut Saved, now: u64) -> bool {
        let before = saved.paired.len();
        saved.paired.retain(|d| now < d.last_seen_ms.saturating_add(IDLE_EXPIRY_MS));
        saved.paired.len() != before
    }

    /// The device whose key signed this connection's `challenge`: `credential` is
    /// `<device id>:<signature hex>`, accepted while the way it came in is on (a peer link is Easy
    /// Connect; the private address, or loopback on this computer, is Private Connect). Over a
    /// peer link a device signs in only with its peer key, which is bound the first time. A device
    /// past its idle expiry is dropped; `last_seen` moves forward, and the way it came in is kept
    /// (loopback is no way in for a device and changes nothing).
    pub fn authenticate(&self, credential: &str, challenge: &str, reach: Reach<&str>, now: u64, save: impl FnOnce(&Saved) -> Result<()>) -> Option<(String, Scope)> {
        let (id, signature) = credential.split_once(':')?;
        let (peer, way) = match reach {
            Reach::Peer(key) => (Some(key), Some(Way::Easy)),
            Reach::Remote => (None, Some(Way::Private)),
            Reach::Local => (None, None),
        };
        let mut state = self.lock();
        let on = if peer.is_some() { state.saved.easy } else { state.saved.enabled };
        if !on {
            return None;
        }
        let mut next = state.saved.clone();
        let dropped = Self::forget_idle(&mut next, now);
        let found = next.paired.iter_mut().find(|d| d.id == id && d.key.verifies(challenge.as_bytes(), signature));
        let mut binding = false;
        let (answer, seen) = match found {
            Some(device) => match (peer, device.peer.as_deref()) {
                (Some(key), Some(bound)) if bound != key => (None, false),
                _ => {
                    if let (Some(key), None) = (peer, &device.peer) {
                        device.peer = Some(key.to_owned());
                        binding = true;
                    }
                    let stale = now >= device.last_seen_ms + SEEN_SAVE_MS;
                    device.last_seen_ms = device.last_seen_ms.max(now);
                    let moved = way.is_some_and(|way| device.way != Some(way));
                    if moved {
                        device.way = way;
                    }
                    (Some((device.id.clone(), device.scope)), stale || binding || moved)
                }
            },
            None => (None, false),
        };
        if dropped || seen {
            // A failed write keeps the old record; the device still gets in on a valid signature,
            // but not on a key binding that was not saved.
            if Self::commit(&mut state, next, save).is_err() && binding {
                return None;
            }
        }
        answer
    }

    fn on(state: &State) -> bool {
        state.saved.enabled || state.saved.easy
    }

    pub fn easy_status(&self) -> EasyStatus {
        let state = self.lock();
        EasyStatus { enabled: state.saved.easy }
    }

    /// Key and relays for the signaling, while Easy Connect is on and its key can be read (a key
    /// store that cannot answer yet is asked again next time).
    pub fn easy(&self) -> Option<EasySetup> {
        let relays = {
            let state = self.lock();
            let saved = &state.saved;
            if !saved.easy {
                return None;
            }
            if saved.relays.is_empty() { DEFAULT_RELAYS.iter().map(|r| (*r).to_owned()).collect() } else { saved.relays.clone() }
        };
        let key = match self.keys.get(EASY_KEY).ok()? {
            Some(key) => key,
            None => {
                let key = random_bytes::<32>().ok()?;
                self.keys.set(EASY_KEY, &key).ok()?;
                key
            }
        };
        Some(EasySetup { key: hex(&key), relays })
    }

    /// Turns Easy Connect on, making this computer's key the first time.
    pub fn easy_enable(&self, save: impl FnOnce(&Saved) -> Result<()>) -> Result<EasySetup> {
        let _one = self.changing();
        // A key that cannot be read is an error, never a reason to make another.
        if self.keys.get(EASY_KEY)?.is_none() {
            self.keys.set(EASY_KEY, &random_bytes::<32>()?)?;
        }
        {
            let mut state = self.lock();
            let next = Saved { easy: true, ..state.saved.clone() };
            Self::commit(&mut state, next, save)?;
        }
        self.easy().ok_or("FAILED")
    }

    /// Turns Easy Connect off; the caller also stops the signaling and drops its links. Off for
    /// this run even when saving fails.
    pub fn easy_disable(&self, save: impl FnOnce(&Saved) -> Result<()>) -> Result<()> {
        let _one = self.changing();
        let mut state = self.lock();
        let next = Saved { easy: false, ..state.saved.clone() };
        let saved = Self::commit(&mut state, next, save);
        state.saved.easy = false;
        state.execution.clear();
        state.ticket = None;
        if !Self::on(&state) {
            state.code = None;
            state.requests.clear();
        }
        saved
    }

    /// A new ticket for the QR link, replacing any earlier one. Only while Easy Connect is on.
    pub fn ticket(&self, now: u64) -> Result<Ticket> {
        let mut state = self.lock();
        if !state.saved.easy {
            return Err("REMOTE_OFF");
        }
        let value = secret::<16>()?;
        let expires_ms = now + TICKET_TTL_MS;
        state.ticket = Some(LiveTicket { value: value.clone(), expires_ms, claimed: false });
        Ok(Ticket { ticket: value, expires_ms })
    }

    /// Whether `from` is a paired device's key, while Easy Connect is on. Anyone else who asks is not
    /// even told that this computer is there.
    pub fn knows(&self, from: &str, now: u64) -> bool {
        let state = self.lock();
        state.saved.easy && Self::paired(&state, from, now)
    }

    /// The keys of the paired devices, while Easy Connect is on.
    pub fn peers(&self, now: u64) -> Vec<String> {
        let state = self.lock();
        if state.saved.easy { Self::paired_keys(&state, now).map(Into::into).collect() } else { vec![] }
    }

    fn paired(state: &State, from: &str, now: u64) -> bool {
        Self::paired_keys(state, now).any(|key| key == from)
    }

    fn paired_keys(state: &State, now: u64) -> impl Iterator<Item = &str> {
        state.saved.paired.iter()
            .filter(move |d| now < d.last_seen_ms.saturating_add(IDLE_EXPIRY_MS))
            .filter_map(|d| d.peer.as_deref())
    }

    /// Whether an Easy Connect offer signed by `from` may be answered: from a paired device's
    /// key, or carrying the live ticket (which keeps letting its device back in until it
    /// expires, so a phone that drops while waiting for approval can return). `DENIED` tells
    /// the device to scan a new QR code.
    pub fn admit(&self, from: &str, ticket: Option<&str>, now: u64) -> Result<()> {
        let mut state = self.lock();
        Self::prune(&mut state, now);
        if !state.saved.easy {
            return Err("REMOTE_OFF");
        }
        let paired = Self::paired(&state, from, now);
        let ticketed = matches!((ticket, &state.ticket), (Some(given), Some(live)) if same(&live.value, given));
        if !paired && !ticketed {
            return Err("DENIED");
        }
        // Only offers that would be answered count, so strangers cannot use up a paired device's turn.
        if state.offers.len() >= OFFERS_PER_MINUTE {
            return Err("BUSY");
        }
        state.offers.push(now);
        Ok(())
    }

    /// Whether a refusal may be sent back now ([`REFUSALS_PER_MINUTE`]); past it, refused
    /// offers go unanswered and the device times out.
    pub fn may_refuse(&self, now: u64) -> bool {
        let mut state = self.lock();
        Self::prune(&mut state, now);
        if state.refusals.len() >= REFUSALS_PER_MINUTE {
            return false;
        }
        state.refusals.push(now);
        true
    }

    fn view(device: &Device) -> DeviceView {
        DeviceView {
            id: device.id.clone(),
            name: device.name.clone(),
            scope: device.scope,
            created_ms: device.created_ms,
            last_seen_ms: device.last_seen_ms,
            way: device.way,
        }
    }

    /// The initiating page proves the device once. The pairing owns subsequent authorization.
    pub fn runtime_access(&self, id: &str, peer: &str, now: u64) -> Result<RuntimeAccess> {
        let mut state = self.lock();
        if !state.saved.easy { return Err("REMOTE_OFF"); }
        let until = state.saved.paired.iter().find(|d| d.id == id && d.peer.as_deref() == Some(peer))
            .and_then(Device::runtime_expiry).filter(|&deadline| deadline > now).ok_or("DENIED")?;
        let expiry = state.execution.entry(id.to_owned()).or_insert_with(|| tokio::sync::watch::channel(until).0);
        Ok(RuntimeAccess(expiry.subscribe()))
    }

    pub fn devices(&self, now: u64) -> Vec<DeviceView> {
        let state = self.lock();
        state.saved.paired.iter()
            .filter(|d| now < d.last_seen_ms.saturating_add(IDLE_EXPIRY_MS))
            .map(Self::view).collect()
    }

    /// Changes what a device may do, from its next sign-in (the caller also makes its
    /// connections sign in again).
    pub fn set_scope(&self, id: &str, scope: Scope, save: impl FnOnce(&Saved) -> Result<()>) -> Result<()> {
        let mut state = self.lock();
        let mut next = state.saved.clone();
        let device = next.paired.iter_mut().find(|d| d.id == id).ok_or("UNKNOWN")?;
        device.scope = scope;
        Self::commit(&mut state, next, save)
    }

    /// Removes a device; its key stops working at once (the caller also drops its connections).
    pub fn revoke(&self, id: &str, save: impl FnOnce(&Saved) -> Result<()>) -> Result<()> {
        let mut state = self.lock();
        let mut next = state.saved.clone();
        let before = next.paired.len();
        next.paired.retain(|d| d.id != id);
        if next.paired.len() == before {
            return Err("UNKNOWN");
        }
        Self::commit(&mut state, next, save)
    }
}

/// The address as a QR code (SVG). It carries the address only, never anything that signs in.
pub fn address_qr(url: &str) -> Result<String> {
    let code = qrcode::QrCode::new(url.as_bytes()).map_err(|_| "QR")?;
    Ok(code.render::<qrcode::render::svg::Color>().min_dimensions(200, 200).quiet_zone(true).build())
}

#[cfg(test)]
mod tests;
