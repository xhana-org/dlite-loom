use super::*;
use std::cell::{Cell, RefCell};

#[derive(Default)]
struct FakeExposure {
    refuse: RefCell<Option<ExposeError<String>>>,
    refuse_withdraw: Option<ExposeError<String>>,
    withdrawn: Cell<u32>,
}

impl RemoteExposure for FakeExposure {
    type Text = String;
    fn expose(&self, _port: u16) -> std::result::Result<String, ExposeError<String>> {
        match &*self.refuse.borrow() {
            Some(error) => Err(error.clone()),
            None => Ok("pc.example.ts.net".into()),
        }
    }
    fn served(&self, port: u16) -> std::result::Result<String, ExposeError<String>> {
        self.expose(port)
    }
    fn tool(&self) -> String {
        "tailscale".into()
    }
    fn withdraw(&self, _port: u16) -> std::result::Result<(), ExposeError<String>> {
        self.withdrawn.set(self.withdrawn.get() + 1);
        self.refuse_withdraw.clone().map_or(Ok(()), Err)
    }
}

// The exposure is not Sync because of the Cell; Remote only needs it behind the lock here.
fn on() -> Remote<FakeExposure> {
    let remote = Remote::new(FakeExposure::default(), Saved::default(), keys());
    remote.enable(8080, |_| Ok(()));
    remote
}

/// Keys kept in memory, as the key store keeps them across a restart.
#[derive(Default)]
struct Keys(Mutex<std::collections::HashMap<String, [u8; 32]>>);

impl KeyStore for Keys {
    fn get(&self, name: &str) -> Result<Option<[u8; 32]>> {
        Ok(self.0.lock().unwrap().get(name).copied())
    }
    fn set(&self, name: &str, key: &[u8; 32]) -> Result<()> {
        self.0.lock().unwrap().insert(name.to_owned(), *key);
        Ok(())
    }
    fn protection(&self) -> Option<loom_contract::KeyProtection> {
        Some(loom_contract::KeyProtection::File)
    }
}

fn keys() -> Arc<dyn KeyStore + Send + Sync> {
    Arc::new(Keys::default())
}

fn ok(_: &Saved) -> Result<()> {
    Ok(())
}

/// A phone: a P-256 key that only signs, as WebCrypto keeps it, and the device id it paired as.
struct Phone {
    pair: signature::EcdsaKeyPair,
    device: String,
}

const CHALLENGE: &str = "5eed";

impl Phone {
    fn new() -> Phone {
        let random = ring::rand::SystemRandom::new();
        let alg = &signature::ECDSA_P256_SHA256_FIXED_SIGNING;
        let pkcs8 = signature::EcdsaKeyPair::generate_pkcs8(alg, &random).unwrap();
        Phone { pair: signature::EcdsaKeyPair::from_pkcs8(alg, pkcs8.as_ref(), &random).unwrap(), device: String::new() }
    }

    fn key(&self) -> DeviceKey {
        use signature::KeyPair;
        DeviceKey { kind: KeyKind::P256, public: hex(self.pair.public_key().as_ref()) }
    }

    /// The credential for a connection whose challenge is `challenge`.
    fn signed(&self, challenge: &str) -> String {
        let signature = self.pair.sign(&ring::rand::SystemRandom::new(), challenge.as_bytes()).unwrap();
        format!("{}:{}", self.device, hex(signature.as_ref()))
    }
}

fn key() -> DeviceKey {
    Phone::new().key()
}

fn signs_in<E: RemoteExposure>(remote: &Remote<E>, phone: &Phone, peer: Option<&str>, now: u64, save: impl FnOnce(&Saved) -> Result<()>) -> Option<(String, Scope)> {
    remote.authenticate(&phone.signed(CHALLENGE), CHALLENGE, peer.map_or(Reach::Remote, Reach::Peer), now, save)
}

fn claim_and_collect(remote: &Remote<FakeExposure>, code: &str, scope: Scope, now: u64) -> Phone {
    let mut phone = Phone::new();
    let request = remote.claim(code, "iPhone", phone.key(), now).unwrap();
    remote.approve(&request, scope, now, ok).unwrap();
    match remote.collect(&request, now) {
        Collected::Approved { device, .. } => phone.device = device,
        other => panic!("{other:?}"),
    }
    phone
}

fn pair(remote: &Remote<FakeExposure>, scope: Scope, now: u64) -> (String, Phone) {
    let code = remote.new_code(now).unwrap();
    let phone = claim_and_collect(remote, &code.code, scope, now);
    (phone.device.clone(), phone)
}

#[test]
fn enabling_exposes_and_saves_only_on_success() {
    let saved = RefCell::new(None);
    let remote = Remote::new(FakeExposure { refuse: RefCell::new(Some(ExposeError::Public)), ..Default::default() }, Saved::default(), keys());
    let status = remote.enable(1, |s| { *saved.borrow_mut() = Some(s.clone()); Ok(()) });
    assert!(!status.enabled);
    assert_eq!(status.problem, Some("PUBLIC"));
    assert!(saved.borrow().is_none());

    let remote = on();
    let status = remote.status();
    assert!(status.enabled);
    assert_eq!(status.host.as_deref(), Some("pc.example.ts.net"));
    assert_eq!(remote.host().as_deref(), Some("pc.example.ts.net"));
}

#[test]
fn a_failed_write_does_not_turn_remote_on() {
    let remote = Remote::new(FakeExposure::default(), Saved::default(), keys());
    let status = remote.enable(1, |_| Err("WRITE"));
    assert!(!status.enabled);
    assert_eq!(status.problem, Some("WRITE"));
    assert_eq!(status.host, None);
    assert_eq!(remote.host(), None);
    assert_eq!(remote.exposure.withdrawn.get(), 1, "the exposure is taken back");
}

#[test]
fn codes_need_remote_on() {
    let remote = Remote::new(FakeExposure::default(), Saved { easy: false, ..Saved::default() }, keys());
    assert_eq!(remote.new_code(0), Err("REMOTE_OFF"));
    assert_eq!(remote.claim("000000", "x", key(), 0), Err("REMOTE_OFF"));
}

#[test]
fn a_code_has_six_digits_and_is_used_once() {
    let remote = on();
    let code = remote.new_code(0).unwrap();
    assert_eq!(code.code.len(), 6);
    assert!(code.code.bytes().all(|b| b.is_ascii_digit()));
    assert_eq!(code.expires_ms, CODE_TTL_MS);
    assert!(remote.claim(&code.code, "phone", key(), 1).is_ok());
    assert_eq!(remote.claim(&code.code, "phone", key(), 2), Err("CODE_INVALID"));
}

#[test]
fn a_code_expires() {
    let remote = on();
    let code = remote.new_code(0).unwrap();
    assert_eq!(remote.claim(&code.code, "phone", key(), CODE_TTL_MS), Err("CODE_INVALID"));
}

#[test]
fn wrong_tries_burn_the_code() {
    let remote = on();
    let code = remote.new_code(0).unwrap();
    let wrong = if code.code == "000000" { "000001" } else { "000000" };
    for _ in 0..CODE_TRIES {
        assert_eq!(remote.claim(wrong, "x", key(), 1), Err("CODE_INVALID"));
    }
    assert_eq!(remote.claim(&code.code, "x", key(), 1), Err("CODE_INVALID"));
}

#[test]
fn claims_are_limited_per_minute() {
    let remote = on();
    for _ in 0..CLAIMS_PER_MINUTE {
        let _ = remote.claim("nope", "x", key(), 10);
    }
    let code = remote.new_code(10).unwrap();
    assert_eq!(remote.claim(&code.code, "x", key(), 20), Err("BUSY"));
    assert!(remote.claim(&code.code, "x", key(), 60_011).is_ok());
}

#[test]
fn a_device_signs_in_with_its_key_on_each_challenge() {
    let remote = on();
    let saved = RefCell::new(Saved::default());
    let code = remote.new_code(0).unwrap();
    let mut phone = Phone::new();
    let request = remote.claim(&code.code, "Pixel\n\u{7}  Chrome", phone.key(), 0).unwrap();
    assert_eq!(remote.collect(&request, 0), Collected::Waiting);
    assert_eq!(remote.requests(0).len(), 1);
    let device = remote.approve(&request, Scope::Manage, 0, |s| { *saved.borrow_mut() = s.clone(); Ok(()) }).unwrap();
    assert_eq!(device.name, "Pixel  Chrome");
    match remote.collect(&request, 1) {
        Collected::Approved { device, scope } => { assert_eq!(scope, Scope::Manage); phone.device = device }
        other => panic!("{other:?}"),
    }
    assert_eq!(remote.collect(&request, 1), Collected::Gone);
    // Only the public key is saved.
    assert_eq!(saved.borrow().paired[0].key, phone.key());
    assert_eq!(signs_in(&remote, &phone, None, 2, ok), Some((device.id.clone(), Scope::Manage)));
    // A signature is good for its own challenge only, and only for its own device id.
    assert_eq!(remote.authenticate(&phone.signed(CHALLENGE), "another", Reach::Remote, 2, ok), None);
    let other = pair(&remote, Scope::View, 3).1;
    let borrowed = phone.signed(CHALLENGE).replacen(&phone.device, &other.device, 1);
    assert_eq!(remote.authenticate(&borrowed, CHALLENGE, Reach::Remote, 3, ok), None);
    let stranger = Phone { device: device.id, ..Phone::new() };
    assert_eq!(signs_in(&remote, &stranger, None, 3, ok), None);
    for guess in ["", "guess", ":", &format!("{}:zz", phone.device)] {
        assert_eq!(remote.authenticate(guess, CHALLENGE, Reach::Remote, 3, ok), None);
    }
}

#[test]
fn a_claim_needs_a_usable_public_key() {
    let remote = on();
    let code = remote.new_code(0).unwrap();
    for public in ["", "04", "zz", &"00".repeat(65)[..129]] {
        let key = DeviceKey { kind: KeyKind::P256, public: public.into() };
        assert_eq!(remote.claim(&code.code, "x", key, 0), Err("KEY"));
    }
    // A refused key costs no try.
    assert!(remote.claim(&code.code, "x", key(), 0).is_ok());
}

#[test]
fn the_desktop_changes_what_a_device_may_do() {
    let remote = on();
    let (id, phone) = pair(&remote, Scope::View, 0);
    assert_eq!(remote.set_scope(&id, Scope::Manage, |_| Err("DISK")), Err("DISK"));
    assert_eq!(signs_in(&remote, &phone, None, 1, ok), Some((id.clone(), Scope::View)));
    remote.set_scope(&id, Scope::Manage, ok).unwrap();
    assert_eq!(signs_in(&remote, &phone, None, 2, ok), Some((id.clone(), Scope::Manage)));
    remote.set_scope(&id, Scope::View, ok).unwrap();
    assert_eq!(signs_in(&remote, &phone, None, 3, ok), Some((id.clone(), Scope::View)));
    assert_eq!(remote.set_scope("nobody", Scope::Manage, ok), Err("UNKNOWN"));
}

#[test]
fn devices_act_with_the_scope_they_were_approved_for() {
    let remote = on();
    for (scope, now) in [(Scope::View, 0), (Scope::Manage, 70_000)] {
        let (id, phone) = pair(&remote, scope, now);
        assert_eq!(signs_in(&remote, &phone, None, now, ok), Some((id.clone(), scope)));
        assert_eq!(remote.devices(now).iter().find(|d| d.id == id).unwrap().scope, scope);
    }
}

#[test]
fn denied_and_stale_requests() {
    let remote = on();
    let code = remote.new_code(0).unwrap();
    let request = remote.claim(&code.code, "x", key(), 0).unwrap();
    remote.deny(&request).unwrap();
    assert_eq!(remote.collect(&request, 1), Collected::Denied);
    assert_eq!(remote.approve(&request, Scope::View, 1, ok).unwrap_err(), "UNKNOWN");

    let code = remote.new_code(0).unwrap();
    let request = remote.claim(&code.code, "x", key(), 0).unwrap();
    assert_eq!(remote.collect(&request, REQUEST_TTL_MS), Collected::Gone);
}

#[test]
fn revoking_stops_the_device() {
    let remote = on();
    let (device, phone) = pair(&remote, Scope::Manage, 0);
    remote.revoke(&device, ok).unwrap();
    assert_eq!(signs_in(&remote, &phone, None, 1, ok), None);
    assert!(remote.devices(1).is_empty());
}

#[test]
fn turning_remote_off_stops_every_device_and_pending_pairing() {
    let remote = on();
    remote.easy_disable(ok).unwrap();
    let (_, phone) = pair(&remote, Scope::View, 0);
    let code = remote.new_code(0).unwrap();
    remote.disable(8080, ok);
    assert_eq!(remote.exposure.withdrawn.get(), 1);
    assert_eq!(signs_in(&remote, &phone, None, 1, ok), None);
    assert_eq!(remote.claim(&code.code, "x", key(), 1), Err("REMOTE_OFF"));
    // Devices stay paired for when it is turned on again.
    remote.enable(8080, ok);
    assert!(signs_in(&remote, &phone, None, 2, ok).is_some());
}

#[test]
fn idle_devices_expire_and_use_keeps_them() {
    let remote = on();
    let (_, phone) = pair(&remote, Scope::View, 0);
    let later = IDLE_EXPIRY_MS - 1;
    assert!(signs_in(&remote, &phone, None, later, ok).is_some());
    assert!(signs_in(&remote, &phone, None, later + IDLE_EXPIRY_MS - 1, ok).is_some());
    assert_eq!(signs_in(&remote, &phone, None, later + 2 * IDLE_EXPIRY_MS, ok), None);
}

#[test]
fn the_qr_holds_an_svg() {
    let svg = address_qr("https://pc.example.ts.net/").unwrap();
    assert!(svg.starts_with("<?xml") || svg.starts_with("<svg"));
}

/// Exposure that waits until the test lets it go, like a CLI waiting on the user.
struct Held(std::sync::Mutex<std::sync::mpsc::Receiver<()>>);

impl RemoteExposure for Held {
    type Text = String;
    fn expose(&self, _port: u16) -> std::result::Result<String, ExposeError<String>> {
        let _ = self.0.lock().unwrap().recv();
        Err(ExposeError::Consent("https://login.tailscale.com/f/serve?node=n".into()))
    }
    fn served(&self, port: u16) -> std::result::Result<String, ExposeError<String>> {
        self.expose(port)
    }
    fn tool(&self) -> String {
        "tailscale".into()
    }
    fn withdraw(&self, _port: u16) -> std::result::Result<(), ExposeError<String>> {
        Ok(())
    }
}

#[test]
fn a_slow_exposure_does_not_stop_status_or_sign_in() {
    let (release, wait) = std::sync::mpsc::channel();
    let remote = std::sync::Arc::new(Remote::new(Held(std::sync::Mutex::new(wait)), Saved::default(), keys()));
    let turning_on = { let remote = remote.clone(); std::thread::spawn(move || remote.enable(8080, ok)) };
    std::thread::sleep(std::time::Duration::from_millis(50));
    // Meanwhile everything else answers at once.
    assert!(!remote.status().enabled);
    assert_eq!(remote.authenticate("any:00", CHALLENGE, Reach::Remote, 0, ok), None);
    assert!(remote.devices(0).is_empty());
    release.send(()).unwrap();
    let status = turning_on.join().unwrap();
    assert!(!status.enabled);
    assert_eq!(status.problem, Some("CONSENT"));
    assert_eq!(status.detail.as_deref(), Some("https://login.tailscale.com/f/serve?node=n"));
}

fn easy() -> Remote<FakeExposure> {
    let remote = Remote::new(FakeExposure::default(), Saved::default(), keys());
    remote.easy_enable(ok).unwrap();
    remote
}

const SDP: &str = "v=0\r\na=fingerprint:sha-256 AB:CD\r\n";

#[test]
fn easy_connect_keeps_its_key_and_is_separate_from_private_connect() {
    let remote = easy();
    let setup = remote.easy().unwrap();
    assert_eq!(setup.key.len(), 64);
    assert_eq!(setup.relays.len(), DEFAULT_RELAYS.len());
    remote.easy_disable(ok).unwrap();
    assert_eq!(remote.easy(), None);
    assert_eq!(remote.easy_enable(ok).unwrap().key, setup.key);
    // The key rests in the key store, never in remote.json, and a restart reads the same one.
    assert!(!serde_json::to_string(&remote.lock().saved).unwrap().contains(&setup.key));
    // Private Connect stays off; pairing works through Easy Connect alone.
    assert!(!remote.status().enabled);
    assert!(remote.new_code(0).is_ok());
}

#[test]
fn pending_pairing_lasts_while_either_method_is_on() {
    let remote = easy();
    remote.enable(8080, ok);
    let code = remote.new_code(0).unwrap();
    remote.claim(&code.code, "phone", key(), 1).unwrap();
    remote.disable(8080, ok);
    assert_eq!(remote.requests(2).len(), 1);
    remote.easy_disable(ok).unwrap();
    assert!(remote.requests(2).is_empty());
}

#[test]
fn only_a_ticket_or_a_paired_key_is_let_in() {
    let remote = easy();
    assert_eq!(remote.admit("stranger", None, 0), Err("DENIED"));
    assert_eq!(remote.admit("stranger", Some("guess"), 0), Err("DENIED"));
    let ticket = remote.ticket(0).unwrap();
    assert_eq!(remote.admit("phone", Some(&ticket.ticket), 1), Ok(()));
    // The ticket pairs one device, by standing in for the code.
    let phone = Phone::new();
    let request = remote.claim(&ticket.ticket, "Android", phone.key(), 2).unwrap();
    assert_eq!(remote.claim(&ticket.ticket, "Other", key(), 3), Err("CODE_INVALID"));
    // Until it expires it still lets its device back in (a dropped link while waiting).
    assert_eq!(remote.admit("phone", Some(&ticket.ticket), 4), Ok(()));
    // Claimed at 2: it lets its device back in while the request waits (until 2 + REQUEST_TTL_MS).
    assert_eq!(remote.admit("phone", Some(&ticket.ticket), TICKET_TTL_MS), Ok(()));
    remote.approve(&request, Scope::View, 5, ok).unwrap();
    let Collected::Approved { device, .. } = remote.collect(&request, 6) else { panic!() };
    let phone = Phone { device: device.clone(), ..phone };
    // The first peer sign-in binds the peer key; then the device signs in over a peer link only with it.
    assert_eq!(signs_in(&remote, &phone, Some("phone"), 7, ok), Some((device.clone(), Scope::View)));
    assert_eq!(signs_in(&remote, &phone, Some("thief"), 8, ok), None);
    assert_eq!(remote.admit("phone", None, TICKET_TTL_MS + 1), Ok(()));
    // Private Connect is off, so the device is not let in over the private address.
    assert_eq!(signs_in(&remote, &phone, None, 9, ok), None);
    // Revoked: the key is no longer let in.
    remote.revoke(&device, ok).unwrap();
    assert_eq!(remote.admit("phone", None, 10), Err("DENIED"));
    assert_eq!(remote.admit("phone", Some(&ticket.ticket), 2 + REQUEST_TTL_MS), Err("DENIED"));
}

#[tokio::test]
async fn execution_access_tracks_the_bound_device_and_does_not_revive_after_downgrade() {
    let remote = easy();
    let ticket = remote.ticket(0).unwrap();
    let phone = claim_and_collect(&remote, &ticket.ticket, Scope::Manage, 1);
    let id = &phone.device;
    assert!(remote.runtime_access(id, "a", 2).is_err());
    signs_in(&remote, &phone, Some("a"), 3, ok).unwrap();
    assert!(remote.runtime_access(id, "b", 4).is_err());
    let access = || remote.runtime_access(id, "a", 4).unwrap();
    let ended = |a: RuntimeAccess| tokio::time::timeout(std::time::Duration::from_millis(100), a.ended(|| 4));
    let first = access();
    assert!(remote.set_scope(id, Scope::View, |_| Err("WRITE")).is_err());
    assert!(first.0.has_changed().is_ok());
    remote.set_scope(id, Scope::View, ok).unwrap();
    assert!(remote.runtime_access(id, "a", 4).is_err());
    remote.set_scope(id, Scope::Manage, ok).unwrap();
    ended(first).await.unwrap();
    access().ended(|| 3 + IDLE_EXPIRY_MS).await;
    let second = access();
    assert!(remote.easy_disable(|_| Err("WRITE")).is_err());
    ended(second).await.unwrap();
    remote.easy_enable(ok).unwrap();
    let third = access();
    remote.revoke(id, ok).unwrap();
    ended(third).await.unwrap();
}

#[test]
fn a_key_binding_that_cannot_be_saved_signs_nobody_in() {
    let remote = easy();
    let ticket = remote.ticket(0).unwrap();
    let phone = claim_and_collect(&remote, &ticket.ticket, Scope::View, 1);
    assert_eq!(signs_in(&remote, &phone, Some("phone"), 2, |_| Err("WRITE")), None);
    assert!(signs_in(&remote, &phone, Some("phone"), 3, ok).is_some());
}

#[test]
fn offers_are_rate_limited_and_need_easy_connect_on() {
    let remote = easy();
    let ticket = remote.ticket(0).unwrap();
    // Strangers are refused without using up the budget a paired device or ticket needs.
    for _ in 0..100 {
        assert_eq!(remote.admit("stranger", None, 0), Err("DENIED"));
    }
    for _ in 0..OFFERS_PER_MINUTE {
        assert_eq!(remote.admit("phone", Some(&ticket.ticket), 0), Ok(()));
    }
    assert_eq!(remote.admit("phone", Some(&ticket.ticket), 1), Err("BUSY"));
    assert_eq!(remote.admit("phone", Some(&ticket.ticket), 60_001), Ok(()));
    // Refusals sent back are limited too.
    for _ in 0..REFUSALS_PER_MINUTE {
        assert!(remote.may_refuse(0));
    }
    assert!(!remote.may_refuse(1));
    assert!(remote.may_refuse(60_001));
    remote.easy_disable(ok).unwrap();
    assert_eq!(remote.admit("phone", None, 60_002), Err("REMOTE_OFF"));
    assert_eq!(remote.ticket(0), Err("REMOTE_OFF"));
}

#[test]
fn only_a_paired_device_hears_that_this_computer_is_there() {
    let remote = easy();
    let ask = Ask::parse(r#"{"v":1,"type":"ask","session":"s1"}"#).unwrap();
    let here: serde_json::Value = serde_json::from_str(&ask.here(Some("0.9.1"))).unwrap();
    assert_eq!(here, serde_json::json!({"v":1,"type":"here","session":"s1","version":"0.9.1"}));
    for other in [r#"{"v":1,"type":"offer","session":"s1","sdp":"x"}"#, r#"{"v":1,"type":"ask","session":""}"#, r#"{"v":1,"type":"ask"}"#, "x",
        r#"{"v":1,"type":"ask","session":7}"#, &format!(r#"{{"v":1,"type":"ask","session":"{}"}}"#, "s".repeat(65))] {
        assert_eq!(Ask::parse(other), None, "{other}");
    }
    let more = Ask::parse(r#"{"v":1,"type":"ask","session":"s1","run":"rm -rf /","version":"9"}"#).unwrap();
    assert_eq!(more, ask, "what it does not know of is left out");
    let hostile = Ask { session: r#"","version":"9"#.into() };
    let here: serde_json::Value = serde_json::from_str(&hostile.here(None)).unwrap();
    assert_eq!((&here["session"], &here["version"]), (&hostile.session.into(), &serde_json::Value::Null), "the session goes back as text");
    let (_, phone) = pair(&remote, Scope::View, 1);
    assert!(!remote.knows("phone", 2), "its key is not known before it signed in over the link");
    assert!(signs_in(&remote, &phone, Some("phone"), 3, ok).is_some());
    assert!(remote.knows("phone", 4));
    assert_eq!(remote.peers(4), ["phone"]);
    assert!(remote.peers(4 + 2 * IDLE_EXPIRY_MS).is_empty());
    assert!(!remote.knows("stranger", 4));
    assert!(!remote.knows("phone", 4 + 2 * IDLE_EXPIRY_MS));
    remote.easy_disable(ok).unwrap();
    assert!(!remote.knows("phone", 5));
    assert!(remote.peers(5).is_empty());
}

#[test]
fn offers_are_read_strictly() {
    let good = format!(r#"{{"v":1,"type":"offer","session":"s1","sdp":{}}}"#, serde_json::json!(SDP));
    let offer = Offer::parse(&good).unwrap();
    assert_eq!(offer.ticket, None);
    assert!(offer.answer("x").contains(r#""session":"s1""#));
    assert_eq!(Offer::parse(&good.replace(r#""v":1"#, r#""v":2"#)), Err("OUTDATED"));
    assert_eq!(Offer::parse(&good.replace("fingerprint", "nothing")), Err("BAD"));
    assert_eq!(Offer::parse(&good.replace("offer", "answer")), Err("BAD"));
    assert_eq!(Offer::parse("not json"), Err("BAD"));
    // Late candidates are their own message, read just as strictly.
    let late = Candidates::text("s1", &["candidate:1 1 udp 1 10.0.0.2 5000 typ host".into()]);
    assert_eq!(Candidates::parse(&late).map(|c| c.candidates.len()), Some(1));
    assert_eq!(Candidates::parse(&good), None);
    assert_eq!(Candidates::parse(&late.replace("candidate:1", "a=evil")), None);
}

#[test]
fn the_link_keeps_its_secrets_after_the_hash() {
    let link = easy_link("https://me.github.io/loom/#old", "ab", "cd", &["wss://r.example/x".into()], None);
    assert_eq!(link, "https://me.github.io/loom/#h=ab&t=cd&r=wss%3A%2F%2Fr.example%2Fx");
    let named = easy_link("https://me.github.io/loom/", "ab", "cd", &["wss://r.example".into()], Some("집 PC\n&t=x"));
    assert_eq!(named, "https://me.github.io/loom/#h=ab&t=cd&r=wss%3A%2F%2Fr.example&n=%EC%A7%91%20PC%26t%3Dx");
}

#[test]
fn only_view_and_manage_are_valid_device_scopes() {
    for scope in [Scope::View, Scope::Manage] {
        let encoded = serde_json::to_value(scope).unwrap();
        assert_eq!(serde_json::from_value::<Scope>(encoded).unwrap(), scope);
    }
    assert!(serde_json::from_str::<Scope>(r#""input""#).is_err());
}

#[test]
fn easy_connect_key_survives_a_restart_and_a_store_that_cannot_read_is_never_overwritten() {
    let store = keys();
    let first = Remote::new(FakeExposure::default(), Saved::default(), store.clone());
    let key = first.easy_enable(ok).unwrap().key;
    let restarted = Remote::new(FakeExposure::default(), Saved { easy: true, ..Saved::default() }, store);
    assert_eq!(restarted.easy().unwrap().key, key);

    struct Locked;
    impl KeyStore for Locked {
        fn get(&self, _: &str) -> Result<Option<[u8; 32]>> { Err("KEY_STORE") }
        fn set(&self, _: &str, _: &[u8; 32]) -> Result<()> { panic!("a key that could not be read is replaced") }
        fn protection(&self) -> Option<loom_contract::KeyProtection> { Some(loom_contract::KeyProtection::Os) }
    }
    let locked = Remote::new(FakeExposure::default(), Saved { easy: true, ..Saved::default() }, Arc::new(Locked));
    assert_eq!(locked.easy(), None);
    assert_eq!(locked.easy_enable(ok), Err("KEY_STORE"));
}

#[test]
fn easy_connect_picks_up_its_key_once_the_store_answers() {
    /// A store that cannot answer until it is unlocked, then keeps one key.
    struct Later(std::sync::atomic::AtomicBool, Keys);
    impl KeyStore for Later {
        fn get(&self, name: &str) -> Result<Option<[u8; 32]>> {
            if self.0.load(std::sync::atomic::Ordering::SeqCst) { self.1.get(name) } else { Err("KEY_STORE") }
        }
        fn set(&self, name: &str, key: &[u8; 32]) -> Result<()> { self.1.set(name, key) }
        fn protection(&self) -> Option<loom_contract::KeyProtection> { Some(loom_contract::KeyProtection::Os) }
    }
    let store = Arc::new(Later(false.into(), Keys::default()));
    store.1.set(EASY_KEY, &[5; 32]).unwrap();
    let remote = Remote::new(FakeExposure::default(), Saved { easy: true, ..Saved::default() }, store.clone());
    assert_eq!(remote.easy(), None);
    store.0.store(true, std::sync::atomic::Ordering::SeqCst);
    assert_eq!(remote.easy().unwrap().key, "05".repeat(32));
}

#[test]
fn turning_off_says_when_the_exposure_could_not_be_taken_back() {
    let remote = Remote::new(FakeExposure { refuse_withdraw: Some(ExposeError::Failed("no daemon".into())), ..Default::default() }, Saved::default(), keys());
    remote.enable(8080, ok);
    let status = remote.disable(8080, ok);
    assert!(!status.enabled);
    assert_eq!(status.host, None);
    assert_eq!((status.problem, status.detail.as_deref()), (Some("WITHDRAW"), Some("no daemon")));
}

#[test]
fn a_check_shows_what_is_served_now() {
    let remote = on();
    assert_eq!(remote.host().as_deref(), Some("pc.example.ts.net"));
    // Tailscale went away after turning on: the address goes, remote access stays on.
    *remote.exposure.refuse.borrow_mut() = Some(ExposeError::Stopped);
    let status = remote.check(8080);
    assert!(status.enabled);
    assert_eq!((status.host, status.problem), (None, Some("STOPPED")));
    assert_eq!(remote.host(), None);
    // Back again: the address returns.
    *remote.exposure.refuse.borrow_mut() = None;
    assert_eq!(remote.check(8080).host.as_deref(), Some("pc.example.ts.net"));
    // A read that only failed (a timeout, say) keeps the address and shows why.
    *remote.exposure.refuse.borrow_mut() = Some(ExposeError::Failed("slow".into()));
    let status = remote.check(8080);
    assert_eq!((status.host.as_deref(), status.problem), (Some("pc.example.ts.net"), Some("FAILED")));
    assert_eq!(remote.host().as_deref(), Some("pc.example.ts.net"));
}

#[test]
fn an_address_is_asked_for_until_the_tool_is_up_and_not_where_only_the_user_can_help() {
    let left_on = || Remote::new(FakeExposure::default(), Saved { enabled: true, ..Saved::default() }, keys());
    let remote = left_on();
    *remote.exposure.refuse.borrow_mut() = Some(ExposeError::Stopped);
    let waits: Vec<u64> = (0..7).map(|tries| remote.restore(8080, tries).unwrap().as_secs()).collect();
    assert_eq!(waits, [2, 4, 8, 16, 32, 60, 60]);
    *remote.exposure.refuse.borrow_mut() = None;
    assert_eq!(remote.restore(8080, 7), None);
    assert_eq!(remote.host().as_deref(), Some("pc.example.ts.net"));
    // Found gone while it was looked at: asked for again, and back by itself.
    *remote.exposure.refuse.borrow_mut() = Some(ExposeError::Stopped);
    remote.check(8080);
    assert!(remote.restore(8080, 0).is_some());
    *remote.exposure.refuse.borrow_mut() = None;
    remote.restore(8080, 1);
    assert!(remote.host().is_some());
    // What the user turned off in the tool stays off, and what they set up stays theirs.
    for error in [ExposeError::Gone, ExposeError::Taken] {
        *remote.exposure.refuse.borrow_mut() = Some(error);
        remote.check(8080);
        *remote.exposure.refuse.borrow_mut() = None;
        assert_eq!(remote.restore(8080, 0), None);
        assert_eq!(remote.host(), None);
        remote.check(8080);
    }
    remote.disable(8080, ok);
    assert_eq!((remote.restore(8080, 0), remote.host()), (None, None));
}

#[test]
fn a_device_shows_the_way_it_last_came_in() {
    let remote = on();
    remote.easy_enable(ok).unwrap();
    let (id, phone) = pair(&remote, Scope::View, 0);
    let way = |remote: &Remote<FakeExposure>| remote.devices(1).into_iter().find(|d| d.id == id).unwrap().way;
    assert_eq!(way(&remote), None);
    signs_in(&remote, &phone, None, 1, ok).unwrap();
    assert_eq!(way(&remote), Some(Way::Private));
    // A change of way is saved at once, not only with the hourly last-seen.
    let saved = RefCell::new(None);
    signs_in(&remote, &phone, Some("peer-key"), 2, |s| { *saved.borrow_mut() = Some(s.clone()); Ok(()) }).unwrap();
    assert_eq!(way(&remote), Some(Way::Easy));
    assert_eq!(saved.borrow().as_ref().unwrap().paired[0].way, Some(Way::Easy));
    // Loopback on this computer is no way in for a device: the last way stays.
    remote.authenticate(&phone.signed(CHALLENGE), CHALLENGE, Reach::Local, 3, ok).unwrap();
    assert_eq!(way(&remote), Some(Way::Easy));
}
