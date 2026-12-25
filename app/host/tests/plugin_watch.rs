use file_watch::NativeWatch;
use loom_plugins::{Followed, Manifest, Shelf, Source, Watches};
use serde_json::{from_value, json, to_value};
use std::{fs, sync::mpsc, time::Duration};

#[test]
fn connections_share_a_watch_and_hear_of_one_change_until_they_read() {
    let tmp = tempfile::tempdir().unwrap();
    let dir = tmp.path().join("report");
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("plugin.toml"), r#"{ "data": [{ "file": "metrics.jsonc" }] }"#).unwrap();
    let shelf = Shelf::new(tmp.path().to_path_buf(), |text| serde_json::from_str::<Manifest>(text).map_err(|_| "FORMAT"));
    let path = dir.join("metrics.jsonc");
    let source = |file: &str| from_value::<Source>(json!({"name": "report", "file": file})).unwrap();
    let watches = Watches::default();
    let (a, b) = (Followed::default(), Followed::default());
    let (tx, rx) = mpsc::channel();
    let follow = |by: &Followed<_>, file: &str| {
        let tx = tx.clone();
        watches.follow(by, &shelf, source(file), NativeWatch, move |changed| { let _ = tx.send(changed.clone()); })
    };
    let read = |by: &Followed<_>| {
        let request = from_value(json!({"name": "report", "file": "metrics.jsonc"})).unwrap();
        by.read(&shelf, request).map(|s| to_value(s).unwrap()["text"].clone())
    };
    let metrics = source("metrics.jsonc");
    // A file may come after its followers.
    follow(&a, "metrics.jsonc").unwrap();
    follow(&b, "metrics.jsonc").unwrap();
    assert_eq!(read(&a).unwrap_err(), "PLUGIN_MISSING");
    assert_eq!(read(&b).unwrap_err(), "PLUGIN_MISSING");
    fs::write(dir.join("other.jsonc"), "{}").unwrap();
    assert!(rx.recv_timeout(Duration::from_millis(350)).is_err());
    let replace = |text: &str| {
        let next = dir.join("next.tmp");
        fs::write(&next, text).unwrap();
        fs::rename(next, &path).unwrap();
        assert_eq!(rx.recv_timeout(Duration::from_secs(5)).unwrap(), metrics);
    };
    replace("1");
    assert!(a.notify(&metrics));
    assert!(b.notify(&metrics));
    replace("2");
    assert!(!a.notify(&metrics));
    assert_eq!(read(&a).unwrap(), "2");
    assert_eq!(read(&b).unwrap(), "2");
    a.unfollow(&metrics);
    assert_eq!(read(&a).unwrap_err(), "PLUGIN_INACTIVE");
    replace("3");
    assert!(!a.notify(&metrics));
    assert!(b.notify(&metrics));
    assert_eq!(read(&b).unwrap(), "3");
    assert_eq!(follow(&a, "../metrics.jsonc").unwrap_err(), "PLUGIN_UNDECLARED");
}
