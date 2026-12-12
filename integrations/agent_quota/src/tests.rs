use super::*;
use serde_json::json;

#[test]
fn parses_iso_times() {
    assert_eq!(parse_iso("1970-01-01T00:00:00Z"), Some(0));
    assert_eq!(parse_iso("2026-12-13T04:00:00.123456+00:00"), Some(1_797_134_400));
    assert_eq!(parse_iso("2026-12-13T13:00:00+09:00"), Some(1_797_134_400));
    assert_eq!(parse_iso("nope"), None);
}

#[test]
fn reads_claude_windows() {
    let usage = json!({
        "five_hour": {"utilization": 42.0, "resets_at": "2026-12-13T04:00:00+00:00"},
        "seven_day": {"utilization": 13.5, "resets_at": null},
        "seven_day_opus": {"utilization": 60.0, "resets_at": null},
        "seven_day_sonnet": null,
        "extra_usage": {"utilization": 99.0}
    });
    let windows = claude_windows(&usage);
    let labels: Vec<_> = windows.iter().map(|w| (w.label.as_str(), w.scope.as_deref(), w.used_pct, w.resets_at)).collect();
    assert_eq!(labels, [
        ("five_hour", None, 42.0, Some(1_797_134_400)),
        ("seven_day", None, 13.5, None),
        ("seven_day", Some("opus"), 60.0, None),
    ]);
}

#[test]
fn reads_the_last_codex_log_limits() {
    let log = [
        r#"{"type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"primary":{"used_percent":10.0,"window_minutes":300,"resets_at":100}}}}"#,
        r#"{"type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{"primary":{"used_percent":20.0,"window_minutes":300,"resets_at":200},"secondary":{"used_percent":5.0,"window_minutes":10080,"resets_at":300}}}}"#,
        r#"{"type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":null}}"#,
        r#"{"type":"response_item","payload":{}}"#,
    ].join("\n");
    let windows = codex_log_windows(&log).unwrap();
    let got: Vec<_> = windows.iter().map(|w| (w.label.as_str(), w.used_pct, w.resets_at)).collect();
    assert_eq!(got, [("five_hour", 20.0, Some(200)), ("seven_day", 5.0, Some(300))]);
    assert!(codex_log_windows("{}").is_none());
}

#[test]
fn finds_the_newest_codex_log() {
    let root = std::env::temp_dir().join(format!("agent_quota_{}", std::process::id()));
    let day = root.join("2026/12/12");
    std::fs::create_dir_all(&day).unwrap();
    std::fs::write(day.join("rollout-a.jsonl"), r#"{"payload":{"rate_limits":{"primary":{"used_percent":7.0,"window_minutes":60}}}}"#).unwrap();
    let windows = codex_log(&root).unwrap();
    assert_eq!((windows[0].label.as_str(), windows[0].used_pct), ("60m", 7.0));
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn reads_codex_api_windows() {
    let usage = json!({"rate_limit": {
        "primary_window": {"used_percent": 33, "limit_window_seconds": 18000, "reset_at": 500},
        "secondary_window": {"used_percent": 4, "reset_at": 0}
    }});
    let got: Vec<_> = wham_windows(&usage).into_iter().map(|w| (w.label, w.used_pct, w.resets_at)).collect();
    assert_eq!(got, [("five_hour".into(), 33.0, Some(500)), ("secondary".into(), 4.0, None)]);
}

#[test]
fn reads_agy_buckets() {
    let data = json!({"status": "SUCCESS", "command": {"name": "usage", "data": {"groups": [
        {"name": "Gemini models", "buckets": [
            {"id": "a", "name": "5h Limit Remaining", "window": "5h", "remaining_fraction": 0.75, "reset_time": "1970-01-01T00:00:00Z"},
            {"id": "b", "name": "Weekly", "window": "weekly", "remaining_fraction": 0.5, "reset_time": "2026-12-13T04:00:00Z"},
            {"id": "c", "name": "Off", "window": "monthly", "disabled": true}
        ]}
    ]}}});
    let got: Vec<_> = agy_windows(&data).into_iter().map(|w| (w.label, w.scope, w.used_pct, w.resets_at)).collect();
    let gemini = Some("Gemini models".to_owned());
    assert_eq!(got, [
        ("five_hour".into(), gemini.clone(), 25.0, None),
        ("seven_day".into(), gemini, 50.0, Some(1_797_134_400)),
    ]);
}
