//! Push notifications to paired devices: this computer's VAPID key, each device's Web Push
//! subscriptions, and sending a notification to them. A push says only that something happened
//! (a code the device's service worker turns into words); it never carries commands or content.
//! Sending itself is a [`PushTransport`].

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use loom_contract::{KeyStore, PushSent, PushTarget, PushTransport, SessionFact};
use serde::{Deserialize, Serialize};
use std::{collections::{HashSet, VecDeque}, sync::{Arc, Mutex}};

/// Subscriptions kept in all, and per owner (a device with a few browsers).
pub const MAX_SUBSCRIPTIONS: usize = 64;
pub const PER_OWNER: usize = 4;
/// Test notifications sent per minute, from every caller together.
pub const TESTS_PER_MINUTE: usize = 6;
/// How long a push service may hold a notification for a device that is offline.
pub const TTL_S: u32 = 60 * 60;
/// Quota resets the user can ask to hear about at once.
pub const MAX_RESETS: usize = 32;
/// How far ahead a quota reset can be asked for: the longest usage window is a week.
pub const RESET_AHEAD_S: i64 = 8 * 24 * 60 * 60;
const KEY_CHARS: usize = 128;

pub type Result<T> = std::result::Result<T, &'static str>;

/// The [`KeyStore`] name of this computer's VAPID signing key.
pub const VAPID_KEY: &str = "vapid";

/// `push.json`. The VAPID key is not in it: it rests in the [`KeyStore`].
#[derive(Clone, Default, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    pub subscriptions: Vec<Subscription>,
    /// Quota resets the user asked to hear about (Unix seconds, ascending), each until it goes.
    pub resets: Vec<i64>,
}

#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Subscription {
    /// Who subscribed: a device id, or `desktop`.
    pub owner: String,
    pub endpoint: String,
    pub p256dh: String,
    pub auth: String,
    pub added_ms: u64,
    /// The public key (unpadded base64url) it was made for. A push service that refuses this
    /// computer's signature for a subscription made for another key never takes it again.
    #[serde(default)]
    pub key: String,
}

impl Subscription {
    fn target(&self) -> PushTarget<&str> {
        PushTarget { endpoint: &self.endpoint, p256dh: &self.p256dh, auth: &self.auth }
    }
}

/// What a notification is about; the device words it.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Note {
    Test,
    QuotaReset,
    TaskComplete,
    /// An agent began waiting on the user's answer.
    Waiting,
}

impl Note {
    fn code(self) -> &'static str {
        match self {
            Note::Test => "test",
            Note::QuotaReset => "quota_reset",
            Note::TaskComplete => "task_complete",
            Note::Waiting => "waiting",
        }
    }
}

/// How a send went, per subscription.
#[derive(Clone, Copy, Default, PartialEq, Eq, Debug, Serialize)]
pub struct Report {
    pub delivered: usize,
    /// Gone at the push service, and dropped here.
    pub gone: usize,
    pub failed: usize,
}

pub struct Push<T> {
    transport: T,
    /// Keeps the VAPID key ([`VAPID_KEY`]); asked on every use, never while `saved` is held.
    keys: Arc<dyn KeyStore + Send + Sync>,
    /// Making the key runs one at a time, so two first askers cannot each make one.
    making: Mutex<()>,
    /// The contact the push services see (a URL, never a person's address).
    subject: String,
    saved: Mutex<Saved>,
    tests: Mutex<VecDeque<u64>>,
    /// Notifications waiting for their time: one per note and time, however often it was asked.
    /// Why a quota reset goes is read when its time comes: the user asked ([`Saved::resets`]), or a
    /// session hit its limit then (`limited`) and the setting wants it.
    waiting: Mutex<HashSet<(Note, i64)>>,
    /// Reset times sessions reported hitting their limit until.
    limited: Mutex<HashSet<i64>>,
    /// Told the asked list after every change to it.
    resets_changed: std::sync::OnceLock<Box<dyn Fn(&[i64]) + Send + Sync>>,
}

fn now_s() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// Minutes from midnight on this computer's clock: what quiet hours are set in.
fn local_minute() -> u32 {
    use chrono::Timelike;
    chrono::Local::now().num_seconds_from_midnight() / 60
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl<T: PushTransport> Push<T> {
    /// Asked resets whose time passed while the app was closed are dropped: that reset is over.
    pub fn new(transport: T, subject: String, mut saved: Saved, keys: Arc<dyn KeyStore + Send + Sync>) -> Self {
        let now = now_s();
        saved.resets.retain(|&at| at > now);
        Push {
            transport, keys, making: Mutex::new(()), subject, saved: Mutex::new(saved), tests: Mutex::new(VecDeque::new()),
            waiting: Mutex::default(), limited: Mutex::default(), resets_changed: std::sync::OnceLock::new(),
        }
    }

    /// Hears the asked list after every change to it (asked, dropped, sent). Set once; the
    /// listener runs under push's lock and must not call back into push.
    pub fn watch_resets(&self, heard: impl Fn(&[i64]) + Send + Sync + 'static) {
        let _ = self.resets_changed.set(Box::new(heard));
    }

    fn tell_resets(&self, resets: &[i64]) {
        if let Some(heard) = self.resets_changed.get() {
            heard(resets);
        }
    }

    /// The public key devices subscribe with (unpadded base64url). Makes the key the first time.
    /// A device asks for it only to subscribe, so this is the one place the key is made. A key
    /// that cannot be read is an error, never a reason to make another.
    pub fn public_key(&self) -> Result<String> {
        let _one = lock(&self.making);
        let key = match self.keys.get(VAPID_KEY)? {
            Some(key) => key,
            None => {
                let key = self.transport.new_key().ok_or("PUSH_KEY")?;
                self.keys.set(VAPID_KEY, &key)?;
                key
            }
        };
        self.public_of(&key)
    }

    fn public_of(&self, key: &[u8; 32]) -> Result<String> {
        Ok(B64.encode(self.transport.public_key(key).ok_or("PUSH_KEY")?))
    }

    /// Keeps `owner`'s subscription (the same endpoint again replaces it). The newest
    /// [`PER_OWNER`] of an owner are kept, and [`MAX_SUBSCRIPTIONS`] in all.
    pub fn subscribe(&self, owner: &str, target: PushTarget<&str>, now_ms: u64, save: impl Fn(&Saved) -> Result<()>) -> Result<()> {
        if target.p256dh.len() > KEY_CHARS || target.auth.len() > KEY_CHARS || !self.transport.accepts(target) {
            return Err("PUSH_ENDPOINT");
        }
        let key = self.keys.get(VAPID_KEY)?.ok_or("PUSH_KEY")?;
        let public = self.public_of(&key)?;
        let mut saved = lock(&self.saved);
        let mut next = saved.clone();
        next.subscriptions.retain(|s| s.endpoint != target.endpoint);
        next.subscriptions.push(Subscription {
            owner: owner.to_owned(),
            endpoint: target.endpoint.to_owned(),
            p256dh: target.p256dh.to_owned(),
            auth: target.auth.to_owned(),
            added_ms: now_ms,
            key: public,
        });
        while next.subscriptions.iter().filter(|s| s.owner == owner).count() > PER_OWNER {
            let oldest = next.subscriptions.iter().position(|s| s.owner == owner).unwrap_or(0);
            next.subscriptions.remove(oldest);
        }
        if next.subscriptions.len() > MAX_SUBSCRIPTIONS {
            return Err("PUSH_FULL");
        }
        save(&next)?;
        *saved = next;
        Ok(())
    }

    /// Drops `owner`'s subscription at `endpoint`; whether there was one.
    pub fn unsubscribe(&self, owner: &str, endpoint: &str, save: impl Fn(&Saved) -> Result<()>) -> Result<bool> {
        self.keep(|s| !(s.owner == owner && s.endpoint == endpoint), save)
    }

    /// Drops every subscription of owners `alive` says are gone (a revoked or expired device).
    pub fn retain_owners(&self, alive: impl Fn(&str) -> bool, save: impl Fn(&Saved) -> Result<()>) -> Result<bool> {
        self.keep(|s| alive(&s.owner), save)
    }

    fn keep(&self, keep: impl Fn(&Subscription) -> bool, save: impl Fn(&Saved) -> Result<()>) -> Result<bool> {
        let mut saved = lock(&self.saved);
        if saved.subscriptions.iter().all(&keep) {
            return Ok(false);
        }
        let mut next = saved.clone();
        next.subscriptions.retain(keep);
        save(&next)?;
        *saved = next;
        Ok(true)
    }

    /// Whether `endpoint` is subscribed for `owner`.
    pub fn subscribed(&self, owner: &str, endpoint: &str) -> bool {
        lock(&self.saved).subscriptions.iter().any(|s| s.owner == owner && s.endpoint == endpoint)
    }

    /// Sends a test notification to `owner`'s subscriptions, or to every one when None.
    /// [`TESTS_PER_MINUTE`] at most.
    pub async fn test(&self, owner: Option<&str>, now_ms: u64, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        {
            let mut tests = lock(&self.tests);
            tests.retain(|at| now_ms.saturating_sub(*at) < 60_000);
            if tests.len() >= TESTS_PER_MINUTE {
                return Err("PUSH_BUSY");
            }
            tests.push_back(now_ms);
        }
        self.send(owner, Note::Test, save).await
    }

    /// What an agent session's fact means here, sent when the user's settings want it: a usage
    /// limit is a quota-reset notification at its reset time, a turn done that asks for it a
    /// task-complete one now, and a wait on the user a waiting one now.
    pub async fn hear(&self, fact: SessionFact, user_active: bool, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        match fact {
            SessionFact::Limited { resets_at } => {
                lock(&self.limited).insert(resets_at);
                self.at(Note::QuotaReset, resets_at, save).await
            }
            // A seat's role decides with its `notifyDone`; a seatless session leaves it to the setting.
            SessionFact::TurnDone { .. } if user_active => Ok(Report::default()),
            SessionFact::TurnDone { role_notify: Some(false) } => Ok(Report::default()),
            SessionFact::TurnDone { .. } => self.at(Note::TaskComplete, now_s(), save).await,
            SessionFact::WaitingOnUser => self.at(Note::Waiting, now_s(), save).await,
        }
    }

    /// The quota resets the user asked to hear about.
    pub fn resets(&self) -> Vec<i64> {
        lock(&self.saved).resets.clone()
    }

    /// Keeps the user's ask to hear about the quota reset at `at_s`, which its toggle does not stop.
    /// [`Push::reset_at`] then waits for it.
    /// Only a time ahead, within [`RESET_AHEAD_S`], is taken (`PUSH_TIME`).
    pub fn ask_reset(&self, at_s: i64, save: impl Fn(&Saved) -> Result<()>) -> Result<()> {
        let now = now_s();
        if at_s <= now || at_s > now + RESET_AHEAD_S {
            return Err("PUSH_TIME");
        }
        let mut saved = lock(&self.saved);
        let Err(i) = saved.resets.binary_search(&at_s) else { return Ok(()) };
        if saved.resets.len() >= MAX_RESETS {
            return Err("PUSH_FULL");
        }
        let mut next = saved.clone();
        next.resets.insert(i, at_s);
        save(&next)?;
        *saved = next;
        self.tell_resets(&saved.resets);
        Ok(())
    }

    /// Waits for the quota reset at `at_s` and sends it if the user asked for it or the settings
    /// want it. The app waits again for each saved ask when it starts.
    pub async fn reset_at(&self, at_s: i64, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        self.at(Note::QuotaReset, at_s, save).await
    }

    /// Drops the user's ask for the quota reset at `at_s`; whether there was one. A reset the
    /// settings want because a session hit its limit still goes.
    pub fn forget_reset(&self, at_s: i64, save: impl Fn(&Saved) -> Result<()>) -> Result<bool> {
        let mut saved = lock(&self.saved);
        let Ok(i) = saved.resets.binary_search(&at_s) else { return Ok(false) };
        let mut next = saved.clone();
        next.resets.remove(i);
        save(&next)?;
        *saved = next;
        self.tell_resets(&saved.resets);
        Ok(true)
    }

    /// Takes the ask for `at_s` off now that its time came; whether there was one. The reset is
    /// over either way, so a failed save leaves only a past time in the file, dropped next start.
    fn take_reset(&self, at_s: i64, save: impl Fn(&Saved) -> Result<()>) -> bool {
        let mut saved = lock(&self.saved);
        let Ok(i) = saved.resets.binary_search(&at_s) else { return false };
        saved.resets.remove(i);
        let _ = save(&saved);
        self.tell_resets(&saved.resets);
        true
    }

    /// Sends `note` at `at_s` (Unix seconds; at once when it has passed) to every device, by the
    /// rules that hold then: its toggle switched off or quiet hours stop it. A quota reset goes
    /// when the user asked for it, or when a session hit its limit then and the toggle is on. The same note for the same time goes once.
    async fn at(&self, note: Note, at_s: i64, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        if !lock(&self.waiting).insert((note, at_s)) {
            return Ok(Report::default());
        }
        let wait_s = at_s.saturating_sub(now_s()).max(0) as u64;
        tokio::time::sleep(std::time::Duration::from_secs(wait_s)).await;
        lock(&self.waiting).remove(&(note, at_s));
        let prefs = loom_policy::store().current().notifications;
        let switched_on = match note {
            Note::Test => true,
            Note::QuotaReset => {
                let limited = lock(&self.limited).remove(&at_s);
                self.take_reset(at_s, &save) || limited && prefs.quota_reset
            }
            Note::TaskComplete => prefs.task_complete,
            Note::Waiting => prefs.waiting_on_user,
        };
        if !switched_on || loom_policy::is_quiet(prefs, local_minute()) {
            return Ok(Report::default());
        }
        self.send(None, note, save).await
    }

    async fn send(&self, owner: Option<&str>, note: Note, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        let targets: Vec<Subscription> = {
            let saved = lock(&self.saved);
            saved.subscriptions.iter().filter(|s| owner.is_none_or(|o| s.owner == o)).cloned().collect()
        };
        // The key is read only to send, and off the async workers: a system store can wait on the user.
        if targets.is_empty() {
            return Ok(Report::default());
        }
        let keys = self.keys.clone();
        let read = tokio::task::spawn_blocking(move || keys.get(VAPID_KEY)).await.map_err(|_| "KEY_STORE")?;
        // No key yet means nobody could subscribe; one that cannot be read is said, not skipped.
        let Some(key) = read? else { return Ok(Report::default()) };
        let public = self.public_of(&key)?;
        let payload = serde_json::json!({ "kind": note.code() }).to_string();
        let mut report = Report::default();
        let mut gone = Vec::new();
        for target in &targets {
            match self.transport.send(&key, &self.subject, target.target(), payload.as_bytes(), TTL_S).await {
                PushSent::Delivered => report.delivered += 1,
                PushSent::Gone => {
                    report.gone += 1;
                    gone.push(target.endpoint.clone());
                }
                // Made for another key: it never works again. Made for this one: the refusal is
                // about the signature, so the subscription stays.
                PushSent::Rejected if target.key != public => {
                    report.gone += 1;
                    gone.push(target.endpoint.clone());
                }
                PushSent::Rejected => report.failed += 1,
                PushSent::Refused | PushSent::Failed => report.failed += 1,
            }
        }
        if !gone.is_empty() {
            self.keep(|s| !gone.contains(&s.endpoint), save)?;
        }
        Ok(report)
    }
}

#[cfg(test)]
mod tests;
