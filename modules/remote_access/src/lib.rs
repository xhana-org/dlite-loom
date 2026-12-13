//! Remote access: whether this computer is reachable from the user's own devices, which
//! devices are paired with what scope, and the one-time codes that pair them.
//!
//! Pairing: the desktop shows a six-digit code ([`Remote::new_code`]); the phone, from the
//! installed web app, claims it with a device name ([`Remote::claim`]) and waits with the
//! request id it got ([`Remote::collect`]); the desktop approves with a scope
//! ([`Remote::approve`]) and the phone collects its token once. Only a hash of the token is kept.
//!
//! Every change that is saved is written first and takes effect only once the write succeeds.
//! Times are Unix milliseconds passed in by the caller.

use loom_contract::{ExposeError, RemoteExposure, Scope};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::Mutex;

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
/// The most a device may do, whatever scope it was approved with. Typing into sessions and
/// changing settings remotely belong to remote execution (Zero-App phase 3); until that ships,
/// every device signs in as view. The approved scope is kept, so raising this is the only change.
pub const SCOPE_CEILING: Scope = Scope::View;

/// `scope`, lowered to [`SCOPE_CEILING`].
pub fn effective(scope: Scope) -> Scope {
    if scope > SCOPE_CEILING { SCOPE_CEILING } else { scope }
}
/// `last_seen` is saved at most this often; it only has to be good enough for the expiry.
const SEEN_SAVE_MS: u64 = 60 * 60 * 1000;
const NAME_CHARS: usize = 40;

pub type Result<T> = std::result::Result<T, &'static str>;

/// `remote.json`.
#[derive(Clone, Default, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    pub enabled: bool,
    pub devices: Vec<Device>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub scope: Scope,
    /// SHA-256 of the token, hex.
    pub token_hash: String,
    pub created_ms: u64,
    pub last_seen_ms: u64,
}

/// A device as the desktop lists it (no token hash).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct DeviceView {
    pub id: String,
    pub name: String,
    pub scope: Scope,
    pub created_ms: u64,
    pub last_seen_ms: u64,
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
    Approved { device: String, token: String, scope: Scope },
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
    /// Why exposing failed (stable code; `detail` carries the tool's own words for `FAILED`).
    pub problem: Option<&'static str>,
    pub detail: Option<String>,
}

struct Pending {
    request: Request,
    answer: Option<std::result::Result<(String, String, Scope), ()>>,
}

struct LiveCode {
    digits: String,
    expires_ms: u64,
    tries: u8,
}

#[derive(Default)]
struct State {
    saved: Saved,
    code: Option<LiveCode>,
    claims: Vec<u64>,
    requests: Vec<Pending>,
    host: Option<String>,
    problem: Option<(&'static str, Option<String>)>,
}

pub struct Remote<E> {
    exposure: E,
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

fn hash(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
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
        ExposeError::Consent(link) => ("CONSENT", Some(link.as_ref().to_owned())),
        ExposeError::Failed(detail) => ("FAILED", Some(detail.as_ref().to_owned())),
    }
}

impl<E: RemoteExposure> Remote<E> {
    pub fn new(exposure: E, saved: Saved) -> Self {
        Remote { exposure, state: Mutex::new(State { saved, ..State::default() }), changing: Mutex::new(()) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    fn commit(state: &mut State, next: Saved, save: impl FnOnce(&Saved) -> Result<()>) -> Result<()> {
        save(&next)?;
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
        let state = self.lock();
        state.saved.enabled.then(|| state.host.clone()).flatten()
    }

    fn changing(&self) -> std::sync::MutexGuard<'_, ()> {
        self.changing.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Records what exposing gave: the host, or why there is none.
    fn exposed(state: &mut State, result: std::result::Result<E::Text, ExposeError<E::Text>>) -> bool {
        match result {
            Ok(host) => {
                state.host = Some(host.as_ref().trim_end_matches('.').to_ascii_lowercase());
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
    /// and the status tells why.
    pub fn enable(&self, port: u16, save: impl FnOnce(&Saved) -> Result<()>) -> Status {
        let _one = self.changing();
        let result = self.exposure.expose(port);
        {
            let mut state = self.lock();
            if Self::exposed(&mut state, result) && !state.saved.enabled {
                let next = Saved { enabled: true, ..state.saved.clone() };
                if let Err(code) = Self::commit(&mut state, next, save) {
                    state.problem = Some((code, None));
                }
            }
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
            state.code = None;
            state.requests.clear();
            saved
        };
        let withdrawn = self.exposure.withdraw(port);
        {
            let mut state = self.lock();
            state.problem = match (withdrawn, saved) {
                (Err(error), _) => Some(expose_code(&error)),
                (Ok(()), Err(code)) => Some((code, None)),
                (Ok(()), Ok(())) => None,
            };
        }
        self.status()
    }

    /// At start: exposes again when remote access was left on.
    pub fn restore(&self, port: u16) -> Status {
        let _one = self.changing();
        if self.lock().saved.enabled {
            let result = self.exposure.expose(port);
            Self::exposed(&mut self.lock(), result);
        }
        self.status()
    }

    /// A new code, replacing any earlier one. Only while remote access is on.
    pub fn new_code(&self, now: u64) -> Result<Code> {
        let mut state = self.lock();
        if !state.saved.enabled {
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
        state.claims.retain(|&at| now < at + 60_000);
        state.requests.retain(|p| now < p.request.created_ms + REQUEST_TTL_MS);
    }

    /// A device claims the shown code. The right code is used up at once; a wrong one costs a
    /// try, and the code is burned when the tries run out. Returns the request id the device
    /// keeps to collect its answer.
    pub fn claim(&self, code: &str, name: &str, now: u64) -> Result<String> {
        let mut state = self.lock();
        Self::prune(&mut state, now);
        if !state.saved.enabled {
            return Err("REMOTE_OFF");
        }
        if state.claims.len() >= CLAIMS_PER_MINUTE {
            return Err("BUSY");
        }
        state.claims.push(now);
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
        let id = secret::<16>()?;
        state.requests.push(Pending {
            request: Request { id: id.clone(), name: clean_name(name), created_ms: now },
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
        if !state.saved.enabled {
            return Err("REMOTE_OFF");
        }
        let index = state.requests.iter().position(|p| p.request.id == request && p.answer.is_none()).ok_or("UNKNOWN")?;
        let mut next = state.saved.clone();
        Self::forget_idle(&mut next, now);
        if next.devices.len() >= MAX_DEVICES {
            return Err("FULL");
        }
        let token = secret::<32>()?;
        let device = Device {
            id: secret::<8>()?,
            name: state.requests[index].request.name.clone(),
            scope,
            token_hash: hash(&token),
            created_ms: now,
            last_seen_ms: now,
        };
        let view = Self::view(&device);
        next.devices.push(device);
        Self::commit(&mut state, next, save)?;
        state.requests[index].answer = Some(Ok((view.id.clone(), token, scope)));
        Ok(view)
    }

    pub fn deny(&self, request: &str) -> Result<()> {
        let mut state = self.lock();
        let pending = state.requests.iter_mut().find(|p| p.request.id == request && p.answer.is_none()).ok_or("UNKNOWN")?;
        pending.answer = Some(Err(()));
        Ok(())
    }

    /// The answer for `request`; an approval's token is handed out once.
    pub fn collect(&self, request: &str, now: u64) -> Collected {
        let mut state = self.lock();
        Self::prune(&mut state, now);
        let Some(index) = state.requests.iter().position(|p| same(&p.request.id, request)) else {
            return Collected::Gone;
        };
        match &state.requests[index].answer {
            None => Collected::Waiting,
            Some(_) => match state.requests.remove(index).answer {
                Some(Ok((device, token, scope))) => Collected::Approved { device, token, scope },
                _ => Collected::Denied,
            },
        }
    }

    fn forget_idle(saved: &mut Saved, now: u64) -> bool {
        let before = saved.devices.len();
        saved.devices.retain(|d| now < d.last_seen_ms.saturating_add(IDLE_EXPIRY_MS));
        saved.devices.len() != before
    }

    /// The device holding `token`, while remote access is on. A device past its idle expiry is
    /// dropped; `last_seen` moves forward.
    pub fn authenticate(&self, token: &str, now: u64, save: impl FnOnce(&Saved) -> Result<()>) -> Option<(String, Scope)> {
        let mut state = self.lock();
        if !state.saved.enabled {
            return None;
        }
        let hashed = hash(token);
        let mut next = state.saved.clone();
        let dropped = Self::forget_idle(&mut next, now);
        let found = next.devices.iter_mut().find(|d| same(&d.token_hash, &hashed));
        let (answer, seen) = match found {
            Some(device) => {
                let stale = now >= device.last_seen_ms + SEEN_SAVE_MS;
                device.last_seen_ms = device.last_seen_ms.max(now);
                (Some((device.id.clone(), effective(device.scope))), stale)
            }
            None => (None, false),
        };
        if dropped || seen {
            // A failed write keeps the old record; the device still gets in on a valid token.
            let _ = Self::commit(&mut state, next, save);
        }
        answer
    }

    fn view(device: &Device) -> DeviceView {
        DeviceView {
            id: device.id.clone(),
            name: device.name.clone(),
            scope: device.scope,
            created_ms: device.created_ms,
            last_seen_ms: device.last_seen_ms,
        }
    }

    pub fn devices(&self, now: u64) -> Vec<DeviceView> {
        let state = self.lock();
        state.saved.devices.iter()
            .filter(|d| now < d.last_seen_ms.saturating_add(IDLE_EXPIRY_MS))
            .map(Self::view).collect()
    }

    /// Removes a device; its token stops working at once (the caller also drops its connections).
    pub fn revoke(&self, id: &str, save: impl FnOnce(&Saved) -> Result<()>) -> Result<()> {
        let mut state = self.lock();
        let mut next = state.saved.clone();
        let before = next.devices.len();
        next.devices.retain(|d| d.id != id);
        if next.devices.len() == before {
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
