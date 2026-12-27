//! Recent direct input across one host's authenticated UIs. Only the host clock is used.
use loom_policy::USER_ACTIVE_WINDOW;
use std::{sync::Mutex, time::Instant};

pub struct UserActivity {
    last: Mutex<Option<Instant>>,
    on_return: Box<dyn Fn() + Send + Sync>,
}

impl UserActivity {
    pub fn new(on_return: impl Fn() + Send + Sync + 'static) -> Self {
        Self { last: Mutex::new(None), on_return: Box::new(on_return) }
    }

    pub fn record(&self) {
        self.record_at(Instant::now());
    }

    fn record_at(&self, now: Instant) {
        let mut last = self.last.lock().unwrap_or_else(|e| e.into_inner());
        if last.is_some_and(|at| at >= now) { return; }
        let previous = last.replace(now);
        drop(last);
        if !recent(previous, now) { (self.on_return)(); }
    }

    pub fn active(&self) -> bool {
        recent(*self.last.lock().unwrap_or_else(|e| e.into_inner()), Instant::now())
    }
}

fn recent(last: Option<Instant>, now: Instant) -> bool {
    last.is_some_and(|at| now.saturating_duration_since(at) < USER_ACTIVE_WINDOW)
}

#[test]
fn input_extends_one_window_and_only_returning_wakes_subscribers() {
    use std::sync::{Arc, atomic::{AtomicUsize, Ordering::SeqCst}};
    let calls = Arc::new(AtomicUsize::new(0));
    let count = calls.clone();
    let input = UserActivity::new(move || { count.fetch_add(1, SeqCst); });
    assert!(!input.active());
    let start = Instant::now();
    input.record_at(start);
    input.record_at(start + USER_ACTIVE_WINDOW / 2);
    input.record_at(start);
    input.record_at(start + USER_ACTIVE_WINDOW);
    assert_eq!(calls.load(SeqCst), 1);
    assert!(!recent(Some(start), start + USER_ACTIVE_WINDOW));
    input.record_at(start + USER_ACTIVE_WINDOW * 2);
    assert_eq!(calls.load(SeqCst), 2);
}
