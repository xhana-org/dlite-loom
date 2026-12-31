//! Notifications: the one road every notification takes, whoever wanted it and whenever it is for.
//!
//! - **Raise**: a notification is posted with its kind, who wanted it ([`NoticeGrade`]) and its
//!   time. Session facts come in through [`Notices::hear`]; the user's asks and agents' messages
//!   through [`Notices::post`].
//! - **Wait**: every posted notification is kept in [`Saved::pending`] until its time, and the
//!   time is a lease from `loom_scheduler` ([`Notices::wait`]); one due now is a lease granted at once.
//! - **Let through**: when its time comes, `loom_policy::admits` decides by the settings then
//!   (toggles, quiet hours, whether the user is at a screen). Notifications of one kind and words
//!   that come due together go out once.
//! - **Deliver**: to each device's Web Push subscriptions, through a [`PushTransport`]. A push
//!   carries a code the device's service worker words; an agent's carries its own words too. It
//!   never carries commands.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use loom_contract::{KeyStore, NoticeGrade, NoticeKind, PushSent, PushTarget, PushTransport, SessionFact};
use loom_scheduler::Scheduler;
use serde::{Deserialize, Serialize};
use std::{collections::{HashSet, VecDeque}, sync::{Arc, Mutex}};

/// Subscriptions kept in all, and per owner (a device with a few browsers).
pub const MAX_SUBSCRIPTIONS: usize = 64;
pub const PER_OWNER: usize = 4;
/// Test notifications sent per minute, from every caller together.
pub const TESTS_PER_MINUTE: usize = 6;
/// Agents' notifications posted per minute, from every agent together.
pub const AGENT_PER_MINUTE: usize = 6;
/// How long a push service may hold a notification for a device that is offline.
pub const TTL_S: u32 = 60 * 60;
/// Notifications waiting for their time at once.
pub const MAX_PENDING: usize = 64;
/// How far ahead a notification can be for: the longest usage window is a week.
pub const AHEAD_S: i64 = 8 * 24 * 60 * 60;
/// The words an agent's notification may carry.
pub const TEXT_CHARS: usize = 300;
const KEY_CHARS: usize = 128;

pub type Result<T> = std::result::Result<T, &'static str>;

/// The [`KeyStore`] name of this computer's VAPID signing key.
pub const VAPID_KEY: &str = "vapid";

/// `notices.json`. The VAPID key is not in it: it rests in the [`KeyStore`].
#[derive(Clone, Default, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    pub subscriptions: Vec<Subscription>,
    /// Notifications waiting for their time, each until it goes or is called off.
    pub pending: Vec<Pending>,
    /// The id the next notification gets.
    pub next_id: u64,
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

/// A notification to raise: what it is about, who wanted it, when (Unix seconds), and for an
/// agent's, its words.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Raise {
    pub kind: NoticeKind,
    pub grade: NoticeGrade,
    pub at_s: i64,
    pub text: Option<String>,
}

/// A notification waiting for its time.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Pending {
    pub id: u64,
    pub kind: NoticeKind,
    pub grade: NoticeGrade,
    pub at_s: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

/// How a send went, per subscription.
#[derive(Clone, Copy, Default, PartialEq, Eq, Debug, Serialize)]
pub struct Report {
    pub delivered: usize,
    /// Gone at the push service, and dropped here.
    pub gone: usize,
    pub failed: usize,
}

impl std::ops::AddAssign for Report {
    fn add_assign(&mut self, other: Report) {
        self.delivered += other.delivered;
        self.gone += other.gone;
        self.failed += other.failed;
    }
}

type Listener = Box<dyn Fn(&[Pending]) + Send + Sync>;

pub struct Notices<T> {
    transport: T,
    /// Keeps the VAPID key ([`VAPID_KEY`]); asked on every use, never while `saved` is held.
    keys: Arc<dyn KeyStore + Send + Sync>,
    /// Making the key runs one at a time, so two first askers cannot each make one.
    making: Mutex<()>,
    /// The contact the push services see (a URL, never a person's address).
    subject: String,
    saved: Mutex<Saved>,
    tests: Mutex<VecDeque<u64>>,
    agents: Mutex<VecDeque<i64>>,
    scheduler: Scheduler,
    /// Times a lease is held for: one wait per time, however many notifications it carries.
    waiting: Mutex<HashSet<i64>>,
    /// Whether the user is at a screen now, read when a notification's time comes.
    user_active: Box<dyn Fn() -> bool + Send + Sync>,
    /// Told the pending list after every change to it.
    pending_changed: std::sync::OnceLock<Listener>,
}

/// Minutes from midnight on this computer's clock: what quiet hours are set in.
fn local_minute() -> u32 {
    use chrono::Timelike;
    chrono::Local::now().num_seconds_from_midnight() / 60
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// The push's payload: the code, and an agent's words.
fn payload(kind: NoticeKind, text: Option<&str>) -> String {
    let mut body = serde_json::json!({ "kind": kind });
    if let Some(text) = text {
        body["text"] = text.into();
    }
    body.to_string()
}

impl<T: PushTransport> Notices<T> {
    /// Notifications whose time passed while the app was closed are dropped: the open app shows
    /// what happened. Those whose time is still ahead wait again ([`Notices::times`]).
    pub fn new(transport: T, subject: String, mut saved: Saved, keys: Arc<dyn KeyStore + Send + Sync>, scheduler: Scheduler,
        user_active: impl Fn() -> bool + Send + Sync + 'static) -> Self {
        let now = scheduler.now();
        saved.pending.retain(|p| p.at_s > now);
        Notices {
            transport, keys, making: Mutex::new(()), subject, saved: Mutex::new(saved), tests: Mutex::default(), agents: Mutex::default(),
            scheduler, waiting: Mutex::default(), user_active: Box::new(user_active), pending_changed: std::sync::OnceLock::new(),
        }
    }

    /// Hears the pending list after every change to it (posted, called off, gone out). Set once;
    /// the listener runs under the list's lock and must not call back in.
    pub fn watch_pending(&self, heard: impl Fn(&[Pending]) + Send + Sync + 'static) {
        let _ = self.pending_changed.set(Box::new(heard));
    }

    fn tell(&self, pending: &[Pending]) {
        if let Some(heard) = self.pending_changed.get() {
            heard(pending);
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

    /// The notifications waiting for their time.
    pub fn pending(&self) -> Vec<Pending> {
        lock(&self.saved).pending.clone()
    }

    /// The times notifications wait for: what the app waits for again ([`Notices::wait`]) when it starts.
    pub fn times(&self) -> Vec<i64> {
        let mut times: Vec<i64> = lock(&self.saved).pending.iter().map(|p| p.at_s).collect();
        times.sort_unstable();
        times.dedup();
        times
    }

    /// Keeps a notification until its time; the caller then waits for it ([`Notices::wait`]).
    /// The same ask again (kind, who, time, no words) is the one already kept. What the user asks
    /// for is for a time ahead (`NOTICE_TIME`); anything else due already goes at once. Within
    /// [`AHEAD_S`]; an agent's says something in up to [`TEXT_CHARS`] (`NOTICE_TEXT`), at most
    /// [`AGENT_PER_MINUTE`] a minute (`NOTICE_BUSY`); [`MAX_PENDING`] wait at once (`NOTICE_FULL`).
    pub fn post(&self, raise: Raise, save: impl Fn(&Saved) -> Result<()>) -> Result<Pending> {
        let now = self.scheduler.now();
        if raise.at_s > now + AHEAD_S || raise.grade == NoticeGrade::Asked && raise.at_s <= now {
            return Err("NOTICE_TIME");
        }
        let text = raise.text.map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "));
        if raise.kind == NoticeKind::Agent && text.as_ref().is_none_or(|t| t.is_empty() || t.chars().count() > TEXT_CHARS) {
            return Err("NOTICE_TEXT");
        }
        let mut saved = lock(&self.saved);
        let same = |p: &&Pending| p.kind == raise.kind && p.grade == raise.grade && p.at_s == raise.at_s && p.text.is_none() && text.is_none();
        if let Some(kept) = saved.pending.iter().find(same) {
            return Ok(kept.clone());
        }
        if saved.pending.len() >= MAX_PENDING {
            return Err("NOTICE_FULL");
        }
        if raise.grade == NoticeGrade::Agent {
            let mut agents = lock(&self.agents);
            agents.retain(|at| now - at < 60);
            if agents.len() >= AGENT_PER_MINUTE {
                return Err("NOTICE_BUSY");
            }
            agents.push_back(now);
        }
        let pending = Pending { id: saved.next_id, kind: raise.kind, grade: raise.grade, at_s: raise.at_s.max(now), text };
        let mut next = saved.clone();
        next.next_id += 1;
        next.pending.push(pending.clone());
        save(&next)?;
        *saved = next;
        self.tell(&saved.pending);
        Ok(pending)
    }

    /// Calls off the notification `id`; whether it was waiting.
    pub fn cancel(&self, id: u64, save: impl Fn(&Saved) -> Result<()>) -> Result<bool> {
        let mut saved = lock(&self.saved);
        let Some(i) = saved.pending.iter().position(|p| p.id == id) else { return Ok(false) };
        let mut next = saved.clone();
        next.pending.remove(i);
        save(&next)?;
        *saved = next;
        self.tell(&saved.pending);
        Ok(true)
    }

    /// What an agent session's fact means here, posted for the system (`Ambient`): a usage limit is
    /// a quota-reset notification at its reset time, a turn done one now unless its seat's role
    /// keeps quiet (`notifyDone` off), and a wait on the user one now. None when it means nothing.
    pub fn hear(&self, fact: SessionFact, save: impl Fn(&Saved) -> Result<()>) -> Result<Option<Pending>> {
        let now = self.scheduler.now();
        let (kind, at_s) = match fact {
            SessionFact::Limited { resets_at } => (NoticeKind::QuotaReset, resets_at),
            SessionFact::TurnDone { role_notify: Some(false) } => return Ok(None),
            SessionFact::TurnDone { .. } => (NoticeKind::TaskComplete, now),
            SessionFact::WaitingOnUser => (NoticeKind::Waiting, now),
        };
        self.post(Raise { kind, grade: NoticeGrade::Ambient, at_s, text: None }, save).map(Some)
    }

    /// Waits for the time `at_s` and sends what is due then. One wait per time: another for the
    /// same time answers at once with nothing sent.
    pub async fn wait(&self, at_s: i64, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        if !lock(&self.waiting).insert(at_s) {
            return Ok(Report::default());
        }
        self.scheduler.at(at_s).await;
        lock(&self.waiting).remove(&at_s);
        let due: Vec<Pending> = {
            let mut saved = lock(&self.saved);
            let now = self.scheduler.now();
            let (due, later): (Vec<Pending>, Vec<Pending>) = saved.pending.iter().cloned().partition(|p| p.at_s <= now);
            if due.is_empty() {
                return Ok(Report::default());
            }
            saved.pending = later;
            // The moment is over either way: a failed save leaves only past times, dropped next start.
            let _ = save(&saved);
            self.tell(&saved.pending);
            due
        };
        self.deliver(&due, None, save).await
    }

    /// Sends a test notification to `owner`'s subscriptions, or to every one when None, by the
    /// same road as any other, now. [`TESTS_PER_MINUTE`] at most.
    pub async fn test(&self, owner: Option<&str>, now_ms: u64, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        {
            let mut tests = lock(&self.tests);
            tests.retain(|at| now_ms.saturating_sub(*at) < 60_000);
            if tests.len() >= TESTS_PER_MINUTE {
                return Err("PUSH_BUSY");
            }
            tests.push_back(now_ms);
        }
        let test = Pending { id: 0, kind: NoticeKind::Test, grade: NoticeGrade::Asked, at_s: self.scheduler.now(), text: None };
        self.deliver(&[test], owner, save).await
    }

    /// Lets through what the settings now allow and sends each kind and words once: one that any
    /// of its askers may have goes.
    async fn deliver(&self, due: &[Pending], owner: Option<&str>, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
        let prefs = loom_policy::store().current().notifications;
        let (minute, active) = (local_minute(), (self.user_active)());
        let mut out: Vec<(NoticeKind, Option<&str>)> = Vec::new();
        for p in due.iter().filter(|p| loom_policy::admits(prefs, p.kind, p.grade, minute, active)) {
            let one = (p.kind, p.text.as_deref());
            if !out.contains(&one) {
                out.push(one);
            }
        }
        let mut report = Report::default();
        for (kind, text) in out {
            report += self.send(owner, &payload(kind, text), &save).await?;
        }
        Ok(report)
    }

    async fn send(&self, owner: Option<&str>, payload: &str, save: impl Fn(&Saved) -> Result<()>) -> Result<Report> {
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
