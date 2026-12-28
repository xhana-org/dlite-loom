//! The other desktops this computer reaches over Easy Connect: where each is, and the two keys this
//! computer has for it. The link key signs and encrypts the negotiation over the relays; the sign-in
//! key is what the desktop pairs. Keys rest in the [`KeyStore`], the rest in `known-desktops.json`;
//! neither is in the webview's storage, which may be cleared at any time.
//!
//! Every change that is saved is written first and takes effect only once the write succeeds.

use aws_lc_rs::{
    agreement::{self, ECDH_P256},
    encoding::{AsBigEndian, EcPrivateKeyBin, EcPublicKeyUncompressedBin},
    rand::{self, SystemRandom},
    signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair},
};
use loom_contract::KeyStore;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

pub type Result<T> = std::result::Result<T, &'static str>;
type Save = Box<dyn Fn(&[Desktop]) -> Result<()> + Send + Sync>;

/// `known-desktops.json` is a list of these, the one linked last first.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Desktop {
    /// Its Easy Connect public key (hex), which names it.
    pub host: String,
    pub relays: Vec<String>,
    /// The link's one-time ticket, until it is used.
    #[serde(default)]
    pub ticket: Option<String>,
    /// The device id it approved this computer as.
    #[serde(default)]
    pub device: Option<String>,
    /// The runtime there that the user chose to run seats on.
    #[serde(default)]
    pub runtime: Option<String>,
}

pub struct KnownDesktops {
    list: Mutex<Vec<Desktop>>,
    keys: Arc<dyn KeyStore + Send + Sync>,
    /// One key is made at a time, so two asks never make two. Not `list`: the key store may wait
    /// for the user.
    making: Mutex<()>,
    save: Save,
}

fn lock<T>(of: &Mutex<T>) -> MutexGuard<'_, T> {
    of.lock().unwrap_or_else(PoisonError::into_inner)
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn is_hex(text: &str, chars: std::ops::RangeInclusive<usize>) -> bool {
    chars.contains(&text.len()) && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn link_name(host: &str) -> String {
    format!("desktop-{host}-link")
}

fn sign_name(host: &str) -> String {
    format!("desktop-{host}-sign")
}

/// 32 random bytes: a secp256k1 key (one outside the curve's range is too unlikely to matter).
fn new_link_key() -> Result<[u8; 32]> {
    let mut key = [0; 32];
    rand::fill(&mut key).map_err(|_| "RANDOM")?;
    Ok(key)
}

fn new_sign_key() -> Result<[u8; 32]> {
    let key = agreement::PrivateKey::generate(&ECDH_P256).map_err(|_| "RANDOM")?;
    let bytes: EcPrivateKeyBin = key.as_be_bytes().map_err(|_| "RANDOM")?;
    bytes.as_ref().try_into().map_err(|_| "RANDOM")
}

fn public_of(key: &[u8; 32]) -> Option<[u8; 65]> {
    let private = agreement::PrivateKey::from_private_key(&ECDH_P256, key).ok()?;
    let public: EcPublicKeyUncompressedBin = private.compute_public_key().ok()?.as_be_bytes().ok()?;
    public.as_ref().try_into().ok()
}

impl KnownDesktops {
    pub fn new(list: Vec<Desktop>, keys: Arc<dyn KeyStore + Send + Sync>, save: Save) -> Self {
        Self { list: Mutex::new(list), keys, making: Mutex::default(), save }
    }

    pub fn list(&self) -> Vec<Desktop> {
        lock(&self.list).clone()
    }

    fn change<T>(&self, change: impl FnOnce(&mut Vec<Desktop>) -> Result<T>) -> Result<T> {
        let mut list = lock(&self.list);
        let mut next = list.clone();
        let made = change(&mut next)?;
        if next != *list {
            (self.save)(&next)?;
            *list = next;
        }
        Ok(made)
    }

    fn change_one(&self, host: &str, change: impl FnOnce(&mut Desktop)) -> Result<()> {
        self.change(|list| {
            change(list.iter_mut().find(|d| d.host == host).ok_or("HOST")?);
            Ok(())
        })
    }

    /// Takes a desktop's link and puts it first. One known already keeps its keys and its pairing.
    pub fn add(&self, host: String, relays: Vec<String>, ticket: Option<String>) -> Result<()> {
        let relays_fit = !relays.is_empty() && relays.iter().all(|r| r.starts_with("wss://") || r.starts_with("ws://"));
        if !is_hex(&host, 64..=64) || !relays_fit || ticket.as_ref().is_some_and(|t| !is_hex(t, 1..=64)) {
            return Err("LINK");
        }
        self.change(|list| {
            let known = list.iter().position(|d| d.host == host).map(|at| list.remove(at));
            let (device, runtime) = known.map_or((None, None), |d| (d.device, d.runtime));
            list.insert(0, Desktop { host, relays, ticket, device, runtime });
            Ok(())
        })
    }

    /// Forgets `ticket`, used or refused; a newer link's stays.
    pub fn spend(&self, host: &str, ticket: &str) -> Result<()> {
        self.change_one(host, |d| {
            if d.ticket.as_deref() == Some(ticket) {
                d.ticket = None;
            }
        })
    }

    /// The user chose to run seats on `runtime`, which is on this desktop and no other.
    pub fn set_runtime(&self, host: &str, runtime: String) -> Result<()> {
        self.change_one(host, |d| d.runtime = Some(runtime))
    }

    /// The key kept under `name`, made the first time. One that cannot be read is an error, never replaced.
    fn key(&self, name: &str, make: fn() -> Result<[u8; 32]>) -> Result<[u8; 32]> {
        let _one = lock(&self.making);
        if let Some(key) = self.keys.get(name)? {
            return Ok(key);
        }
        let key = make()?;
        self.keys.set(name, &key)?;
        Ok(key)
    }

    fn known(&self, host: &str) -> Result<Desktop> {
        lock(&self.list).iter().find(|d| d.host == host).cloned().ok_or("HOST")
    }

    /// The key (hex) this computer negotiates with the desktop by.
    pub fn link_key(&self, host: &str) -> Result<String> {
        self.known(host)?;
        Ok(hex(&self.key(&link_name(host), new_link_key)?))
    }

    /// The public half (hex) of the sign-in key, for the desktop to pair.
    pub fn public_key(&self, host: &str) -> Result<String> {
        self.known(host)?;
        public_of(&self.key(&sign_name(host), new_sign_key)?).map(|public| hex(&public)).ok_or("KEY_STORE")
    }

    /// The desktop approved the sign-in key as `device`.
    pub fn approved(&self, host: &str, device: String) -> Result<()> {
        self.change_one(host, |d| d.device = Some(device))
    }

    /// The credential for a connection that opened with `challenge`, `<device>:<signature hex>`; None
    /// while the desktop has not approved this computer.
    pub fn sign(&self, host: &str, challenge: &str) -> Result<Option<String>> {
        let Some(device) = self.known(host)?.device else { return Ok(None) };
        let Some(key) = self.keys.get(&sign_name(host))? else { return Ok(None) };
        let public = public_of(&key).ok_or("KEY_STORE")?;
        let pair = EcdsaKeyPair::from_private_key_and_public_key(&ECDSA_P256_SHA256_FIXED_SIGNING, &key, &public)
            .map_err(|_| "KEY_STORE")?;
        let signature = pair.sign(&SystemRandom::new(), challenge.as_bytes()).map_err(|_| "KEY_STORE")?;
        Ok(Some(format!("{device}:{}", hex(signature.as_ref()))))
    }

    /// The desktop no longer knows this computer: the next pairing is with a new key.
    pub fn unpaired(&self, host: &str) -> Result<()> {
        self.change_one(host, |d| d.device = None)?;
        let _one = lock(&self.making);
        self.keys.set(&sign_name(host), &new_sign_key()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use aws_lc_rs::signature::{ECDSA_P256_SHA256_FIXED, UnparsedPublicKey};
    use loom_contract::KeyProtection;
    use std::collections::HashMap;

    #[derive(Default)]
    struct Keys(Mutex<HashMap<String, [u8; 32]>>);
    impl KeyStore for Keys {
        fn get(&self, name: &str) -> Result<Option<[u8; 32]>> { Ok(lock(&self.0).get(name).copied()) }
        fn set(&self, name: &str, key: &[u8; 32]) -> Result<()> {
            lock(&self.0).insert(name.to_owned(), *key);
            Ok(())
        }
        fn protection(&self) -> Option<KeyProtection> { None }
    }

    fn relays() -> Vec<String> {
        vec!["wss://relay.example".into()]
    }

    fn bytes(hex: &str) -> Vec<u8> {
        (0..hex.len()).step_by(2).map(|at| u8::from_str_radix(&hex[at..at + 2], 16).unwrap()).collect()
    }

    #[test]
    fn each_desktop_has_its_own_keys_and_outlives_a_restart() {
        let (keys, disk) = (Arc::new(Keys::default()), Arc::new(Mutex::new(Vec::new())));
        let open = || {
            let to = disk.clone();
            KnownDesktops::new(lock(&disk).clone(), keys.clone(), Box::new(move |list| { *lock(&to) = list.to_vec(); Ok(()) }))
        };
        let (a, b) = ("a".repeat(64), "b".repeat(64));
        let desktops = open();
        assert_eq!(desktops.link_key(&a), Err("HOST"));
        desktops.add(a.clone(), relays(), Some("aa".into())).unwrap();
        desktops.add(b.clone(), relays(), None).unwrap();
        let link = desktops.link_key(&a).unwrap();
        assert_ne!(link, desktops.link_key(&b).unwrap());
        let public = desktops.public_key(&a).unwrap();
        assert_ne!(public, desktops.public_key(&b).unwrap());
        assert_eq!(desktops.sign(&a, "nonce"), Ok(None));
        desktops.approved(&a, "d1".into()).unwrap();

        // A new link to a paired desktop keeps the pairing; an older ticket spent leaves the new one.
        let desktops = open();
        desktops.add(a.clone(), relays(), Some("cc".into())).unwrap();
        desktops.spend(&a, "aa").unwrap();
        assert_eq!(desktops.list()[0].ticket.as_deref(), Some("cc"));
        desktops.spend(&a, "cc").unwrap();
        assert_eq!(desktops.list()[0].ticket, None);
        assert_eq!((desktops.link_key(&a).unwrap(), desktops.public_key(&a).unwrap()), (link, public.clone()));
        let credential = desktops.sign(&a, "nonce").unwrap().unwrap();
        let (device, signature) = credential.split_once(':').unwrap();
        assert_eq!(device, "d1");
        UnparsedPublicKey::new(&ECDSA_P256_SHA256_FIXED, bytes(&public)).verify(b"nonce", &bytes(signature)).unwrap();

        desktops.unpaired(&a).unwrap();
        assert_eq!(desktops.sign(&a, "nonce"), Ok(None));
        assert_ne!(desktops.public_key(&a).unwrap(), public);
        // No key is ever in the record.
        assert!(!format!("{:?}", lock(&disk)).contains(&desktops.link_key(&a).unwrap()));
    }

    #[test]
    fn a_bad_link_or_a_failed_write_changes_nothing() {
        let desktops = KnownDesktops::new(Vec::new(), Arc::new(Keys::default()), Box::new(|_| Err("WRITE")));
        let host = "a".repeat(64);
        for (host, relays, ticket) in [
            ("A".repeat(64), relays(), None),
            (host.clone(), vec![], None),
            (host.clone(), vec!["https://relay.example".into()], None),
            (host.clone(), relays(), Some("zz".into())),
        ] {
            assert_eq!(desktops.add(host, relays, ticket), Err("LINK"));
        }
        assert_eq!(desktops.add(host, relays(), None), Err("WRITE"));
        assert_eq!(desktops.list(), []);
    }
}
