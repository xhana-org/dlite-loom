//! Keeps the installed app on its latest release: looks for one on a schedule, gets it ready, and
//! puts it in place once nothing has been going on for a while.

use loom_contract::AppReleases;
use serde::{Deserialize, Serialize};
use std::{
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

/// The first look after a start leaves the start alone.
const FIRST_CHECK: Duration = Duration::from_secs(10 * 60);
const CHECK: Duration = Duration::from_secs(6 * 60 * 60);
/// After a look that failed (offline, usually).
const CHECK_AGAIN: Duration = Duration::from_secs(60 * 60);
/// How long everything must have been at rest before the app restarts by itself.
const REST: Duration = Duration::from_secs(10 * 60);
/// How often rest is looked at while a release waits; within the time one input counts as recent.
const LOOK: Duration = Duration::from_secs(60);
/// A release that did not take after this many tries is left to the user, so the app never keeps restarting.
const TRIES: u8 = 3;

/// What would be cut off by a restart now; each is true when there is nothing.
#[derive(Clone, Copy, Debug)]
pub struct Rest {
    /// No agent works, waits on the user or waits to go on by itself.
    pub agents: bool,
    /// Every shell is at its prompt.
    pub terminals: bool,
    /// No recent input on any connected screen.
    pub user: bool,
}

/// The release last put in place without being asked, and how often. Kept across the restart.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Saved {
    version: String,
    tries: u8,
}

struct Schedule {
    check_at: Instant,
    ready: Option<String>,
    rest_since: Option<Instant>,
    saved: Saved,
}

pub struct Updates {
    releases: Arc<dyn AppReleases<Version = String> + Send + Sync>,
    schedule: Mutex<Schedule>,
}

impl Updates {
    pub fn new(releases: Arc<dyn AppReleases<Version = String> + Send + Sync>, saved: Saved, now: Instant) -> Self {
        let schedule = Schedule { check_at: now + FIRST_CHECK, ready: None, rest_since: None, saved };
        Self { releases, schedule: Mutex::new(schedule) }
    }

    /// Does what is due and answers how long to wait for the next call. `on`: the user lets the app
    /// update itself. Blocks while it downloads.
    pub fn tick(&self, on: bool, now: Instant, rest: impl FnOnce() -> Rest, save: impl FnOnce(&Saved) -> Result<(), &'static str>) -> Duration {
        let mut s = self.schedule.lock().unwrap_or_else(|e| e.into_inner());
        if !on {
            s.rest_since = None;
            return Duration::MAX;
        }
        if now >= s.check_at {
            let found = self.releases.fetch();
            s.check_at = now + if found.is_ok() { CHECK } else { CHECK_AGAIN };
            if let Ok(found) = found {
                s.ready = found;
            }
        }
        let Some(version) = s.ready.clone().filter(|v| s.saved.version != *v || s.saved.tries < TRIES) else {
            return s.check_at.saturating_duration_since(now);
        };
        let Rest { agents, terminals, user } = rest();
        if !(agents && terminals && user) {
            s.rest_since = None;
            return LOOK;
        }
        if now.saturating_duration_since(*s.rest_since.get_or_insert(now)) < REST {
            return LOOK;
        }
        s.rest_since = None;
        let tries = if s.saved.version == version { s.saved.tries + 1 } else { 1 };
        let next = Saved { version, tries };
        // Not kept, the count could not stop a release that never takes.
        if save(&next).is_ok() {
            s.saved = next;
            let _ = self.releases.install();
        }
        LOOK
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct Fake {
        latest: Mutex<Result<Option<String>, &'static str>>,
        fetched: AtomicUsize,
        installed: AtomicUsize,
    }
    impl AppReleases for Fake {
        type Version = String;
        fn fetch(&self) -> Result<Option<String>, &'static str> {
            self.fetched.fetch_add(1, Ordering::Relaxed);
            self.latest.lock().unwrap().clone()
        }
        fn install(&self) -> Result<(), &'static str> {
            self.installed.fetch_add(1, Ordering::Relaxed);
            Err("INSTALL")
        }
    }
    fn fake(latest: Result<Option<&str>, &'static str>) -> Arc<Fake> {
        Arc::new(Fake { latest: Mutex::new(latest.map(|v| v.map(str::to_owned))), fetched: AtomicUsize::new(0), installed: AtomicUsize::new(0) })
    }
    const STILL: Rest = Rest { agents: true, terminals: true, user: true };

    #[test]
    fn a_release_goes_in_only_after_a_long_rest() {
        let (source, start) = (fake(Ok(Some("2"))), Instant::now());
        let updates = Updates::new(source.clone(), Saved::default(), start);
        let tick = |at: Duration, rest: Rest| updates.tick(true, start + at, || rest, |_| Ok(()));
        assert_eq!(tick(Duration::ZERO, STILL), FIRST_CHECK);
        assert_eq!(source.fetched.load(Ordering::Relaxed), 0);
        for busy in [Rest { agents: false, ..STILL }, Rest { terminals: false, ..STILL }, Rest { user: false, ..STILL }] {
            assert_eq!(tick(FIRST_CHECK, STILL), LOOK);
            // Anything going on starts the rest over.
            assert_eq!(tick(FIRST_CHECK + REST - LOOK, busy), LOOK);
            assert_eq!(tick(FIRST_CHECK + REST, STILL), LOOK);
            assert_eq!(source.installed.load(Ordering::Relaxed), 0);
            tick(FIRST_CHECK, busy);
        }
        tick(FIRST_CHECK + REST, STILL);
        tick(FIRST_CHECK + REST * 2, STILL);
        assert_eq!((source.fetched.load(Ordering::Relaxed), source.installed.load(Ordering::Relaxed)), (1, 1));
    }

    #[test]
    fn a_release_that_never_takes_is_left_alone_across_restarts() {
        let source = fake(Ok(Some("2")));
        let saved = Mutex::new(Saved::default());
        let run = || {
            let start = Instant::now();
            let updates = Updates::new(source.clone(), saved.lock().unwrap().clone(), start);
            for at in [FIRST_CHECK, FIRST_CHECK + REST] {
                updates.tick(true, start + at, || STILL, |next| { *saved.lock().unwrap() = next.clone(); Ok(()) });
            }
        };
        for _ in 0..TRIES + 2 { run(); }
        assert_eq!(source.installed.load(Ordering::Relaxed), TRIES as usize);
        *source.latest.lock().unwrap() = Ok(Some("3".into()));
        run();
        assert_eq!(source.installed.load(Ordering::Relaxed), TRIES as usize + 1, "the next release is tried");
    }

    #[test]
    fn off_or_unsaved_it_never_installs() {
        let (source, start) = (fake(Ok(Some("2"))), Instant::now());
        let updates = Updates::new(source.clone(), Saved::default(), start);
        assert_eq!(updates.tick(false, start + CHECK, || STILL, |_| Ok(())), Duration::MAX);
        assert_eq!(source.fetched.load(Ordering::Relaxed), 0);
        for at in [CHECK, CHECK + REST] {
            updates.tick(true, start + at, || STILL, |_| Err("WRITE"));
        }
        assert_eq!(source.installed.load(Ordering::Relaxed), 0);
    }

    #[test]
    fn a_failed_look_is_made_again_sooner() {
        let (source, start) = (fake(Err("NETWORK")), Instant::now());
        let updates = Updates::new(source, Saved::default(), start);
        assert_eq!(updates.tick(true, start + FIRST_CHECK, || STILL, |_| Ok(())), CHECK_AGAIN);
    }
}
