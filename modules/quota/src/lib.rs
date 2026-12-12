//! Keeps each agent's last quota answer and decides when to read it again.

use loom_contract::{Agent, QuotaError, QuotaSource};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// Claude and Codex are read again once their last answer is this old. Antigravity is read only
/// on request, because each `agy /usage` refreshes the quota on Google's side.
pub const POLL: Duration = Duration::from_secs(300);
const AGENTS: [Agent; 3] = [Agent::Claude, Agent::Codex, Agent::Antigravity];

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
    slots: [Mutex<Slot>; 3],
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

    /// Every agent's last answer, reading Claude and Codex again when theirs is older than POLL.
    pub fn snapshot(&self) -> Vec<Report> {
        AGENTS.iter().zip(&self.slots).map(|(&agent, slot)| {
            let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
            if agent != Agent::Antigravity && slot.at.is_none_or(|at| at.elapsed() >= POLL) {
                self.read(agent, &mut slot);
            }
            report(agent, &slot, now())
        }).collect()
    }

    /// Reads one agent now, by its key (`claude`, `codex`, `antigravity`).
    pub fn refresh(&self, key: &str) -> Option<Report> {
        let index = AGENTS.iter().position(|&agent| name(agent) == key)?;
        let mut slot = self.slots[index].lock().unwrap_or_else(|e| e.into_inner());
        self.read(AGENTS[index], &mut slot);
        Some(report(AGENTS[index], &slot, now()))
    }

    fn read(&self, agent: Agent, slot: &mut Slot) {
        let windows = self.source.fetch(agent).map(|windows| windows.into_iter().map(|w| Window {
            label: w.label.as_ref().to_owned(),
            scope: w.scope.as_ref().map(|scope| scope.as_ref().to_owned()),
            used_pct: w.used_pct,
            resets_at: w.resets_at,
            summary: false,
        }).collect());
        *slot = Slot { at: Some(Instant::now()), fetched_at: Some(now()), result: Some(windows) };
    }
}

fn report(agent: Agent, slot: &Slot, now: i64) -> Report {
    let (windows, error) = match &slot.result {
        Some(Ok(windows)) => (summarize(windows.iter().map(|w| current(w, now)).collect()), None),
        Some(Err(error)) => (Vec::new(), Some(error_key(*error))),
        None => (Vec::new(), None),
    };
    Report { agent: name(agent), manual: agent == Agent::Antigravity, fetched_at: slot.fetched_at, windows, error }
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

fn name(agent: Agent) -> &'static str {
    match agent {
        Agent::Claude => "claude",
        Agent::Codex => "codex",
        Agent::Antigravity => "antigravity",
    }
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
        type Label = &'static str;
        type Windows = Vec<QuotaWindow<&'static str>>;
        fn fetch(&self, agent: Agent) -> Result<Self::Windows, QuotaError> {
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
    fn refresh_reads_one_agent_by_key() {
        let meter = Meter::<Fake>::default();
        let report = meter.refresh("antigravity").unwrap();
        assert_eq!(report.windows[0].scope.as_deref(), Some("Gemini"));
        assert_eq!(meter.source.0.load(Ordering::SeqCst), 1);
        assert!(meter.refresh("gemini").is_none());
    }
}
