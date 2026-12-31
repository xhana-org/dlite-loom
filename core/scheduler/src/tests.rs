use super::*;
use std::sync::atomic::AtomicI64;

/// A wall clock the test moves: it follows Tokio's paused time, plus whatever the test jumps it by.
fn clock(start: i64) -> (Arc<AtomicI64>, impl Fn() -> i64 + Send + Sync + 'static) {
    let jump = Arc::new(AtomicI64::new(0));
    let begun = tokio::time::Instant::now();
    let seen = jump.clone();
    (jump, move || start + begun.elapsed().as_secs() as i64 + seen.load(Ordering::Relaxed))
}

#[tokio::test(start_paused = true)]
async fn a_moment_passed_is_granted_at_once_and_later_ones_in_their_order_at_their_time() {
    let (_, clock) = clock(1_000);
    let scheduler = Scheduler::with_clock(clock);
    scheduler.at(999).await;
    scheduler.at(1_000).await;
    assert_eq!(scheduler.now(), 1_000);
    let (late, soon) = (scheduler.at(1_090), scheduler.at(1_045));
    let order = Arc::new(Mutex::new(Vec::new()));
    let (a, b) = (order.clone(), order.clone());
    let (s1, s2) = (scheduler.clone(), scheduler.clone());
    tokio::join!(
        async move { late.await; lock(&a).push((1_090, s1.now())); },
        async move { soon.await; lock(&b).push((1_045, s2.now())); },
    );
    assert_eq!(*lock(&order), vec![(1_045, 1_045), (1_090, 1_090)]);
}

#[tokio::test(start_paused = true)]
async fn a_dropped_lease_is_withdrawn() {
    let (_, clock) = clock(0);
    let scheduler = Scheduler::with_clock(clock);
    let lease = scheduler.at(600);
    assert_eq!(lock(&scheduler.inner.due).len(), 1);
    drop(lease);
    assert!(lock(&scheduler.inner.due).is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_clock_that_jumps_ahead_is_caught_up_within_one_nap() {
    // As after the computer slept: the wall clock moved on while the timer was not running.
    let (jump, clock) = clock(0);
    let scheduler = Scheduler::with_clock(clock);
    let lease = scheduler.at(3_600);
    tokio::task::yield_now().await;
    jump.store(3_600, Ordering::Relaxed);
    let begun = tokio::time::Instant::now();
    lease.await;
    assert!(begun.elapsed() <= MAX_NAP);
}
