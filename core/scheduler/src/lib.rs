//! Time as a permit. A module that wants to do something at a moment asks for that moment and
//! awaits its [`Lease`]; the scheduler grants it when the wall clock gets there. It knows nothing
//! of what the work is and keeps nothing: what waits, and why, is the asking module's own data,
//! which it asks for again after a restart.
//!
//! One timer serves every lease. It sleeps until the earliest moment, never longer than
//! [`MAX_NAP`], and reads the wall clock each time it wakes, so a computer that slept or had its
//! clock moved grants what came due at most one nap late.

use std::collections::BTreeMap;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::task::{Context, Poll};
use std::time::Duration;
use tokio::sync::{Notify, oneshot};

/// The longest the timer sleeps before it reads the wall clock again.
pub const MAX_NAP: Duration = Duration::from_secs(30);

type Clock = Box<dyn Fn() -> i64 + Send + Sync>;

struct Inner {
    /// Moments asked for (Unix seconds, then the order asked), each with its lease's grant.
    due: Mutex<BTreeMap<(i64, u64), oneshot::Sender<()>>>,
    next: AtomicU64,
    changed: Notify,
    clock: Clock,
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn wall_clock() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// The one timer the modules share. Cloning shares it; the timer stops once every clone is gone.
#[derive(Clone)]
pub struct Scheduler {
    inner: Arc<Inner>,
}

impl Scheduler {
    /// Starts the timer on the current Tokio runtime, by the wall clock.
    pub fn new() -> Self {
        Self::with_clock(wall_clock)
    }

    /// Starts the timer on the current Tokio runtime, reading the time (Unix seconds) from `clock`.
    pub fn with_clock(clock: impl Fn() -> i64 + Send + Sync + 'static) -> Self {
        let inner = Arc::new(Inner { due: Mutex::default(), next: AtomicU64::new(0), changed: Notify::new(), clock: Box::new(clock) });
        tokio::spawn(run(Arc::downgrade(&inner)));
        Scheduler { inner }
    }

    /// The time now, by this scheduler's clock (Unix seconds).
    pub fn now(&self) -> i64 {
        (self.inner.clock)()
    }

    /// A lease granted at `at_s` (Unix seconds): at once when that has passed. Dropping it withdraws the ask.
    pub fn at(&self, at_s: i64) -> Lease {
        let (grant, granted) = oneshot::channel();
        let key = (at_s, self.inner.next.fetch_add(1, Ordering::Relaxed));
        if at_s <= self.now() {
            let _ = grant.send(());
        } else {
            lock(&self.inner.due).insert(key, grant);
            self.inner.changed.notify_one();
        }
        Lease { granted, key, inner: Arc::downgrade(&self.inner) }
    }
}

impl Default for Scheduler {
    fn default() -> Self {
        Self::new()
    }
}

/// Grants what came due, then sleeps until the earliest moment left (or a new ask, or [`MAX_NAP`]).
async fn run(weak: Weak<Inner>) {
    loop {
        let Some(inner) = weak.upgrade() else { return };
        let now = (inner.clock)();
        let nap = {
            let mut due = lock(&inner.due);
            let later = due.split_off(&(now + 1, 0));
            for (_, grant) in std::mem::replace(&mut *due, later) {
                let _ = grant.send(());
            }
            due.keys().next().map_or(MAX_NAP, |(at, _)| Duration::from_secs((at - now).max(0) as u64).min(MAX_NAP))
        };
        tokio::select! {
            () = tokio::time::sleep(nap) => {}
            () = inner.changed.notified() => {}
        }
    }
}

/// The permit for one moment: a future that finishes when the moment comes.
pub struct Lease {
    granted: oneshot::Receiver<()>,
    key: (i64, u64),
    inner: Weak<Inner>,
}

impl Lease {
    /// The moment it is for (Unix seconds).
    pub fn at(&self) -> i64 {
        self.key.0
    }
}

impl Future for Lease {
    type Output = ();
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        match Pin::new(&mut self.granted).poll(cx) {
            Poll::Ready(Ok(())) => Poll::Ready(()),
            // The scheduler is gone (the app is closing): the moment never comes.
            Poll::Ready(Err(_)) | Poll::Pending => Poll::Pending,
        }
    }
}

impl Drop for Lease {
    fn drop(&mut self) {
        if let Some(inner) = self.inner.upgrade() {
            lock(&inner.due).remove(&self.key);
        }
    }
}

#[cfg(test)]
mod tests;
