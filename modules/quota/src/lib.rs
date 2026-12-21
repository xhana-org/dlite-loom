//! Keeps each account's last quota answer and decides when to read it again.

use loom_contract::{Account, QuotaError, QuotaSource};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Default cache period before a polled account is read again.
pub const POLL: Duration = Duration::from_secs(120);
/// Small tolerance so a UI timer firing a few ms before the configured minute still triggers a read.
const POLL_JITTER: Duration = Duration::from_secs(5);
/// A window this full is used up: the agent stops until it resets.
const USED_UP_PCT: f32 = 99.5;

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Window {
    pub label: String,
    pub scope: Option<String>,
    pub used_pct: f32,
    pub resets_at: Option<i64>,
    /// Shown in the status bar: the agent's five-hour and weekly windows closest to running out.
    pub summary: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Report {
    /// The account's key: the agent's for its own, `<agent>:<n>` for another.
    pub account: String,
    pub agent: &'static str,
    pub name: &'static str,
    /// The account's number: 0 for the agent's own.
    pub n: u8,
    pub manual: bool,
    pub fetched_at: Option<i64>,
    pub windows: Vec<Window>,
    /// SIGNED_OUT · EXPIRED · REJECTED · FAILED
    pub error: Option<&'static str>,
}

#[derive(Default)]
struct Slot {
    at: Option<Instant>,
    fetched_at: Option<i64>,
    result: Option<Result<Vec<Window>, QuotaError>>,
}

pub struct Meter<S> {
    source: S,
    /// Each account's slot, locked on its own while it is read.
    slots: Mutex<BTreeMap<Account, Arc<Mutex<Slot>>>>,
}

impl<S: Default> Default for Meter<S> {
    fn default() -> Self {
        Self { source: S::default(), slots: Mutex::default() }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl<S: QuotaSource> Meter<S> {
    pub fn new(source: S) -> Self {
        Self { source, slots: Mutex::default() }
    }

    /// The source's accounts in its order, each with its slot; a gone account's slot is dropped.
    fn each(&self) -> Vec<(Account, Arc<Mutex<Slot>>)> {
        let accounts: Vec<Account> = self.source.accounts().into_iter().collect();
        let mut slots = lock(&self.slots);
        slots.retain(|account, _| accounts.contains(account));
        accounts.into_iter().map(|account| (account, slots.entry(account).or_default().clone())).collect()
    }

    /// One account's slot, when the source has that account.
    fn one(&self, key: &str) -> Option<(Account, Arc<Mutex<Slot>>)> {
        let account = Account::from_key(key)?;
        self.each().into_iter().find(|(a, _)| *a == account)
    }

    /// Every account's last answer, reading again each polled account whose answer is older than
    /// the configured active poll period when automatic polling is enabled.
    pub fn snapshot(&self) -> Vec<Report> {
        self.snapshot_with(loom_policy::store().current().usage)
    }

    fn snapshot_with(&self, usage: loom_contract::UsageSettings) -> Vec<Report> {
        let mins = usage.active_poll_minutes.max(2) as u64;
        let max_age = Duration::from_secs(mins * 60).saturating_sub(POLL_JITTER);
        self.each().into_iter().map(|(account, slot)| {
            let mut slot = lock(&slot);
            let manual = self.source.on_request(account.agent);
            if usage.auto_poll && !manual && slot.at.is_none_or(|at| at.elapsed() >= max_age) {
                self.read(account, &mut slot);
            }
            report(account, manual, &slot, now())
        }).collect()
    }

    /// What `xhana quota` prints: a line for each account read so far, with the windows the status
    /// bar shows (its five-hour and weekly ones). Each answer older than `POLL` whose reading has no
    /// cost of its own is read again; the status bar's limits on the user's refreshes do not apply,
    /// and neither does automatic polling being off.
    pub fn for_agents(&self) -> String {
        let now = now();
        self.each().into_iter().filter_map(|(account, slot)| {
            let mut slot = lock(&slot);
            let manual = self.source.on_request(account.agent);
            if !manual && slot.at.is_none_or(|at| at.elapsed() >= POLL) {
                self.read(account, &mut slot);
            }
            slot.result.is_some().then(|| report(account, manual, &slot, now).line(now))
        }).collect::<Vec<_>>().join("\n")
    }

    /// Reads every account now.
    pub fn refresh_all(&self) -> Vec<Report> {
        self.each().into_iter().map(|(account, slot)| {
            let mut slot = lock(&slot);
            self.read(account, &mut slot);
            report(account, self.source.on_request(account.agent), &slot, now())
        }).collect()
    }

    /// Reads one account now, by its key.
    pub fn refresh(&self, key: &str) -> Option<Report> {
        let (account, slot) = self.one(key)?;
        let mut slot = lock(&slot);
        self.read(account, &mut slot);
        Some(report(account, self.source.on_request(account.agent), &slot, now()))
    }

    /// When the account `key` can work again, read now: the latest reset of its windows that are
    /// used up. None when none is used up, or the agent does not say when one resets.
    pub fn exhausted_until(&self, key: &str) -> Option<i64> {
        let report = self.refresh(key)?;
        let now = now();
        report.windows.iter()
            .filter(|w| w.used_pct >= USED_UP_PCT)
            .filter_map(|w| w.resets_at.filter(|&at| at > now))
            .max()
    }

    fn read(&self, account: Account, slot: &mut Slot) {
        let windows = self.source.fetch(account, loom_policy::store().runtime(account.agent.key())).map(|windows| windows.into_iter().map(|w| Window {
            label: w.label.as_ref().to_owned(),
            scope: w.scope.as_ref().map(|scope| scope.as_ref().to_owned()),
            used_pct: w.used_pct,
            resets_at: w.resets_at,
            summary: false,
        }).collect());
        *slot = Slot { at: Some(Instant::now()), fetched_at: Some(now()), result: Some(windows) };
    }
}

fn report(account: Account, manual: bool, slot: &Slot, now: i64) -> Report {
    let agent = account.agent;
    let (windows, error) = match &slot.result {
        Some(Ok(windows)) => (summarize(windows.iter().map(|w| current(w, now)).collect()), None),
        Some(Err(error)) => (Vec::new(), Some(error_key(*error))),
        None => (Vec::new(), None),
    };
    Report { account: account.to_string(), agent: agent.key(), name: agent.name(), n: account.n, manual, fetched_at: slot.fetched_at, windows, error }
}

impl Report {
    /// `claude: five_hour 40% (resets in 3h 20m), seven_day 12% (resets in 2d 3h)`, or its error;
    /// another account by its key (`claude:1: …`).
    fn line(&self, now: i64) -> String {
        if let Some(error) = self.error {
            return format!("{}: {error}", self.account);
        }
        let windows: Vec<String> = self.windows.iter().filter(|w| w.summary).map(|w| {
            let scope = w.scope.as_ref().map(|s| format!(" ({s})")).unwrap_or_default();
            let resets = w.resets_at.map(|at| format!(" (resets in {})", span(at - now))).unwrap_or_default();
            format!("{}{scope} {}%{resets}", w.label, w.used_pct.round())
        }).collect();
        format!("{}: {}", self.account, windows.join(", "))
    }
}

/// Seconds ahead as `2d 3h`, `3h 20m` or `20m`.
fn span(secs: i64) -> String {
    let (d, h, m) = (secs / 86_400, secs % 86_400 / 3_600, (secs % 3_600 + 59) / 60);
    match (d, h) {
        (0, 0) => format!("{m}m"),
        (0, _) => format!("{h}h {m}m"),
        _ => format!("{d}d {h}h"),
    }
}

/// A window whose reset time has passed since it was read starts over at zero.
fn current(window: &Window, now: i64) -> Window {
    match window.resets_at {
        Some(at) if at <= now => Window { used_pct: 0.0, resets_at: None, ..window.clone() },
        _ => window.clone(),
    }
}

/// Marks one five-hour and one weekly window, the most used of each, for the status bar; an agent
/// whose windows have other spans shows its first two.
fn summarize(mut windows: Vec<Window>) -> Vec<Window> {
    for span in ["five_hour", "seven_day"] {
        let most = windows.iter().enumerate().rev()
            .filter(|(_, w)| w.label == span)
            .max_by(|a, b| a.1.used_pct.total_cmp(&b.1.used_pct))
            .map(|(i, _)| i);
        if let Some(i) = most {
            windows[i].summary = true;
        }
    }
    if !windows.iter().any(|w| w.summary) {
        windows.iter_mut().take(2).for_each(|w| w.summary = true);
    }
    windows
}

fn error_key(error: QuotaError) -> &'static str {
    match error {
        QuotaError::SignedOut => "SIGNED_OUT",
        QuotaError::Expired => "EXPIRED",
        QuotaError::Rejected => "REJECTED",
        QuotaError::Failed => "FAILED",
    }
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use loom_contract::{Agent, QuotaWindow};
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Each agent's own account, and with `more` a second Claude one.
    fn accounts(more: bool) -> Vec<Account> {
        let second = more.then_some(Account { agent: Agent::Claude, n: 1 });
        Agent::ALL.into_iter().map(Account::own).chain(second).collect()
    }

    #[derive(Default)]
    struct Fake(AtomicUsize, std::sync::atomic::AtomicBool);

    impl QuotaSource for Fake {
        fn on_request(&self, agent: Agent) -> bool {
            agent == Agent::Antigravity
        }
        type Label = &'static str;
        type Windows = Vec<QuotaWindow<&'static str>>;
        type Accounts = Vec<Account>;
        fn accounts(&self) -> Vec<Account> {
            accounts(self.1.load(Ordering::SeqCst))
        }
        fn fetch(&self, account: Account, _: loom_contract::Runtime) -> Result<Self::Windows, QuotaError> {
            self.0.fetch_add(1, Ordering::SeqCst);
            if account.n == 1 {
                return Ok(vec![QuotaWindow { label: "five_hour", scope: None, used_pct: 10.0, resets_at: None }]);
            }
            match account.agent {
                Agent::Claude => Ok(vec![
                    QuotaWindow { label: "five_hour", scope: None, used_pct: 40.0, resets_at: Some(i64::MAX) },
                    QuotaWindow { label: "seven_day", scope: None, used_pct: 90.0, resets_at: Some(1) },
                ]),
                Agent::Codex => Err(QuotaError::Expired),
                Agent::Antigravity => Ok(vec![
                    QuotaWindow { label: "five_hour", scope: Some("Gemini"), used_pct: 5.0, resets_at: None },
                    QuotaWindow { label: "seven_day", scope: Some("Gemini"), used_pct: 30.0, resets_at: None },
                    QuotaWindow { label: "five_hour", scope: Some("Claude"), used_pct: 50.0, resets_at: None },
                    QuotaWindow { label: "seven_day", scope: Some("Claude"), used_pct: 30.0, resets_at: None },
                ]),
            }
        }
    }

    #[test]
    fn polls_claude_and_codex_once_per_period_and_never_antigravity() {
        let meter = Meter::<Fake>::default();
        let first = meter.snapshot();
        meter.snapshot();
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2);
        assert_eq!(first[0].windows[0].used_pct, 40.0);
        assert_eq!(first[1].error, Some("EXPIRED"));
        assert_eq!((first[2].manual, first[2].fetched_at, first[2].windows.len()), (true, None, 0));
    }

    #[test]
    fn a_passed_reset_reads_as_zero() {
        let meter = Meter::<Fake>::default();
        let claude = &meter.snapshot()[0];
        let weekly = &claude.windows[1];
        assert_eq!((weekly.label.as_str(), weekly.used_pct, weekly.resets_at), ("seven_day", 0.0, None));
    }

    #[test]
    fn the_bar_gets_the_most_used_five_hour_and_weekly_window() {
        let meter = Meter::<Fake>::default();
        let report = meter.refresh("antigravity").unwrap();
        let summary: Vec<_> = report.windows.iter().filter(|w| w.summary)
            .map(|w| (w.label.as_str(), w.scope.as_deref())).collect();
        assert_eq!(summary, [("seven_day", Some("Gemini")), ("five_hour", Some("Claude"))]);
        let fallback = summarize(vec![Window { label: "60m".into(), scope: None, used_pct: 1.0, resets_at: None, summary: false }]);
        assert!(fallback[0].summary);
    }

    #[test]
    fn agents_read_a_line_each_with_no_cost_and_skip_a_fresh_answer() {
        let meter = Meter::new(Fake::default());
        let lines = meter.for_agents();
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2, "the agent read only on request is not read");
        let claude = lines.lines().find(|l| l.starts_with("claude:")).unwrap();
        assert!(claude.starts_with("claude: five_hour 40% (resets in ") && claude.ends_with(", seven_day 0%"), "a window past its reset starts over: {claude}");
        assert!(lines.lines().any(|l| l == "codex: EXPIRED"));
        assert!(!lines.contains("antigravity"), "never read, so nothing to say");
        meter.for_agents();
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2, "a fresh answer is not read again");
        assert_eq!((span(59), span(3_600 * 3 + 1_200), span(86_400 * 2 + 3_600 * 3)), ("1m".into(), "3h 20m".into(), "2d 3h".into()));
    }

    #[test]
    fn refresh_reads_one_agent_by_key() {
        let meter = Meter::<Fake>::default();
        let report = meter.refresh("antigravity").unwrap();
        assert_eq!(report.windows[0].scope.as_deref(), Some("Gemini"));
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        assert!(meter.refresh("gemini").is_none());
    }

    #[test]
    fn refresh_all_reads_every_agent() {
        let meter = Meter::<Fake>::default();
        let reports = meter.refresh_all();
        assert_eq!(reports.len(), Agent::ALL.len());
        assert_eq!(meter.source.0.load(Ordering::SeqCst), Agent::ALL.len());
        assert_eq!(reports[2].windows.len(), 4);
    }

    #[test]
    fn each_account_is_read_and_reported_on_its_own() {
        let meter = Meter::<Fake>::default();
        meter.source.1.store(true, Ordering::SeqCst);
        let reports = meter.refresh_all();
        let second = reports.iter().find(|r| r.account == "claude:1").unwrap();
        assert_eq!((second.agent, second.n, second.windows[0].used_pct), ("claude", 1, 10.0));
        assert_eq!(reports.iter().find(|r| r.account == "claude").unwrap().n, 0);
        assert!(meter.for_agents().lines().any(|l| l.starts_with("claude:1: five_hour 10%")));
        assert_eq!(meter.refresh("claude:1").unwrap().account, "claude:1");
        // An account the source no longer has is gone from the reports, and cannot be read by key.
        meter.source.1.store(false, Ordering::SeqCst);
        assert!(meter.snapshot().iter().all(|r| r.account != "claude:1"));
        assert!(meter.refresh("claude:1").is_none());
    }

    #[test]
    fn snapshot_skips_fetch_when_auto_poll_is_off() {
        let meter = Meter::<Fake>::default();
        let off = loom_contract::UsageSettings {
            show_used: false,
            auto_poll: false,
            active_poll_minutes: 2,
            idle_poll_minutes: 20,
        };
        let reports = meter.snapshot_with(off);
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 0);
        assert!(reports.iter().all(|r| r.fetched_at.is_none() && r.windows.is_empty()));
        // Manual refresh still works when auto_poll is off.
        let manual = meter.refresh("claude").unwrap();
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        assert!(!manual.windows.is_empty());
        // Cached value is still returned by snapshot without fetching again.
        let cached = meter.snapshot_with(off);
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        assert!(!cached[0].windows.is_empty());
    }

    #[test]
    fn an_agent_is_held_until_its_latest_used_up_window_resets() {
        struct Spent(i64);
        impl QuotaSource for Spent {
            type Label = &'static str;
            type Windows = Vec<QuotaWindow<&'static str>>;
            type Accounts = Vec<Account>;
            fn accounts(&self) -> Vec<Account> {
                accounts(false)
            }
            fn fetch(&self, account: Account, _: loom_contract::Runtime) -> Result<Self::Windows, QuotaError> {
                let at = self.0;
                Ok(match account.agent {
                    Agent::Codex => vec![
                        QuotaWindow { label: "five_hour", scope: None, used_pct: 100.0, resets_at: Some(at + 600) },
                        QuotaWindow { label: "seven_day", scope: None, used_pct: 100.0, resets_at: Some(at + 7200) },
                        QuotaWindow { label: "other", scope: None, used_pct: 40.0, resets_at: Some(at + 99_999) },
                    ],
                    // Used up, but the reset is past or unknown: not held.
                    Agent::Claude => vec![
                        QuotaWindow { label: "five_hour", scope: None, used_pct: 100.0, resets_at: Some(1) },
                        QuotaWindow { label: "seven_day", scope: None, used_pct: 100.0, resets_at: None },
                    ],
                    Agent::Antigravity => vec![QuotaWindow { label: "five_hour", scope: None, used_pct: 80.0, resets_at: Some(at + 60) }],
                })
            }
            fn on_request(&self, _: Agent) -> bool {
                false
            }
        }
        let now = now();
        let meter = Meter::new(Spent(now));
        assert_eq!(meter.exhausted_until("codex"), Some(now + 7200));
        assert_eq!(meter.exhausted_until("claude"), None);
        assert_eq!(meter.exhausted_until("antigravity"), None);
        assert_eq!(meter.exhausted_until("nobody"), None);
    }
}
