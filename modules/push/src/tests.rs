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

fn push(answers: &[(&'static str, PushSent)]) -> (Push<Fake>, RefCell<Saved>) {
    let fake = Fake { answers: answers.iter().copied().collect(), ..Fake::default() };
    (Push::new(fake, "https://app.example/".into(), Saved::default(), Arc::new(Keys::default())), RefCell::new(Saved::default()))
}

macro_rules! saver {
    ($saved:expr) => {
        |s: &Saved| { *$saved.borrow_mut() = s.clone(); Ok(()) }
    };
}

#[test]
fn the_key_is_made_once_and_kept_in_the_key_store() {
    let keys = Arc::new(Keys::default());
    let push = Push::new(Fake::default(), "https://app.example/".into(), Saved::default(), keys.clone());
    let saved = RefCell::new(Saved::default());
    // No key yet: nothing can subscribe.
    assert_eq!(push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)), Err("PUSH_KEY"));
    let public = push.public_key().unwrap();
    assert_eq!(B64.decode(&public).unwrap()[0], 4);
    assert_eq!(keys.get(VAPID_KEY), Ok(Some([7; 32])));
    // A restart reads the same key; push.json never holds it.
    let restarted = Push::new(Fake::default(), "https://app.example/".into(), Saved::default(), keys);
    assert_eq!(restarted.public_key().unwrap(), public);
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    assert!(!serde_json::to_string(&*saved.borrow()).unwrap().contains("vapid"));
    // A key that could not be kept is not used.
    let full = Push::new(Fake::default(), "https://app.example/".into(), Saved::default(), Arc::new(Keys { full: true, ..Keys::default() }));
    assert_eq!(full.public_key(), Err("KEY_STORE"));
    assert_eq!(full.subscribe("d1", target("https://push.example/1"), 0, |_| Ok(())), Err("PUSH_KEY"));
}

#[test]
fn subscriptions_are_checked_bounded_and_dropped_with_their_device() {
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
async fn a_notification_due_already_goes_out_at_once() {
    let (push, saved) = push(&[]);
    push.public_key().unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    let report = push.hear(SessionFact::Limited { resets_at: 0 }, false, saver!(saved)).await.unwrap();
    assert_eq!(report, Report { delivered: 1, gone: 0, failed: 0 });
    assert_eq!(lock(&push.transport.sent)[0].2, r#"{"kind":"quota_reset"}"#);
    // An ask is for a time ahead, within a week and a day.
    assert_eq!(push.ask_reset(now_s(), saver!(saved)), Err("PUSH_TIME"));
    assert_eq!(push.ask_reset(now_s() + RESET_AHEAD_S + 60, saver!(saved)), Err("PUSH_TIME"));
}

#[test]
fn asks_whose_time_passed_while_closed_are_dropped() {
    let saved = Saved { resets: vec![1, now_s() + 600], ..Saved::default() };
    let push = Push::new(Fake::default(), "https://app.example/".into(), saved, Arc::new(Keys::default()));
    assert_eq!(push.resets(), vec![now_s() + 600]);
}

#[tokio::test(start_paused = true)]
async fn one_note_for_one_time_goes_once_however_often_it_is_asked() {
    let (push, saved) = push(&[]);
    push.public_key().unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    let at = now_s() + 60;
    push.ask_reset(at, saver!(saved)).unwrap();
    push.ask_reset(at, saver!(saved)).unwrap();
    assert_eq!(push.resets(), vec![at]);
    let (first, again) = tokio::join!(push.reset_at(at, saver!(saved)), push.reset_at(at, saver!(saved)));
    assert_eq!((first.unwrap().delivered, again.unwrap().delivered), (1, 0));
    assert_eq!(lock(&push.transport.sent).len(), 1);
}

#[tokio::test(start_paused = true)]
async fn an_asked_reset_goes_once_and_a_forgotten_one_not_at_all() {
    let (push, saved) = push(&[]);
    push.public_key().unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    let heard = std::sync::Arc::new(Mutex::new(Vec::new()));
    let sink = heard.clone();
    push.watch_resets(move |list| lock(&sink).push(list.to_vec()));
    let (sent, forgotten) = (now_s() + 60, now_s() + 120);
    push.ask_reset(sent, saver!(saved)).unwrap();
    push.ask_reset(forgotten, saver!(saved)).unwrap();
    assert_eq!(saved.borrow().resets, vec![sent, forgotten]);
    let forget = async {
        tokio::task::yield_now().await;
        assert!(push.forget_reset(forgotten, saver!(saved)).unwrap());
        assert!(!push.forget_reset(forgotten, saver!(saved)).unwrap());
    };
    let (one, two, ()) = tokio::join!(push.reset_at(sent, saver!(saved)), push.reset_at(forgotten, saver!(saved)), forget);
    // The automatic toggle is on, but no session hit its limit then: only the ask counts.
    assert_eq!((one.unwrap().delivered, two.unwrap().delivered), (1, 0));
    assert!(saved.borrow().resets.is_empty());
    // Every change to the list is told: two asks, the forget, the send.
    assert_eq!(*lock(&heard), vec![vec![sent], vec![sent, forgotten], vec![sent], vec![]]);
    // Asks are bounded.
    for n in 0..MAX_RESETS as i64 {
        lock(&push.saved).resets.push(sent + 1_000 + n);
    }
    assert_eq!(push.ask_reset(sent + 10_000, saver!(saved)), Err("PUSH_FULL"));
}

#[tokio::test(start_paused = true)]
async fn a_limit_goes_by_the_setting_and_an_ask_at_the_same_time_shares_its_wait() {
    let (push, saved) = push(&[]);
    push.public_key().unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    let at = now_s() + 60;
    push.ask_reset(at, saver!(saved)).unwrap();
    let (limit, ask) = tokio::join!(push.hear(SessionFact::Limited { resets_at: at }, false, saver!(saved)), push.reset_at(at, saver!(saved)));
    assert_eq!((limit.unwrap().delivered, ask.unwrap().delivered), (1, 0));
    assert!(push.resets().is_empty());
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
async fn turns_and_waits_notify_by_the_users_settings() {
    let (push, saved) = push(&[]);
    push.public_key().unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    // A wait on the user goes by default; a finished turn only when its role (if any) asks and the toggle is on (off by default).
    assert_eq!(push.hear(SessionFact::WaitingOnUser, true, saver!(saved)).await.unwrap().delivered, 1);
    assert_eq!(lock(&push.transport.sent)[0].2, r#"{"kind":"waiting"}"#);
    for role_notify in [Some(false), Some(true), None] {
        assert_eq!(push.hear(SessionFact::TurnDone { role_notify }, false, saver!(saved)).await.unwrap(), Report::default());
    }
    assert_eq!(lock(&push.transport.sent).len(), 1);
    loom_policy::store().load(Ok(serde_json::json!({"notifications":{"taskComplete":true}})));
    let done = || SessionFact::TurnDone { role_notify: Some(true) };
    assert_eq!(push.hear(done(), true, saver!(saved)).await.unwrap().delivered, 0);
    assert_eq!(push.hear(done(), false, saver!(saved)).await.unwrap().delivered, 1);
    loom_policy::store().load(Ok(serde_json::Value::Null));
}

#[tokio::test]
async fn a_refused_signature_drops_only_subscriptions_made_for_another_key() {
    let fake = Fake { answers: [("https://push.example/old", PushSent::Rejected), ("https://push.example/now", PushSent::Rejected)].into_iter().collect(), ..Fake::default() };
    let old = Subscription { owner: "d1".into(), endpoint: "https://push.example/old".into(), p256dh: "p".into(), auth: "a".into(), added_ms: 0, key: "an older key".into() };
    let push = Push::new(fake, "https://app.example/".into(), Saved { subscriptions: vec![old], ..Saved::default() }, Arc::new(Keys::default()));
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
    let push = Push::new(Fake::default(), "https://app.example/".into(), Saved::default(), Arc::new(Untouched));
    assert_eq!(push.test(None, 0, |_| Ok(())).await.unwrap(), Report::default());
    assert!(!push.subscribed("d1", "https://push.example/1"));
}
