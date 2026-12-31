use super::*;
use std::{cell::RefCell, collections::HashMap};

/// A transport that records what it was asked to send and answers per endpoint.
#[derive(Default)]
struct Fake {
    sent: Mutex<Vec<(String, String, String)>>,
    answers: HashMap<&'static str, PushSent>,
}

impl PushTransport for Fake {
    fn new_key(&self) -> Option<[u8; 32]> {
        Some([7; 32])
    }
    fn public_key(&self, key: &[u8; 32]) -> Option<[u8; 65]> {
        let mut public = [4; 65];
        public[1..33].copy_from_slice(key);
        Some(public)
    }
    fn accepts(&self, target: PushTarget<&str>) -> bool {
        target.endpoint.starts_with("https://push.example/") && !target.auth.is_empty()
    }
    fn send(&self, key: &[u8; 32], subject: &str, target: PushTarget<&str>, payload: &[u8], _ttl_s: u32)
        -> impl Future<Output = PushSent> + Send {
        assert_eq!(key, &[7; 32]);
        lock(&self.sent).push((subject.to_owned(), target.endpoint.to_owned(), String::from_utf8(payload.to_vec()).unwrap()));
        let answer = self.answers.get(target.endpoint).copied().unwrap_or(PushSent::Delivered);
        async move { answer }
    }
}

fn target(endpoint: &str) -> PushTarget<&str> {
    PushTarget { endpoint, p256dh: "p", auth: "a" }
}

/// Keys kept in memory, as the key store keeps them across a restart; `full` refuses to keep more.
#[derive(Default)]
struct Keys {
    kept: Mutex<HashMap<String, [u8; 32]>>,
    full: bool,
}

impl KeyStore for Keys {
    fn get(&self, name: &str) -> Result<Option<[u8; 32]>> {
        Ok(lock(&self.kept).get(name).copied())
    }
    fn set(&self, name: &str, key: &[u8; 32]) -> Result<()> {
        if self.full {
            return Err("KEY_STORE");
        }
        lock(&self.kept).insert(name.to_owned(), *key);
        Ok(())
    }
    fn protection(&self) -> Option<loom_contract::KeyProtection> {
        Some(loom_contract::KeyProtection::File)
    }
}

macro_rules! saver {
    ($saved:expr) => {
        |s: &Saved| { *$saved.borrow_mut() = s.clone(); Ok(()) }
    };
}

fn clock() -> impl Fn() -> i64 + Send + Sync + 'static {
    let begun = tokio::time::Instant::now();
    move || 1_000_000 + begun.elapsed().as_secs() as i64
}

fn notices_with(fake: Fake, saved: Saved, keys: Arc<dyn KeyStore + Send + Sync>) -> Notices<Fake> {
    Notices::new(fake, "https://app.example/".into(), saved, keys, Scheduler::with_clock(clock()), || false)
}

fn push(answers: &[(&'static str, PushSent)]) -> (Notices<Fake>, RefCell<Saved>) {
    let fake = Fake { answers: answers.iter().copied().collect(), ..Fake::default() };
    (notices_with(fake, Saved::default(), Arc::new(Keys::default())), RefCell::new(Saved::default()))
}

/// Subscribed on one device, as most tests start.
fn subscribed() -> (Notices<Fake>, RefCell<Saved>) {
    let (notices, saved) = push(&[]);
    notices.public_key().unwrap();
    notices.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    (notices, saved)
}

fn sent(notices: &Notices<Fake>) -> Vec<String> {
    lock(&notices.transport.sent).iter().map(|s| s.2.clone()).collect()
}

fn raise(kind: NoticeKind, grade: NoticeGrade, at_s: i64) -> Raise {
    Raise { kind, grade, at_s, text: None }
}

#[tokio::test]
async fn the_key_is_made_once_and_kept_in_the_key_store() {
    let keys = Arc::new(Keys::default());
    let push = notices_with(Fake::default(), Saved::default(), keys.clone());
    let saved = RefCell::new(Saved::default());
    // No key yet: nothing can subscribe.
    assert_eq!(push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)), Err("PUSH_KEY"));
    let public = push.public_key().unwrap();
    assert_eq!(B64.decode(&public).unwrap()[0], 4);
    assert_eq!(keys.get(VAPID_KEY), Ok(Some([7; 32])));
    // A restart reads the same key; notices.json never holds it.
    let restarted = notices_with(Fake::default(), Saved::default(), keys);
    assert_eq!(restarted.public_key().unwrap(), public);
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    assert!(!serde_json::to_string(&*saved.borrow()).unwrap().contains("vapid"));
    // A key that could not be kept is not used.
    let full = notices_with(Fake::default(), Saved::default(), Arc::new(Keys { full: true, ..Keys::default() }));
    assert_eq!(full.public_key(), Err("KEY_STORE"));
    assert_eq!(full.subscribe("d1", target("https://push.example/1"), 0, |_| Ok(())), Err("PUSH_KEY"));
}


#[tokio::test]
async fn subscriptions_are_checked_bounded_and_dropped_with_their_device() {
    let (push, saved) = push(&[]);
    push.public_key().unwrap();
    assert_eq!(push.subscribe("d1", target("http://10.0.0.1/"), 0, saver!(saved)), Err("PUSH_ENDPOINT"));
    let long = "x".repeat(KEY_CHARS + 1);
    assert_eq!(push.subscribe("d1", PushTarget { endpoint: "https://push.example/1", p256dh: &long, auth: "a" }, 0, saver!(saved)), Err("PUSH_ENDPOINT"));
    for n in 0..6 {
        push.subscribe("d1", target(&format!("https://push.example/{n}")), n, saver!(saved)).unwrap();
    }
    push.subscribe("d2", target("https://push.example/other"), 9, saver!(saved)).unwrap();
    let owners = |o: &str| saved.borrow().subscriptions.iter().filter(|s| s.owner == o).count();
    assert_eq!(owners("d1"), PER_OWNER);
    assert!(!push.subscribed("d1", "https://push.example/0"));
    assert!(push.subscribed("d1", "https://push.example/5"));
    // The same endpoint again replaces the subscription, whoever had it.
    push.subscribe("d2", target("https://push.example/5"), 10, saver!(saved)).unwrap();
    assert!(!push.subscribed("d1", "https://push.example/5"));
    assert!(push.unsubscribe("d2", "https://push.example/5", saver!(saved)).unwrap());
    assert!(!push.unsubscribe("d1", "https://push.example/other", saver!(saved)).unwrap());
    // A revoked device's subscriptions go with it.
    assert!(push.retain_owners(|o| o != "d1", saver!(saved)).unwrap());
    assert_eq!(owners("d1"), 0);
    assert_eq!(owners("d2"), 1);
    assert!(!push.retain_owners(|_| true, |_| Err("nothing to save")).unwrap());
}


#[tokio::test]
async fn a_test_reaches_its_owner_and_drops_gone_subscriptions() {
    let (push, saved) = push(&[("https://push.example/gone", PushSent::Gone), ("https://push.example/down", PushSent::Failed)]);
    push.public_key().unwrap();
    for (owner, endpoint) in [("d1", "https://push.example/1"), ("d1", "https://push.example/gone"), ("d2", "https://push.example/down")] {
        push.subscribe(owner, target(endpoint), 0, saver!(saved)).unwrap();
    }
    let report = push.test(Some("d1"), 0, saver!(saved)).await.unwrap();
    assert_eq!(report, Report { delivered: 1, gone: 1, failed: 0 });
    assert!(!push.subscribed("d1", "https://push.example/gone"));
    assert_eq!(saved.borrow().subscriptions.len(), 2);
    let sent = lock(&push.transport.sent).clone();
    assert_eq!(sent.len(), 2);
    // The push names what happened, nothing more, and the contact is the site, not a person.
    assert_eq!(sent[0], ("https://app.example/".into(), "https://push.example/1".into(), r#"{"kind":"test"}"#.into()));
    // The desktop's test goes to everyone; a failed one stays.
    assert_eq!(push.test(None, 1, saver!(saved)).await.unwrap(), Report { delivered: 1, gone: 0, failed: 1 });
    assert!(push.subscribed("d2", "https://push.example/down"));
}


#[tokio::test]
async fn tests_are_rate_limited() {
    let (push, saved) = push(&[]);
    for n in 0..TESTS_PER_MINUTE as u64 {
        assert_eq!(push.test(None, n, saver!(saved)).await, Ok(Report::default()));
    }
    assert_eq!(push.test(None, 30_000, saver!(saved)).await, Err("PUSH_BUSY"));
    assert!(push.test(None, 60_000, saver!(saved)).await.is_ok());
}


#[tokio::test]
async fn a_refused_signature_drops_only_subscriptions_made_for_another_key() {
    let fake = Fake { answers: [("https://push.example/old", PushSent::Rejected), ("https://push.example/now", PushSent::Rejected)].into_iter().collect(), ..Fake::default() };
    let old = Subscription { owner: "d1".into(), endpoint: "https://push.example/old".into(), p256dh: "p".into(), auth: "a".into(), added_ms: 0, key: "an older key".into() };
    let push = notices_with(fake, Saved { subscriptions: vec![old], ..Saved::default() }, Arc::new(Keys::default()));
    let saved = RefCell::new(Saved::default());
    push.public_key().unwrap();
    push.subscribe("d1", target("https://push.example/now"), 0, saver!(saved)).unwrap();
    let report = push.test(None, 0, saver!(saved)).await.unwrap();
    assert_eq!(report, Report { delivered: 0, gone: 1, failed: 1 });
    assert!(!push.subscribed("d1", "https://push.example/old"));
    // Made for this key: the refusal is about the signature, and the subscription stays.
    assert!(push.subscribed("d1", "https://push.example/now"));
}


#[tokio::test]
async fn nothing_to_send_never_reads_the_key() {
    struct Untouched;
    impl KeyStore for Untouched {
        fn get(&self, _: &str) -> Result<Option<[u8; 32]>> { panic!("read with nobody to send to") }
        fn set(&self, _: &str, _: &[u8; 32]) -> Result<()> { panic!("made with nobody to send to") }
        fn protection(&self) -> Option<loom_contract::KeyProtection> { None }
    }
    let push = notices_with(Fake::default(), Saved::default(), Arc::new(Untouched));
    assert_eq!(push.test(None, 0, |_| Ok(())).await.unwrap(), Report::default());
    assert!(!push.subscribed("d1", "https://push.example/1"));
}

#[tokio::test(start_paused = true)]
async fn what_is_due_already_goes_at_once_and_an_ask_is_for_a_time_ahead() {
    let (notices, saved) = subscribed();
    let now = notices.scheduler.now();
    let limited = notices.hear(SessionFact::Limited { resets_at: 0 }, saver!(saved)).unwrap().unwrap();
    assert_eq!(limited.at_s, now, "a past reset goes now");
    assert_eq!(notices.wait(limited.at_s, saver!(saved)).await.unwrap().delivered, 1);
    assert_eq!(sent(&notices), [r#"{"kind":"quota_reset"}"#]);
    assert!(notices.pending().is_empty() && saved.borrow().pending.is_empty());
    assert_eq!(notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, now), saver!(saved)), Err("NOTICE_TIME"));
    assert_eq!(notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, now + AHEAD_S + 60), saver!(saved)), Err("NOTICE_TIME"));
}

#[tokio::test(start_paused = true)]
async fn the_same_ask_is_kept_once_and_waits_with_everything_due_then() {
    let (notices, saved) = subscribed();
    let at = notices.scheduler.now() + 60;
    let ask = notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, at), saver!(saved)).unwrap();
    assert_eq!(notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, at), saver!(saved)).unwrap(), ask);
    // A session hits its limit until the same time: one notification, however many wanted it.
    notices.hear(SessionFact::Limited { resets_at: at }, saver!(saved)).unwrap();
    assert_eq!(notices.times(), vec![at]);
    let (first, again) = tokio::join!(notices.wait(at, saver!(saved)), notices.wait(at, saver!(saved)));
    assert_eq!((first.unwrap().delivered, again.unwrap().delivered), (1, 0));
    assert_eq!(sent(&notices).len(), 1);
    assert!(notices.pending().is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_called_off_notification_never_goes_and_every_change_is_told() {
    let (notices, saved) = subscribed();
    let heard = Arc::new(Mutex::new(Vec::new()));
    let sink = heard.clone();
    notices.watch_pending(move |list| lock(&sink).push(list.iter().map(|p| p.id).collect::<Vec<_>>()));
    let at = notices.scheduler.now() + 60;
    let ask = notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, at), saver!(saved)).unwrap();
    assert!(notices.cancel(ask.id, saver!(saved)).unwrap());
    assert!(!notices.cancel(ask.id, saver!(saved)).unwrap());
    assert_eq!(notices.wait(at, saver!(saved)).await.unwrap(), Report::default());
    assert!(sent(&notices).is_empty());
    assert_eq!(*lock(&heard), vec![vec![ask.id], vec![]]);
}

#[tokio::test(start_paused = true)]
async fn a_reservation_still_ahead_survives_a_restart_and_a_past_one_is_dropped() {
    let (notices, saved) = subscribed();
    let now = notices.scheduler.now();
    notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, now + 600), saver!(saved)).unwrap();
    let mut kept = saved.borrow().clone();
    kept.pending.push(Pending { id: 9, kind: NoticeKind::QuotaReset, grade: NoticeGrade::Asked, at_s: now - 60, text: None });
    let restarted = notices_with(Fake::default(), kept, Arc::new(Keys::default()));
    assert_eq!(restarted.times(), vec![now + 600]);
    // Waited for again at start, it goes at its time.
    restarted.public_key().unwrap();
    restarted.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    assert_eq!(restarted.wait(now + 600, saver!(saved)).await.unwrap().delivered, 1);
    assert!(restarted.pending().is_empty());
}

#[tokio::test(start_paused = true)]
async fn turns_and_waits_go_by_the_users_settings() {
    let (notices, saved) = subscribed();
    let now = notices.scheduler.now();
    // A wait on the user goes by default; a finished turn only when its role (if any) asks and the toggle is on (off by default).
    notices.hear(SessionFact::WaitingOnUser, saver!(saved)).unwrap();
    assert_eq!(notices.hear(SessionFact::TurnDone { role_notify: Some(false) }, saver!(saved)), Ok(None));
    notices.hear(SessionFact::TurnDone { role_notify: Some(true) }, saver!(saved)).unwrap();
    assert_eq!(notices.wait(now, saver!(saved)).await.unwrap().delivered, 1);
    assert_eq!(sent(&notices), [r#"{"kind":"waiting"}"#]);
}

#[tokio::test(start_paused = true)]
async fn an_agents_notification_carries_its_words_and_is_bounded() {
    let (notices, saved) = subscribed();
    let now = notices.scheduler.now();
    let agent = |text: &str| Raise { kind: NoticeKind::Agent, grade: NoticeGrade::Agent, at_s: now, text: Some(text.into()) };
    assert_eq!(notices.post(agent("  "), saver!(saved)), Err("NOTICE_TEXT"));
    assert_eq!(notices.post(agent(&"x".repeat(TEXT_CHARS + 1)), saver!(saved)), Err("NOTICE_TEXT"));
    let posted = notices.post(agent("build\n  done"), saver!(saved)).unwrap();
    assert_eq!(posted.text.as_deref(), Some("build done"), "one line");
    assert_eq!(notices.wait(now, saver!(saved)).await.unwrap().delivered, 1);
    assert_eq!(sent(&notices), [r#"{"kind":"agent","text":"build done"}"#]);
    for _ in 1..AGENT_PER_MINUTE {
        notices.post(agent("again"), saver!(saved)).unwrap();
    }
    assert_eq!(notices.post(agent("again"), saver!(saved)), Err("NOTICE_BUSY"));
}

#[tokio::test(start_paused = true)]
async fn waiting_notifications_are_bounded() {
    let (notices, saved) = subscribed();
    let at = notices.scheduler.now() + 60;
    for n in 0..MAX_PENDING as i64 {
        notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, at + n), saver!(saved)).unwrap();
    }
    assert_eq!(notices.post(raise(NoticeKind::QuotaReset, NoticeGrade::Asked, at + 1_000), saver!(saved)), Err("NOTICE_FULL"));
}
