//! Keeps each agent's last quota answer and decides when to read it again.

use loom_contract::{Agent, QuotaError, QuotaSource};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Default cache period before a polled agent is read again.
pub const POLL: Duration = Duration::from_secs(120);
/// Small tolerance so a UI timer firing a few ms before the configured minute still triggers a read.
const POLL_JITTER: Duration = Duration::from_secs(5);
const COUNT: usize = Agent::ALL.len();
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
    pub agent: &'static str,
    pub name: &'static str,
    pub manual: bool,
    pub fetched_at: Option<i64>,
    pub windows: Vec<Window>,
    /// SIGNED_OUT · EXPIRED · REJECTED · FAILED
    pub error: Option<&'static str>,
}

/// One window as an agent reads it from `xhana quota`; an agent whose read failed has only its error.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct AgentWindow {
    pub agent: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub used: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resets_in: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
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
    slots: [Mutex<Slot>; COUNT],
}

impl<S: Default> Default for Meter<S> {
    fn default() -> Self {
        Self { source: S::default(), slots: Default::default() }
    }
}

impl<S: QuotaSource> Meter<S> {
    pub fn new(source: S) -> Self {
        Self { source, slots: Default::default() }
    }

    /// Every agent's last answer, reading again each polled agent whose answer is older than the
    /// configured active poll period when automatic polling is enabled.
    pub fn snapshot(&self) -> Vec<Report> {
        self.snapshot_with(loom_policy::store().current().usage)
    }

    fn snapshot_with(&self, usage: loom_contract::UsageSettings) -> Vec<Report> {
        let mins = usage.active_poll_minutes.max(2) as u64;
        let max_age = Duration::from_secs(mins * 60).saturating_sub(POLL_JITTER);
        Agent::ALL.iter().zip(&self.slots).map(|(&agent, slot)| {
            let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
            let manual = self.source.on_request(agent);
            if usage.auto_poll && !manual && slot.at.is_none_or(|at| at.elapsed() >= max_age) {
                self.read(agent, &mut slot);
            }
            report(agent, manual, &slot, now())
        }).collect()
    }

    /// What an agent asking sees: every window of each agent read so far, reading again each one
    /// whose answer is older than `POLL` and has no cost of its own. The status bar's limits on
    /// the user's refreshes do not apply, and neither does automatic polling being off.
    pub fn for_agents(&self) -> Vec<AgentWindow> {
        let now = now();
        Agent::ALL.iter().zip(&self.slots).flat_map(|(&agent, slot)| {
            let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
            if !self.source.on_request(agent) && slot.at.is_none_or(|at| at.elapsed() >= POLL) {
                self.read(agent, &mut slot);
            }
            agent_windows(agent, &slot, now)
        }).collect()
    }

    /// Reads every agent now.
    pub fn refresh_all(&self) -> Vec<Report> {
        Agent::ALL.iter().zip(&self.slots).map(|(&agent, slot)| {
            let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
            self.read(agent, &mut slot);
            report(agent, self.source.on_request(agent), &slot, now())
        }).collect()
    }

    /// Reads one agent now, by its key.
    pub fn refresh(&self, key: &str) -> Option<Report> {
        let agent = Agent::from_key(key)?;
        let index = Agent::ALL.iter().position(|&a| a == agent)?;
        let mut slot = self.slots[index].lock().unwrap_or_else(|e| e.into_inner());
        self.read(agent, &mut slot);
        Some(report(agent, self.source.on_request(agent), &slot, now()))
    }

    /// When the agent `key` can work again, read now: the latest reset of its windows that are
    /// used up. None when none is used up, or the agent does not say when one resets.
    pub fn exhausted_until(&self, key: &str) -> Option<i64> {
        let report = self.refresh(key)?;
        let now = now();
        report.windows.iter()
            .filter(|w| w.used_pct >= USED_UP_PCT)
            .filter_map(|w| w.resets_at.filter(|&at| at > now))
            .max()
    }

    fn read(&self, agent: Agent, slot: &mut Slot) {
        let windows = self.source.fetch(agent, loom_policy::store().runtime(agent.key())).map(|windows| windows.into_iter().map(|w| Window {
            label: w.label.as_ref().to_owned(),
            scope: w.scope.as_ref().map(|scope| scope.as_ref().to_owned()),
            used_pct: w.used_pct,
            resets_at: w.resets_at,
            summary: false,
        }).collect());
        *slot = Slot { at: Some(Instant::now()), fetched_at: Some(now()), result: Some(windows) };
    }
}

fn report(agent: Agent, manual: bool, slot: &Slot, now: i64) -> Report {
    let (windows, error) = match &slot.result {
        Some(Ok(windows)) => (summarize(windows.iter().map(|w| current(w, now)).collect()), None),
        Some(Err(error)) => (Vec::new(), Some(error_key(*error))),
        None => (Vec::new(), None),
    };
    Report { agent: agent.key(), name: agent.name(), manual, fetched_at: slot.fetched_at, windows, error }
}

fn agent_windows(agent: Agent, slot: &Slot, now: i64) -> Vec<AgentWindow> {
    let line = |window: Option<String>, used: Option<String>, resets_in: Option<String>, error| AgentWindow { agent: agent.key(), window, used, resets_in, error };
    match &slot.result {
        Some(Ok(windows)) => windows.iter().map(|w| current(w, now)).map(|w| line(
            Some(w.scope.as_ref().map_or_else(|| w.label.clone(), |scope| format!("{} ({scope})", w.label))),
            Some(format!("{}%", w.used_pct.round())),
            w.resets_at.map(|at| span(at - now)),
            None,
        )).collect(),
        Some(Err(error)) => vec![line(None, None, None, Some(error_key(*error)))],
        None => Vec::new(),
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

    #[derive(Default)]
    struct Fake(AtomicUsize);

    impl QuotaSource for Fake {
        fn on_request(&self, agent: Agent) -> bool {
            agent == Agent::Antigravity
        }
        type Label = &'static str;
        type Windows = Vec<QuotaWindow<&'static str>>;
        fn fetch(&self, agent: Agent, _: loom_contract::Runtime) -> Result<Self::Windows, QuotaError> {
            self.0.fetch_add(1, Ordering::SeqCst);
            match agent {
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
    fn agents_read_each_window_with_no_cost_and_skip_a_fresh_answer() {
        let meter = Meter::new(Fake::default());
        let lines = meter.for_agents();
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 2, "the agent read only on request is not read");
        assert_eq!(lines.iter().filter(|l| l.agent == "claude").map(|l| (l.window.as_deref(), l.used.as_deref())).collect::<Vec<_>>(),
            [(Some("five_hour"), Some("40%")), (Some("seven_day"), Some("0%"))], "a window past its reset starts over");
        assert!(lines.iter().any(|l| l.agent == "codex" && l.error == Some("EXPIRED")));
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
            fn fetch(&self, agent: Agent, _: loom_contract::Runtime) -> Result<Self::Windows, QuotaError> {
                let at = self.0;
                Ok(match agent {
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
