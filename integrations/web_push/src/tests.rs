use super::*;
use aws_lc_rs::signature::{ECDSA_P256_SHA256_FIXED, UnparsedPublicKey as Verify};

fn b64(text: &str) -> Vec<u8> {
    B64.decode(text).unwrap()
}

#[test]
fn encrypts_as_rfc_8291_example() {
    // RFC 8291 §5 and Appendix A.
    let as_private = agreement::PrivateKey::from_private_key(&ECDH_P256, &b64("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")).unwrap();
    let ua_public: [u8; 65] = b64("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4").try_into().unwrap();
    let auth: [u8; 16] = b64("BTBZMqHH6r4Tts7J_aSIgg").try_into().unwrap();
    let salt: [u8; 16] = b64("DGv6ra1nlYgDCS1FRnbzlw").try_into().unwrap();
    let body = encrypt(&as_private, &salt, &ua_public, &auth, b"When I grow up, I want to be a watermelon").unwrap();
    assert_eq!(
        B64.encode(body),
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
    );
    assert!(encrypt(&as_private, &salt, &ua_public, &auth, &[0; MAX_PAYLOAD + 1]).is_none());
}

#[test]
fn the_vapid_token_is_signed_for_the_push_service() {
    let push = WebPush;
    let key = push.new_key().unwrap();
    let public = push.public_key(&key).unwrap();
    let header = vapid(&key, "https://fcm.googleapis.com", "https://app.example", 1000).unwrap();
    let (token, k) = header.strip_prefix("vapid t=").unwrap().split_once(", k=").unwrap();
    assert_eq!(b64(k), public);
    let (signed, signature) = token.rsplit_once('.').unwrap();
    Verify::new(&ECDSA_P256_SHA256_FIXED, public).verify(signed.as_bytes(), &b64(signature)).unwrap();
    let claims: serde_json::Value = serde_json::from_slice(&b64(signed.split_once('.').unwrap().1)).unwrap();
    assert_eq!(claims, serde_json::json!({"aud":"https://fcm.googleapis.com","exp":1000,"sub":"https://app.example"}));
    assert_eq!(audience("https://fcm.googleapis.com/fcm/send/abc").unwrap(), "https://fcm.googleapis.com");
}

#[test]
fn only_push_services_are_endpoints() {
    for ok in [
        "https://fcm.googleapis.com/fcm/send/abc",
        "https://web.push.apple.com/QH1",
        "https://api.push.apple.com/x",
        "https://updates.push.services.mozilla.com/wpush/v2/x",
        "https://wns2-par02p.notify.windows.com/w/?token=x",
        "https://FCM.googleapis.com:443/fcm/send/abc",
    ] {
        assert!(endpoint(ok).is_some(), "{ok}");
    }
    for bad in [
        "http://fcm.googleapis.com/fcm/send/abc",
        "https://fcm.googleapis.com:8443/x",
        "https://user@fcm.googleapis.com/x",
        "https://user:pw@fcm.googleapis.com/x",
        "https://evil.example/fcm.googleapis.com",
        "https://fcm.googleapis.com.evil.example/x",
        "https://evilpush.apple.com/x",
        "https://push.apple.com/x",
        "https://notify.windows.com/x",
        "https://127.0.0.1/x",
        "https://[::1]/x",
        "https://169.254.169.254/latest",
        "file:///etc/passwd",
        "not a url",
    ] {
        assert!(endpoint(bad).is_none(), "{bad}");
    }
}

#[test]
fn only_public_addresses_are_dialed() {
    for private in [
        "0.0.0.0", "10.1.2.3", "127.0.0.1", "100.64.0.1", "100.127.255.254", "169.254.169.254", "172.16.0.1", "172.31.255.255",
        "192.0.0.8", "192.0.2.1", "192.168.1.1", "198.18.0.1", "198.51.100.7", "203.0.113.9", "224.0.0.1", "255.255.255.255",
        "::", "::1", "fe80::1", "fc00::1", "fd12::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "2001:db8::1",
        "2001::1", "2002:a00:1::1", "64:ff9b::a00:1",
    ] {
        assert!(!is_public(private.parse().unwrap()), "{private}");
    }
    for public in ["142.250.196.106", "17.253.144.10", "100.128.0.1", "172.32.0.1", "2607:f8b0:4004:c1b::5f", "::ffff:8.8.8.8"] {
        assert!(is_public(public.parse().unwrap()), "{public}");
    }
}

#[test]
fn a_subscription_needs_real_keys() {
    let push = WebPush;
    let p256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    let target = |endpoint, p256dh, auth| PushTarget { endpoint, p256dh, auth };
    assert!(push.accepts(target("https://fcm.googleapis.com/fcm/send/a", p256dh, "BTBZMqHH6r4Tts7J_aSIgg")));
    assert!(!push.accepts(target("https://fcm.googleapis.com/fcm/send/a", p256dh, "short")));
    assert!(!push.accepts(target("https://fcm.googleapis.com/fcm/send/a", "BAAA", "BTBZMqHH6r4Tts7J_aSIgg")));
    assert!(!push.accepts(target("https://10.0.0.1/a", p256dh, "BTBZMqHH6r4Tts7J_aSIgg")));
    assert_eq!(outcome(201), PushSent::Delivered);
    assert_eq!(outcome(410), PushSent::Gone);
    assert_eq!(outcome(404), PushSent::Gone);
    assert_eq!(outcome(401), PushSent::Rejected);
    assert_eq!(outcome(403), PushSent::Rejected);
    assert_eq!(outcome(301), PushSent::Failed);
    assert_eq!(outcome(429), PushSent::Failed);
}

#[tokio::test]
async fn a_refused_endpoint_is_never_dialed() {
    let push = WebPush;
    let key = push.new_key().unwrap();
    let target = PushTarget { endpoint: "https://127.0.0.1/x", p256dh: "", auth: "" };
    assert_eq!(push.send(&key, "https://app.example", target, b"{}", 60).await, PushSent::Refused);
    // A name that resolves to loopback is refused after the lookup, before any connection.
    let request = Request { endpoint: Endpoint { url: "https://localhost/x".into(), host: "localhost".into() }, body: vec![], authorization: String::new() };
    assert_eq!(deliver(request, 60).await, PushSent::Refused);
}
