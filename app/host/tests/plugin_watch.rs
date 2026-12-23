use file_watch::NativeWatch;
use loom_plugins::{Subscription, Watches};
use serde_json::{from_value, json, to_value};
use std::{fs, sync::mpsc, time::Duration};

#[test]
fn subscriptions_share_a_watch_and_keep_only_one_pending_change() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("report");
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("index.html"), "<output/>").unwrap();
    let path = dir.join("metrics.jsonc");
    let watches = Watches::default();
    let a = Subscription::default();
    let b = Subscription::default();
    let (tx, rx) = mpsc::channel();
    let select = |session: &Subscription<_>, serial: u64, file: &str| {
        let tx = tx.clone();
        let args = json!({"serial":serial,"name":"report","file":file});
        watches.subscribe(session, tmp.path(), from_value(args).unwrap(), NativeWatch,
            move |id| { let _ = tx.send(id); })
    };
    let read = |session: &Subscription<_>| {
        let request = from_value(json!({"serial":1})).unwrap();
        session.read(request).map(|s| to_value(s).unwrap()["text"].clone())
    };
    let id = select(&a, 1, "metrics.jsonc").unwrap().unwrap();
    assert_eq!(select(&b, 1, "metrics.jsonc").unwrap(), Some(id));
    assert_eq!(read(&a).unwrap_err(), "PLUGIN_MISSING");
    assert_eq!(read(&b).unwrap_err(), "PLUGIN_MISSING");
    fs::write(dir.join("other.jsonc"), "{}").unwrap();
    assert!(rx.recv_timeout(Duration::from_millis(350)).is_err());
    let replace = |text: &str| {
        let next = dir.join("next.tmp");
        fs::write(&next, text).unwrap();
        fs::rename(next, &path).unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(5)).unwrap(), id);
    };
    replace("1");
    assert!(a.notify(id));
    assert!(b.notify(id));
    replace("2");
    assert!(!a.notify(id));
    assert_eq!(read(&a).unwrap(), "2");
    assert_eq!(read(&b).unwrap(), "2");
    watches.subscribe(&a, tmp.path(), from_value(json!({"serial":3})).unwrap(), NativeWatch, |_| {}).unwrap();
    assert!(select(&a, 2, "metrics.jsonc").unwrap().is_none());
    assert_eq!(read(&a).unwrap_err(), "PLUGIN_INACTIVE");
    replace("3");
    assert!(!a.notify(id));
    assert!(b.notify(id));
    assert_eq!(read(&b).unwrap(), "3");
    assert_eq!(select(&a, 4, "../metrics.jsonc").unwrap_err(), "PLUGIN_NAME");
    drop(b);
    assert_ne!(select(&a, 5, "metrics.jsonc").unwrap().unwrap(), id);
}
