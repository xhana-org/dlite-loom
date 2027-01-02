//! Keeps each account's last quota answer and decides when to read it again.

use loom_contract::{Account, QuotaError, QuotaSource};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Default cache period before a polled account is read again.
pub const POLL: Duration = Duration::from_secs(120);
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

impl Slot {
    fn older(&self, age: Duration) -> bool {
        self.at.is_none_or(|at| at.elapsed() >= age)
    }
}

pub struct Meter<S> {
    source: S,
    /// Each account's slot by its key, locked on its own while it is read.
    slots: Mutex<BTreeMap<String, Arc<Mutex<Slot>>>>,
    /// Hears each time an account was read or dropped.
    changed: OnceLock<Box<dyn Fn() + Send + Sync>>,
}

impl<S: Default> Default for Meter<S> {
    fn default() -> Self {
        Self { source: S::default(), slots: Mutex::default(), changed: OnceLock::new() }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

impl<S: QuotaSource> Meter<S> {
    pub fn new(source: S) -> Self {
        Self { source, slots: Mutex::default(), changed: OnceLock::new() }
    }

    /// Calls `changed` each time an account was read or dropped, on the thread that did: it only passes the word on.
    pub fn watch(&self, changed: impl Fn() + Send + Sync + 'static) {
        let _ = self.changed.set(Box::new(changed));
    }

    fn tell(&self) {
        if let Some(changed) = self.changed.get() {
            changed();
        }
    }

    /// Account `account`'s last answer, read again first when `due` says so of its slot and whether
    /// it is read only on request.
    fn one(&self, account: Account<&str>, due: impl Fn(bool, &Slot) -> bool) -> Report {
        let key = account.to_string();
        let slot = lock(&self.slots).entry(key.clone()).or_default().clone();
        let mut slot = lock(&slot);
        let manual = self.source.on_request(account.agent);
        if due(manual, &slot) {
            self.read(account, &mut slot);
            self.tell();
        }
        report(key, manual, &slot, now())
    }

    /// Each account's, those that turned out to have no quota left out.
    fn each(&self, accounts: Vec<Account<String>>, due: impl Fn(bool, &Slot) -> bool) -> Vec<Report> {
        accounts.iter().map(|a| self.one(Account { agent: &a.agent, n: a.n }, &due)).filter(|r| !r.nothing()).collect()
    }

    /// Read due accounts and return the earliest next check. A user returning or settings
    /// changing can wake the host sooner. Manual and agent reads share these timestamps.
    pub fn poll(&self, accounts: Vec<Account<String>>, active: bool) -> Duration {
        self.poll_with(accounts, active, loom_policy::store().current().usage)
    }

    fn poll_with(&self, accounts: Vec<Account<String>>, active: bool, usage: loom_contract::UsageSettings) -> Duration {
        if !usage.auto_poll { return Duration::MAX; }
        let minutes = if active { usage.active_poll_minutes } else { usage.idle_poll_minutes };
        let period = Duration::from_secs(minutes.max(2) as u64 * 60);
        let mut next = period;
        for account in accounts {
            if self.source.on_request(&account.agent) { continue; }
            let slot = lock(&self.slots).entry(account.to_string()).or_default().clone();
            let mut slot = lock(&slot);
            if slot.older(period) {
                self.read(Account { agent: &account.agent, n: account.n }, &mut slot);
                self.tell();
            }
            if let Some(at) = slot.at {
                next = next.min(period.saturating_sub(at.elapsed()));
            }
        }
        next
    }

    /// What `xhana quota` prints: a line for each of `accounts` read so far, with the windows the
    /// status bar shows (its five-hour and weekly ones). Each answer older than `POLL` whose reading
    /// has no cost of its own is read again; the status bar's limits on the user's refreshes do not
    /// apply, and neither does automatic polling being off.
    pub fn for_agents(&self, accounts: Vec<Account<String>>) -> String {
        let read = self.each(accounts, |manual, slot| !manual && slot.older(POLL));
        read.iter().filter(|r| r.fetched_at.is_some()).map(|r| r.line(now())).collect::<Vec<_>>().join("\n")
    }

    /// The last answer of each of `accounts`, reading none.
    pub fn last(&self, accounts: Vec<Account<String>>) -> Vec<Report> {
        self.each(accounts, |_, _| false)
    }

    /// Reads each of `accounts` now.
    pub fn refresh_all(&self, accounts: Vec<Account<String>>) -> Vec<Report> {
        self.each(accounts, |_, _| true)
    }

    /// Reads one account now, by its key: any there is, whether its agent is on or off.
    pub fn refresh(&self, key: &str) -> Option<Report> {
        Some(self.one(Account::from_key(key)?, |_, _| true))
    }

    /// Drops what was read of account `key`: it is gone, and a new one may take its number.
    pub fn forget(&self, key: &str) {
        lock(&self.slots).remove(key);
        self.tell();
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

    fn read(&self, account: Account<&str>, slot: &mut Slot) {
        let windows = self.source.fetch(account).map(|windows| windows.into_iter().map(|w| Window {
            label: w.label.as_ref().to_owned(),
            scope: w.scope.as_ref().map(|scope| scope.as_ref().to_owned()),
            used_pct: w.used_pct,
            resets_at: w.resets_at,
            summary: false,
        }).collect());
        *slot = Slot { at: Some(Instant::now()), fetched_at: Some(now()), result: Some(windows) };
    }
}

fn report(account: String, manual: bool, slot: &Slot, now: i64) -> Report {
    let (windows, error) = match &slot.result {
        Some(Ok(windows)) => (summarize(windows.iter().map(|w| current(w, now)).collect()), None),
        Some(Err(error)) => (Vec::new(), Some(error_key(*error))),
        None => (Vec::new(), None),
    };
    Report { account, manual, fetched_at: slot.fetched_at, windows, error }
}

impl Report {
    /// It was read, and the account has no quota to tell of.
    fn nothing(&self) -> bool {
        self.fetched_at.is_some() && self.error.is_none() && self.windows.is_empty()
    }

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
    use loom_contract::QuotaWindow;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// Each agent's own account.
    fn own() -> Vec<Account<String>> {
        ["claude", "codex", "antigravity"].map(|agent| Account { agent: agent.into(), n: 0 }).into()
    }

    /// Those, and a second Claude one.
    fn more() -> Vec<Account<String>> {
        own().into_iter().chain([Account { agent: "claude".into(), n: 1 }]).collect()
    }

    #[derive(Default)]
    struct Fake(AtomicUsize);

    impl QuotaSource for Fake {
        fn on_request(&self, agent: &str) -> bool {
            agent == "antigravity"
        }
        type Label = &'static str;
        type Windows = Vec<QuotaWindow<&'static str>>;
        fn fetch(&self, account: Account<&str>) -> Result<Self::Windows, QuotaError> {
            self.0.fetch_add(1, Ordering::SeqCst);
            if account.n == 1 {
                return Ok(vec![QuotaWindow { label: "five_hour", scope: None, used_pct: 10.0, resets_at: None }]);
            }
            match account.agent {
                "claude" => Ok(vec![
                    QuotaWindow { label: "five_hour", scope: None, used_pct: 40.0, resets_at: Some(i64::MAX) },
                    QuotaWindow { label: "seven_day", scope: None, used_pct: 90.0, resets_at: Some(1) },
                ]),
                "codex" => Err(QuotaError::Expired),
                _ => Ok(vec![
                    QuotaWindow { label: "five_hour", scope: Some("Gemini"), used_pct: 5.0, resets_at: None },
                    QuotaWindow { label: "seven_day", scope: Some("Gemini"), used_pct: 30.0, resets_at: None },
                    QuotaWindow { label: "five_hour", scope: Some("Claude"), used_pct: 50.0, resets_at: None },
                    QuotaWindow { label: "seven_day", scope: Some("Claude"), used_pct: 30.0, resets_at: None },
                ]),
            }
        }
    }

    #[test]
    fn returning_to_any_screen_uses_the_active_period_without_duplicate_fetches() {
        let meter = Meter::<Fake>::default();
        let usage = loom_contract::UsageSettings { show_used: false, auto_poll: true, active_poll_minutes: 2, idle_poll_minutes: 20 };
        let idle = meter.poll_with(own(), false, usage);
        assert!(idle > Duration::from_secs(1190));
        for slot in lock(&meter.slots).values() {
            lock(slot).at = Some(Instant::now() - Duration::from_secs(121));
        }
        meter.poll_with(own(), false, usage);
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2);
        let active = meter.poll_with(own(), true, usage);
        assert!(active <= Duration::from_secs(120));
        meter.poll_with(own(), true, usage);
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 4);
    }

    #[test]
    fn polls_claude_and_codex_once_per_period_and_never_antigravity() {
        let meter = Meter::<Fake>::default();
        meter.poll(own(), true);
        let first = meter.last(own());
        meter.poll(own(), true);
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2);
        assert_eq!(first[0].windows[0].used_pct, 40.0);
        assert_eq!(first[1].error, Some("EXPIRED"));
        assert_eq!((first[2].manual, first[2].fetched_at, first[2].windows.len()), (true, None, 0));
    }

    #[test]
    fn a_passed_reset_reads_as_zero() {
        let meter = Meter::<Fake>::default();
        meter.poll(own(), true);
        let claude = &meter.last(own())[0];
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
        let lines = meter.for_agents(own());
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2, "the agent read only on request is not read");
        let claude = lines.lines().find(|l| l.starts_with("claude:")).unwrap();
        assert!(claude.starts_with("claude: five_hour 40% (resets in ") && claude.ends_with(", seven_day 0%"), "a window past its reset starts over: {claude}");
        assert!(lines.lines().any(|l| l == "codex: EXPIRED"));
        assert!(!lines.contains("antigravity"), "never read, so nothing to say");
        meter.for_agents(own());
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2, "a fresh answer is not read again");
        assert_eq!((span(59), span(3_600 * 3 + 1_200), span(86_400 * 2 + 3_600 * 3)), ("1m".into(), "3h 20m".into(), "2d 3h".into()));
    }

    #[test]
    fn refresh_reads_one_agent_by_key() {
        let meter = Meter::<Fake>::default();
        let report = meter.refresh("antigravity").unwrap();
        assert_eq!(report.windows[0].scope.as_deref(), Some("Gemini"));
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        assert!(meter.refresh(":1").is_none());
    }

    #[test]
    fn tells_of_each_read_and_the_last_answers_take_none() {
        let (meter, told) = (Meter::<Fake>::default(), Arc::new(AtomicUsize::new(0)));
        let count = told.clone();
        meter.watch(move || { count.fetch_add(1, Ordering::SeqCst); });
        assert!(meter.last(own()).iter().all(|r| r.fetched_at.is_none()));
        assert_eq!((meter.source.0.load(Ordering::SeqCst), told.load(Ordering::SeqCst)), (0, 0));
        meter.poll(own(), true);
        meter.poll(own(), true);
        assert_eq!(told.load(Ordering::SeqCst), 2, "the two read, once");
        assert_eq!(meter.last(own())[0].windows[0].used_pct, 40.0);
        meter.forget("claude");
        assert_eq!(told.load(Ordering::SeqCst), 3);
    }

    /// Agents that tell their own usage, and none for an account that has no quota (an API key's).
    #[test]
    fn an_account_with_no_quota_to_tell_of_is_left_out_once_read() {
        struct Told;
        impl QuotaSource for Told {
            type Label = &'static str;
            type Windows = Vec<QuotaWindow<&'static str>>;
            fn fetch(&self, account: Account<&str>) -> Result<Self::Windows, QuotaError> {
                match account.agent {
                    "keyed" => Ok(Vec::new()),
                    "out" => Err(QuotaError::SignedOut),
                    _ => Ok(vec![QuotaWindow { label: "five_hour", scope: None, used_pct: 40.0, resets_at: None }]),
                }
            }
        }
        let meter = Meter::new(Told);
        let all = || ["newcomer", "keyed", "out"].map(|agent| Account { agent: agent.to_owned(), n: 0 }).to_vec();
        let shown = |reports: Vec<Report>| reports.into_iter().map(|r| r.account).collect::<Vec<_>>();
        assert_eq!(shown(meter.last(all())), ["newcomer", "keyed", "out"], "not read yet");
        assert_eq!(meter.for_agents(all()), "newcomer: five_hour 40%\nout: SIGNED_OUT");
        assert_eq!(shown(meter.last(all())), ["newcomer", "out"]);
        assert_eq!(shown(meter.refresh_all(all())), ["newcomer", "out"]);
        assert_eq!(meter.exhausted_until("keyed"), None);
    }

    #[test]
    fn refresh_all_reads_every_agent() {
        let meter = Meter::<Fake>::default();
        let reports = meter.refresh_all(own());
        assert_eq!(reports.len(), 3);
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 3);
        assert_eq!(reports[2].windows.len(), 4);
    }

    #[test]
    fn each_account_is_read_and_reported_on_its_own() {
        let meter = Meter::<Fake>::default();
        let reports = meter.refresh_all(more());
        assert_eq!(reports.iter().map(|r| (r.account.as_str(), r.windows.first().map(|w| w.used_pct))).collect::<Vec<_>>(),
            [("claude", Some(40.0)), ("codex", None), ("antigravity", Some(5.0)), ("claude:1", Some(10.0))]);
        assert!(meter.for_agents(more()).lines().any(|l| l.starts_with("claude:1: five_hour 10%")));
        assert_eq!(meter.refresh("claude:1").unwrap().account, "claude:1");
    }

    #[test]
    fn only_the_accounts_asked_for_are_listed_and_read_but_any_one_can_be_read_by_key() {
        let meter = Meter::<Fake>::default();
        // Claude is off: not in the list, so neither shown nor polled.
        let on: Vec<_> = own().into_iter().filter(|a| a.agent == "codex").collect();
        meter.poll(on.clone(), true);
        assert_eq!(meter.last(on.clone()).len(), 1);
        assert_eq!(meter.for_agents(on), "codex: EXPIRED");
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        // A session on it asks by its own account (`xhana resume`, a relay): read all the same.
        assert_eq!(meter.refresh("claude").unwrap().windows[0].used_pct, 40.0);
        assert_eq!(meter.exhausted_until("claude"), None);
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 3);
    }

    #[test]
    fn a_new_account_with_a_removed_ones_number_starts_unread() {
        let meter = Meter::<Fake>::default();
        let off = loom_contract::UsageSettings { show_used: false, auto_poll: false, active_poll_minutes: 2, idle_poll_minutes: 20 };
        meter.refresh("claude:1").unwrap();
        meter.forget("claude:1");
        meter.poll_with(more(), true, off);
        let again = meter.last(more()).pop().unwrap();
        assert_eq!((again.account.as_str(), again.fetched_at, again.windows.len()), ("claude:1", None, 0));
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
        meter.poll_with(own(), true, off);
        let reports = meter.last(own());
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 0);
        assert!(reports.iter().all(|r| r.fetched_at.is_none() && r.windows.is_empty()));
        // Manual refresh still works when auto_poll is off.
        let manual = meter.refresh("claude").unwrap();
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        assert!(!manual.windows.is_empty());
        // Cached value is still returned by snapshot without fetching again.
        meter.poll_with(own(), true, off);
        let cached = meter.last(own());
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        assert!(!cached[0].windows.is_empty());
    }

    #[test]
    fn an_agent_is_held_until_its_latest_used_up_window_resets() {
        struct Spent(i64);
        impl QuotaSource for Spent {
            type Label = &'static str;
            type Windows = Vec<QuotaWindow<&'static str>>;
            fn fetch(&self, account: Account<&str>) -> Result<Self::Windows, QuotaError> {
                let at = self.0;
                Ok(match account.agent {
                    "codex" => vec![
                        QuotaWindow { label: "five_hour", scope: None, used_pct: 100.0, resets_at: Some(at + 600) },
                        QuotaWindow { label: "seven_day", scope: None, used_pct: 100.0, resets_at: Some(at + 7200) },
                        QuotaWindow { label: "other", scope: None, used_pct: 40.0, resets_at: Some(at + 99_999) },
                    ],
                    // Used up, but the reset is past or unknown: not held.
                    "claude" => vec![
                        QuotaWindow { label: "five_hour", scope: None, used_pct: 100.0, resets_at: Some(1) },
                        QuotaWindow { label: "seven_day", scope: None, used_pct: 100.0, resets_at: None },
                    ],
                    _ => vec![QuotaWindow { label: "five_hour", scope: None, used_pct: 80.0, resets_at: Some(at + 60) }],
                })
            }
            fn on_request(&self, _: &str) -> bool {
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
