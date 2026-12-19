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

fn push(answers: &[(&'static str, PushSent)]) -> (Push<Fake>, RefCell<Saved>) {
    let fake = Fake { answers: answers.iter().copied().collect(), ..Fake::default() };
    (Push::new(fake, "https://app.example/".into(), Saved::default()), RefCell::new(Saved::default()))
}

macro_rules! saver {
    ($saved:expr) => {
        |s: &Saved| { *$saved.borrow_mut() = s.clone(); Ok(()) }
    };
}

#[test]
fn the_key_is_made_once_and_saved() {
    let (push, saved) = push(&[]);
    // No key yet: nothing can subscribe.
    assert_eq!(push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)), Err("PUSH_KEY"));
    let public = push.public_key(saver!(saved)).unwrap();
    assert_eq!(B64.decode(&public).unwrap()[0], 4);
    assert_eq!(B64.decode(&saved.borrow().vapid).unwrap(), [7; 32]);
    assert_eq!(push.public_key(|_| Err("not saved again")).unwrap(), public);
    // A key that could not be saved is not used.
    let (other, _) = self::push(&[]);
    assert_eq!(other.public_key(|_| Err("DISK")), Err("DISK"));
    assert_eq!(other.subscribe("d1", target("https://push.example/1"), 0, |_| Ok(())), Err("PUSH_KEY"));
}

#[test]
fn subscriptions_are_checked_bounded_and_dropped_with_their_device() {
    let (push, saved) = push(&[]);
    push.public_key(saver!(saved)).unwrap();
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
    push.public_key(saver!(saved)).unwrap();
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
    push.public_key(saver!(saved)).unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    let report = push.hear(SessionFact::Limited { resets_at: 0 }, saver!(saved)).await.unwrap();
    assert_eq!(report, Report { delivered: 1, gone: 0, failed: 0 });
    assert_eq!(lock(&push.transport.sent)[0].2, r#"{"kind":"quota_reset"}"#);
    push.ask_reset(0, saver!(saved)).unwrap();
    assert_eq!(push.reset_at(0, saver!(saved)).await.unwrap().delivered, 1);
    // Sent, the ask is gone.
    assert!(push.resets().is_empty() && saved.borrow().resets.is_empty());
}

#[tokio::test(start_paused = true)]
async fn one_note_for_one_time_goes_once_however_often_it_is_asked() {
    let (push, saved) = push(&[]);
    push.public_key(saver!(saved)).unwrap();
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
async fn asked_resets_are_kept_until_sent_or_forgotten() {
    let (push, saved) = push(&[]);
    push.public_key(saver!(saved)).unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    let at = now_s() + 60;
    push.ask_reset(at, saver!(saved)).unwrap();
    let waiting = push.reset_at(at, saver!(saved));
    let forget = async {
        tokio::task::yield_now().await;
        assert_eq!(push.resets(), vec![at]);
        assert_eq!(saved.borrow().resets, vec![at]);
        assert!(push.forget_reset(at, saver!(saved)).unwrap());
        assert!(!push.forget_reset(at, saver!(saved)).unwrap());
    };
    let (report, ()) = tokio::join!(waiting, forget);
    // Forgotten: only the setting could send it, and it goes since the default is on.
    assert_eq!(report.unwrap().delivered, 1);
    assert!(saved.borrow().resets.is_empty());
    // Asks are bounded.
    for n in 0..MAX_RESETS as i64 {
        lock(&push.saved).resets.push(at + n);
    }
    assert_eq!(push.ask_reset(at + 1_000, saver!(saved)), Err("PUSH_FULL"));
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
    push.public_key(saver!(saved)).unwrap();
    push.subscribe("d1", target("https://push.example/1"), 0, saver!(saved)).unwrap();
    // A wait on the user goes by default; a finished turn only when its role (if any) asks and the toggle is on (off by default).
    assert_eq!(push.hear(SessionFact::WaitingOnUser, saver!(saved)).await.unwrap().delivered, 1);
    assert_eq!(lock(&push.transport.sent)[0].2, r#"{"kind":"waiting"}"#);
    for role_notify in [Some(false), Some(true), None] {
        assert_eq!(push.hear(SessionFact::TurnDone { role_notify }, saver!(saved)).await.unwrap(), Report::default());
    }
    assert_eq!(lock(&push.transport.sent).len(), 1);
}
