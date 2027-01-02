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
fn each_claude_folder_has_its_keychain_item() {
    assert_eq!(claude_keychain_service(None), "Claude Code-credentials");
    assert_eq!(claude_keychain_service(Some(Path::new("/data/accounts/claude-1"))), "Claude Code-credentials-8e7fc408");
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
    let dir = std::env::temp_dir().join(format!("agent_quota_tail_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("rollout.jsonl");
    // A long line between entries and odd chunk sizes put line breaks across chunk edges.
    let long = format!(r#"{{"type":"response_item","payload":{{"output":"{}"}}}}"#, "x".repeat(5000));
    let text = format!("{}\n{long}\n{}\r\n", log.lines().take(2).collect::<Vec<_>>().join("\n"), log.lines().skip(2).collect::<Vec<_>>().join("\n"));
    std::fs::write(&path, &text).unwrap();
    for chunk in [1, 7, 64, 4096, TAIL_CHUNK] {
        let windows = last_line(&path, chunk, codex_line_windows).unwrap();
        let got: Vec<_> = windows.iter().map(|w| (w.label.as_str(), w.used_pct, w.resets_at)).collect();
        assert_eq!(got, [("five_hour", 20.0, Some(200)), ("seven_day", 5.0, Some(300))], "chunk {chunk}");
    }
    // The only entry on the first line, no trailing newline.
    std::fs::write(&path, log.lines().next().unwrap()).unwrap();
    for chunk in [1, 13, TAIL_CHUNK] {
        assert_eq!(last_line(&path, chunk, codex_line_windows).unwrap()[0].used_pct, 10.0);
    }
    std::fs::write(&path, "{}\n").unwrap();
    assert!(last_line(&path, TAIL_CHUNK, codex_line_windows).is_none());
    std::fs::write(&path, "").unwrap();
    assert!(last_line(&path, TAIL_CHUNK, codex_line_windows).is_none());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn stops_reading_at_the_last_entry() {
    let dir = std::env::temp_dir().join(format!("agent_quota_stop_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("rollout.jsonl");
    let entry = r#"{"payload":{"rate_limits":{"primary":{"used_percent":1.0,"window_minutes":300}}}}"#;
    std::fs::write(&path, format!("{}\n{entry}\n{{}}\n", "y".repeat(1 << 20))).unwrap();
    let mut seen = 0;
    let hit = last_line(&path, 4096, |line| { seen += line.len(); codex_line_windows(line) });
    assert!(hit.is_some());
    assert!(seen < 4096, "read {seen} bytes of lines");
    std::fs::remove_dir_all(&dir).unwrap();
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

/// However the user has Antigravity started (`acp.json`), its usage is asked the same way.
#[test]
fn agys_usage_is_asked_by_the_command_that_starts_it() {
    let asked = |line: &[&str]| {
        let mut launch = Command::new(line[0]);
        launch.args(&line[1..]).env("PROFILE", "work");
        agy_usage(&launch).map(|agy| {
            assert!(agy.get_envs().eq([("PROFILE".as_ref(), Some("work".as_ref()))]));
            std::iter::once(agy.get_program()).chain(agy.get_args()).map(|w| w.to_str().unwrap().to_owned()).collect::<Vec<_>>().join(" ")
        })
    };
    let usage = "-p /usage --output-format json";
    assert_eq!(asked(&["agy", "acp", "--dangerously-skip-permissions"]), Ok(format!("agy {usage}")));
    assert_eq!(asked(&["wsl", "agy", "acp"]), Ok(format!("wsl agy {usage}")));
    assert_eq!(asked(&["my-bridge", "--stdio"]), Err(Failed), "never started with words it may not know");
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

#[test]
fn matches_reading_the_whole_log() {
    let dir = std::env::temp_dir().join(format!("agent_quota_same_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("rollout.jsonl");
    let mut seed = 7u64;
    let mut next = move || { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); seed >> 33 };
    for round in 0..200 {
        let lines: Vec<String> = (0..next() % 12).map(|i| match next() % 5 {
            0 => format!(r#"{{"payload":{{"rate_limits":{{"primary":{{"used_percent":{round}.{i},"window_minutes":300}}}}}}}}"#),
            1 => r#"{"payload":{"rate_limits":null}}"#.to_owned(),
            2 => "z".repeat(next() as usize % 300),
            3 => String::new(),
            _ => r#"{"type":"response_item"}"#.to_owned(),
        }).collect();
        let ending = ["", "\n", "\r\n"][next() as usize % 3];
        let text = lines.join(["\n", "\r\n"][next() as usize % 2]) + ending;
        std::fs::write(&path, &text).unwrap();
        let whole = text.lines().rev().find_map(|l| codex_line_windows(l.as_bytes()));
        for chunk in [1, 3, 50, TAIL_CHUNK] {
            let tail = last_line(&path, chunk, codex_line_windows);
            assert_eq!(tail.map(|w| w[0].used_pct), whole.as_ref().map(|w| w[0].used_pct), "round {round} chunk {chunk}");
        }
    }
    std::fs::remove_dir_all(&dir).unwrap();
}
