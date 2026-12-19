//! Web Push for [`PushTransport`]: RFC 8291 message encryption (aes128gcm), RFC 8292 VAPID
//! signing, and a sender that can only reach the browsers' push services.
//!
//! What a subscription names is never trusted as an address (SSRF): the endpoint must be https
//! on its default port, with no user info and a host name (not an IP) from [`PUSH_SERVICES`];
//! every address the name resolves to must be public, and the connection goes to exactly those
//! addresses while TLS still checks the name. No proxy, no redirects, short timeouts, and the
//! response body is never read.

use aws_lc_rs::{
    aead::{AES_128_GCM, Aad, LessSafeKey, Nonce, UnboundKey},
    agreement::{self, ECDH_P256, UnparsedPublicKey},
    encoding::{AsBigEndian, EcPrivateKeyBin, EcPublicKeyUncompressedBin},
    hkdf::{HKDF_SHA256, KeyType, Salt},
    rand::{SecureRandom, SystemRandom},
    signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use loom_contract::{PushSent, PushTarget, PushTransport};
use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

/// The push services browsers use: Chrome/Android (FCM), Safari (Apple), Firefox (Mozilla),
/// Edge (Windows). A leading dot matches any name under it.
pub const PUSH_SERVICES: [&str; 5] =
    ["fcm.googleapis.com", "web.push.apple.com", ".push.apple.com", "updates.push.services.mozilla.com", ".notify.windows.com"];
const CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
const TIMEOUT: Duration = Duration::from_secs(15);
/// A VAPID token is good for this long (RFC 8292 allows at most a day).
const TOKEN_S: u64 = 12 * 60 * 60;
/// The single record's size field; a payload is far smaller.
const RECORD_SIZE: u32 = 4096;
/// The most a payload may be: one record minus the padding delimiter and the tag.
pub const MAX_PAYLOAD: usize = 3993;

#[derive(Default)]
pub struct WebPush;

impl PushTransport for WebPush {
    fn new_key(&self) -> Option<[u8; 32]> {
        let key = agreement::PrivateKey::generate(&ECDH_P256).ok()?;
        let bytes: EcPrivateKeyBin = key.as_be_bytes().ok()?;
        bytes.as_ref().try_into().ok()
    }

    fn public_key(&self, key: &[u8; 32]) -> Option<[u8; 65]> {
        public_of(key)
    }

    fn accepts(&self, target: PushTarget<&str>) -> bool {
        endpoint(target.endpoint).is_some() && keys(target).is_some()
    }

    fn send(&self, key: &[u8; 32], subject: &str, target: PushTarget<&str>, payload: &[u8], ttl_s: u32)
        -> impl Future<Output = PushSent> + Send {
        // Everything that does not need the network is done here, so the future owns its inputs.
        let prepared = prepare(key, subject, target, payload, now_s());
        async move {
            let Some(request) = prepared else { return PushSent::Refused };
            deliver(request, ttl_s).await
        }
    }
}

fn now_s() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn public_of(key: &[u8; 32]) -> Option<[u8; 65]> {
    let private = agreement::PrivateKey::from_private_key(&ECDH_P256, key).ok()?;
    let public: EcPublicKeyUncompressedBin = private.compute_public_key().ok()?.as_be_bytes().ok()?;
    public.as_ref().try_into().ok()
}

/// An endpoint pushes may go to: its URL and host name.
#[derive(Debug, PartialEq, Eq)]
struct Endpoint {
    url: String,
    host: String,
}

fn endpoint(text: &str) -> Option<Endpoint> {
    if text.len() > 2048 {
        return None;
    }
    let url = reqwest::Url::parse(text).ok()?;
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return None;
    }
    let host = url.host_str()?.to_ascii_lowercase();
    if host.starts_with('[') || host.parse::<IpAddr>().is_ok() {
        return None;
    }
    let known = PUSH_SERVICES.iter().any(|service| match service.starts_with('.') {
        true => host.len() > service.len() && host.ends_with(service),
        false => host == *service,
    });
    known.then(|| Endpoint { url: url.to_string(), host })
}

/// The subscription's keys: the browser's public key and its auth secret.
fn keys(target: PushTarget<&str>) -> Option<([u8; 65], [u8; 16])> {
    let public: [u8; 65] = B64.decode(target.p256dh).ok()?.try_into().ok()?;
    let auth: [u8; 16] = B64.decode(target.auth).ok()?.try_into().ok()?;
    (public[0] == 4).then_some((public, auth))
}

/// Whether an address is on the public internet: none of the private, shared, loopback,
/// link-local, multicast, documentation or reserved ranges, and no IPv4 hidden in IPv6.
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => public_v4(v4),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return public_v4(v4);
            }
            let s = v6.segments();
            // Global unicast only (2000::/3), less documentation, Teredo, 6to4 and ORCHID-style
            // ranges that carry or stand for other addresses.
            (s[0] & 0xe000) == 0x2000
                && !(s[0] == 0x2001 && s[1] == 0x0db8)
                && !(s[0] == 0x2001 && s[1] == 0)
                && !(s[0] == 0x2001 && (s[1] & 0xfff0) == 0x0010)
                && !(s[0] == 0x2001 && (s[1] & 0xfff0) == 0x0020)
                && s[0] != 0x2002
                && v6 != Ipv6Addr::UNSPECIFIED
        }
    }
}

fn public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || a == 10
        || a == 127
        || (a == 100 && (64..128).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..32).contains(&b))
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 192 && b == 88 && c == 99)
        || (a == 192 && b == 168)
        || (a == 198 && (18..20).contains(&b))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113)
        || a >= 224)
}

/// A push ready to go but for the network.
struct Request {
    endpoint: Endpoint,
    body: Vec<u8>,
    authorization: String,
}

fn prepare(key: &[u8; 32], subject: &str, target: PushTarget<&str>, payload: &[u8], now: u64) -> Option<Request> {
    let endpoint = endpoint(target.endpoint)?;
    let (ua_public, auth) = keys(target)?;
    let rng = SystemRandom::new();
    let mut salt = [0u8; 16];
    rng.fill(&mut salt).ok()?;
    let ephemeral = agreement::PrivateKey::generate(&ECDH_P256).ok()?;
    let body = encrypt(&ephemeral, &salt, &ua_public, &auth, payload)?;
    let authorization = vapid(key, &audience(&endpoint.url)?, subject, now + TOKEN_S)?;
    Some(Request { endpoint, body, authorization })
}

/// The origin of a push endpoint, which a VAPID token is made for.
fn audience(url: &str) -> Option<String> {
    let url = reqwest::Url::parse(url).ok()?;
    Some(url.origin().ascii_serialization())
}

struct Len(usize);
impl KeyType for Len {
    fn len(&self) -> usize {
        self.0
    }
}

fn hkdf<const N: usize>(salt: &[u8], ikm: &[u8], info: &[&[u8]]) -> Option<[u8; N]> {
    let prk = Salt::new(HKDF_SHA256, salt).extract(ikm);
    let mut out = [0u8; N];
    prk.expand(info, Len(N)).ok()?.fill(&mut out).ok()?;
    Some(out)
}

/// RFC 8291: one aes128gcm record for the browser holding `ua_public` and `auth`, from the
/// sender's one-time key `ephemeral` and a random `salt`.
fn encrypt(ephemeral: &agreement::PrivateKey, salt: &[u8; 16], ua_public: &[u8; 65], auth: &[u8; 16], payload: &[u8]) -> Option<Vec<u8>> {
    if payload.len() > MAX_PAYLOAD {
        return None;
    }
    let as_public: EcPublicKeyUncompressedBin = ephemeral.compute_public_key().ok()?.as_be_bytes().ok()?;
    let as_public = as_public.as_ref();
    let ecdh: Vec<u8> = agreement::agree(ephemeral, UnparsedPublicKey::new(&ECDH_P256, ua_public), (), |secret| Ok(secret.to_vec())).ok()?;
    let ikm: [u8; 32] = hkdf(auth, &ecdh, &[b"WebPush: info\0", ua_public, as_public])?;
    let cek: [u8; 16] = hkdf(salt, &ikm, &[b"Content-Encoding: aes128gcm\0"])?;
    let nonce: [u8; 12] = hkdf(salt, &ikm, &[b"Content-Encoding: nonce\0"])?;

    let mut record = Vec::with_capacity(payload.len() + 17);
    record.extend_from_slice(payload);
    record.push(2); // the last (and only) record's padding delimiter
    let key = LessSafeKey::new(UnboundKey::new(&AES_128_GCM, &cek).ok()?);
    key.seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::empty(), &mut record).ok()?;

    let mut body = Vec::with_capacity(16 + 4 + 1 + as_public.len() + record.len());
    body.extend_from_slice(salt);
    body.extend_from_slice(&RECORD_SIZE.to_be_bytes());
    body.push(as_public.len() as u8);
    body.extend_from_slice(as_public);
    body.extend_from_slice(&record);
    Some(body)
}

/// RFC 8292: the `Authorization` header, a VAPID token signed with `key` plus its public key.
fn vapid(key: &[u8; 32], audience: &str, subject: &str, expires: u64) -> Option<String> {
    let public = public_of(key)?;
    let pair = EcdsaKeyPair::from_private_key_and_public_key(&ECDSA_P256_SHA256_FIXED_SIGNING, key, &public).ok()?;
    let header = B64.encode(br#"{"typ":"JWT","alg":"ES256"}"#);
    let claims = B64.encode(serde_json::json!({"aud": audience, "exp": expires, "sub": subject}).to_string());
    let signed = format!("{header}.{claims}");
    let signature = pair.sign(&SystemRandom::new(), signed.as_bytes()).ok()?;
    Some(format!("vapid t={signed}.{}, k={}", B64.encode(signature.as_ref()), B64.encode(public)))
}

/// The public addresses `host` resolves to; none if any of them is not public.
async fn addresses(host: &str) -> Option<Vec<SocketAddr>> {
    let found: Vec<SocketAddr> = tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::lookup_host((host, 443))).await.ok()?.ok()?.collect();
    (!found.is_empty() && found.iter().all(|a| is_public(a.ip()))).then_some(found)
}

async fn deliver(request: Request, ttl_s: u32) -> PushSent {
    let Some(addresses) = addresses(&request.endpoint.host).await else { return PushSent::Refused };
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(TIMEOUT)
        .resolve_to_addrs(&request.endpoint.host, &addresses)
        .build();
    let Ok(client) = client else { return PushSent::Failed };
    let sent = client
        .post(&request.endpoint.url)
        .header("TTL", ttl_s.to_string())
        .header("Urgency", "normal")
        .header("Content-Encoding", "aes128gcm")
        .header("Content-Type", "application/octet-stream")
        .header("Authorization", request.authorization)
        .body(request.body)
        .send()
        .await;
    match sent {
        Ok(response) => outcome(response.status().as_u16()),
        Err(_) => PushSent::Failed,
    }
}

fn outcome(status: u16) -> PushSent {
    match status {
        200..=299 => PushSent::Delivered,
        404 | 410 => PushSent::Gone,
        401 | 403 => PushSent::Rejected,
        _ => PushSent::Failed,
    }
}

#[cfg(test)]
mod tests;
