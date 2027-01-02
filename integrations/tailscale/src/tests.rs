use super::*;
use serde_json::json;
use std::sync::Mutex;

const HOST: &str = "pc.tail1.ts.net";

fn status() -> Value {
    json!({"BackendState":"Running","Self":{"DNSName":"PC.tail1.ts.net."},"CertDomains":["pc.tail1.ts.net"]})
}

#[test]
fn host_needs_running_and_https() {
    assert_eq!(host_of(&status()).unwrap(), HOST);
    assert_eq!(host_of(&json!({"BackendState":"Stopped"})), Err(ExposeError::Stopped));
    assert_eq!(host_of(&json!({"BackendState":"NeedsLogin","Self":{"DNSName":"a."}})), Err(ExposeError::Stopped));
    assert_eq!(host_of(&json!({"BackendState":"Running","Self":{"DNSName":"pc.tail1.ts.net."},"CertDomains":null})), Err(ExposeError::NoHttps));
}

#[test]
fn slots() {
    assert_eq!(slot(&json!({}), HOST, 8080), Slot::Free);
    let ours = json!({"TCP":{"443":{"HTTPS":true}},"Web":{"pc.tail1.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8080"}}}}});
    assert_eq!(slot(&ours, HOST, 8080), Slot::Ours);
    assert_eq!(slot(&ours, HOST, 9090), Slot::Taken);
    let more = json!({"TCP":{"443":{"HTTPS":true}},"Web":{"pc.tail1.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8080"},"/grafana":{"Proxy":"http://127.0.0.1:3000"}}}}});
    assert_eq!(slot(&more, HOST, 8080), Slot::Taken);
    let tcp = json!({"TCP":{"443":{"TCPForward":"127.0.0.1:22"}}});
    assert_eq!(slot(&tcp, HOST, 8080), Slot::Taken);
    let mut public = ours.clone();
    public["AllowFunnel"] = json!({"pc.tail1.ts.net:443": true});
    assert_eq!(slot(&public, HOST, 8080), Slot::Public);
    // A foreground `tailscale serve` on 443 is the user's, whatever it serves.
    let mut foreground = json!({});
    foreground["Foreground"] = json!({"session1": {"TCP":{"443":{"HTTPS":true}}}});
    assert_eq!(slot(&foreground, HOST, 8080), Slot::Taken);
    // Ours stays ours beside a foreground session (withdraw must still find it).
    let mut beside = ours.clone();
    beside["Foreground"] = foreground["Foreground"].clone();
    assert_eq!(slot(&beside, HOST, 8080), Slot::Ours);
    // The same proxy typed by hand with localhost is ours too.
    let localhost = json!({"TCP":{"443":{"HTTPS":true}},"Web":{"pc.tail1.ts.net:443":{"Handlers":{"/":{"Proxy":"http://localhost:8080"}}}}});
    assert_eq!(slot(&localhost, HOST, 8080), Slot::Ours);
    // Another port on the same host is not ours to judge.
    assert_eq!(slot(&json!({"TCP":{"8443":{"HTTPS":true}}}), HOST, 8080), Slot::Free);
}

static CALLS: Mutex<Vec<String>> = Mutex::new(Vec::new());
static SERVE: Mutex<String> = Mutex::new(String::new());

fn ok(stdout: &str) -> std::io::Result<Output> {
    Ok(Output { status: success(), stdout: stdout.as_bytes().to_vec(), stderr: vec![] })
}

#[cfg(unix)]
fn success() -> std::process::ExitStatus {
    use std::os::unix::process::ExitStatusExt;
    std::process::ExitStatus::from_raw(0)
}
#[cfg(windows)]
fn success() -> std::process::ExitStatus {
    use std::os::windows::process::ExitStatusExt;
    std::process::ExitStatus::from_raw(0)
}

#[cfg(unix)]
fn failure() -> std::process::ExitStatus {
    use std::os::unix::process::ExitStatusExt;
    std::process::ExitStatus::from_raw(1 << 8)
}
#[cfg(windows)]
fn failure() -> std::process::ExitStatus {
    use std::os::windows::process::ExitStatusExt;
    std::process::ExitStatus::from_raw(1)
}

fn fake(args: &[&str]) -> std::io::Result<Output> {
    let line = args.join(" ");
    CALLS.lock().unwrap().push(line.clone());
    match line.as_str() {
        "status --json" => ok(&status().to_string()),
        "serve status --json" => ok(&SERVE.lock().unwrap()),
        l if l.starts_with("serve --bg --https=443 http://127.0.0.1:") => {
            *SERVE.lock().unwrap() = json!({"TCP":{"443":{"HTTPS":true}},"Web":{"pc.tail1.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8080"}}}}}).to_string();
            ok("")
        }
        "serve --https=443 off" => { *SERVE.lock().unwrap() = String::new(); ok("") }
        _ => panic!("unexpected {line}"),
    }
}

#[test]
fn expose_sets_once_and_withdraw_removes_only_ours() {
    let ts = Tailscale { run: fake };
    *SERVE.lock().unwrap() = String::new();
    assert_eq!(ts.expose(8080).unwrap(), HOST);
    assert_eq!(ts.expose(8080).unwrap(), HOST);
    let sets = CALLS.lock().unwrap().iter().filter(|c| c.starts_with("serve --bg")).count();
    assert_eq!(sets, 1);
    // Someone else's 443 stays.
    *SERVE.lock().unwrap() = json!({"TCP":{"443":{"TCPForward":"127.0.0.1:22"}}}).to_string();
    assert_eq!(ts.expose(8080), Err(ExposeError::Taken));
    ts.withdraw(8080).unwrap();
    assert!(!CALLS.lock().unwrap().iter().any(|c| c == "serve --https=443 off"));
    assert!(!CALLS.lock().unwrap().iter().any(|c| c.contains("funnel")));
}

#[test]
fn missing_cli() {
    let ts = Tailscale { run: |_| Err(std::io::Error::from(std::io::ErrorKind::NotFound)) };
    assert_eq!(ts.expose(1), Err(ExposeError::Missing));
}

const ASKS: &str = "Serve is not enabled on your tailnet.\nTo enable, visit:\n\n         https://login.tailscale.com/f/serve?node=nAbC123\n";

fn asks_consent(args: &[&str]) -> std::io::Result<Output> {
    match args.join(" ").as_str() {
        "status --json" => ok(&status().to_string()),
        "serve status --json" => ok("{}"),
        _ => ok(ASKS),
    }
}

#[test]
fn a_serve_that_asks_for_consent_returns_the_link() {
    assert_eq!(consent_link(ASKS).as_deref(), Some("https://login.tailscale.com/f/serve?node=nAbC123"));
    assert_eq!(consent_link("nothing here"), None);
    // A running call is stopped only once the whole link is out, not mid-address.
    assert!(consent_shown(ASKS));
    assert!(!consent_shown("To enable, visit:\n\n         https://login.tailscale.com/f/se"));
    let tailscale = Tailscale { run: asks_consent };
    assert_eq!(tailscale.expose(8080), Err(ExposeError::Consent("https://login.tailscale.com/f/serve?node=nAbC123".into())));
}

#[test]
fn status_reads_are_not_taken_for_consent() {
    // A signed-out status carries a login link; that is Stopped, not a consent request.
    fn signed_out(_: &[&str]) -> std::io::Result<Output> {
        ok(r#"{"BackendState":"NeedsLogin","AuthURL":"https://login.tailscale.com/a/xyz"}"#)
    }
    assert_eq!(Tailscale { run: signed_out }.expose(8080), Err(ExposeError::Stopped));
}

/// The real runner against a stand-in `tailscale`: like the macOS app's binary, it is a window unless it is
/// told to be a CLI, and a `serve` prints a consent link and then hangs.
#[cfg(unix)]
#[test]
fn the_cli_runner_asks_for_the_cli_and_stops_a_call_that_waits_for_consent() {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!("tailscale-fake-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let script = dir.join("tailscale");
    std::fs::write(&script, format!(
        "#!/bin/sh\n[ -n \"$TAILSCALE_BE_CLI\" ] || {{ echo '{WINDOW}'; exit 0; }}\n[ \"$1\" = status ] && {{ echo '{{}}'; exit 0; }}\nprintf '{}'\nsleep 60\n",
        ASKS.replace('\n', "\\n")
    )).unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
    let path = format!("{}:{}", dir.display(), std::env::var("PATH").unwrap_or_default());
    // SAFETY: no other test in this crate reads PATH or runs the real CLI.
    unsafe { std::env::set_var("PATH", path) };
    assert_eq!(Tailscale::default().json(&["status", "--json"]), Ok(json!({})));
    assert_eq!(Tailscale::default().tool(), "tailscale");
    let started = Instant::now();
    let output = run_cli(&["serve", "--bg", "--https=443", "http://127.0.0.1:8080"]).unwrap();
    assert!(started.elapsed() < Duration::from_secs(5), "stopped as soon as the link showed");
    assert!(!output.status.success());
    assert!(consent_link(&String::from_utf8_lossy(&output.stdout)).is_some());
    let _ = std::fs::remove_dir_all(&dir);
}

/// Tailscale stopped (or signed out) still keeps a background serve, which comes back with it.
fn stopped_with_ours(args: &[&str]) -> std::io::Result<Output> {
    let mut calls = STOPPED_CALLS.lock().unwrap();
    calls.push(args.join(" "));
    let removed = calls.iter().any(|c| c == "serve --https=443 off");
    match args.join(" ").as_str() {
        "serve status --json" if removed => ok("{}"),
        "serve status --json" => ok(&json!({"TCP":{"443":{"HTTPS":true}},"Web":{"pc.tail1.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8080"}}}}}).to_string()),
        "serve --https=443 off" => ok(""),
        other => panic!("unexpected {other}"),
    }
}

/// An `off` that exits 0 but leaves the entry (kept under an older name, say).
fn off_does_nothing(args: &[&str]) -> std::io::Result<Output> {
    match args.join(" ").as_str() {
        "serve status --json" => ok(&json!({"TCP":{"443":{"HTTPS":true}},"Web":{"old.tail1.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8080"}}}}}).to_string()),
        "serve --https=443 off" => ok(""),
        other => panic!("unexpected {other}"),
    }
}
static STOPPED_CALLS: Mutex<Vec<String>> = Mutex::new(Vec::new());

#[test]
fn withdraw_removes_ours_while_tailscale_is_stopped() {
    Tailscale { run: stopped_with_ours }.withdraw(8080).unwrap();
    assert!(STOPPED_CALLS.lock().unwrap().iter().any(|c| c == "serve --https=443 off"));
    // A CLI that cannot answer is told, not taken for "nothing to remove".
    let broken = Tailscale { run: |_| Err(std::io::Error::other("failed to connect to local tailscaled")) };
    assert!(matches!(broken.withdraw(8080), Err(ExposeError::Failed(_))));
    // An `off` that left ours in place is not taken for done.
    assert!(matches!(Tailscale { run: off_does_nothing }.withdraw(8080), Err(ExposeError::Failed(_))));
    // No CLI: nothing of ours can be set.
    assert_eq!(Tailscale { run: |_| Err(std::io::Error::from(std::io::ErrorKind::NotFound)) }.withdraw(8080), Ok(()));
}

#[test]
fn a_daemon_that_cannot_be_reached_is_stopped_and_other_failures_keep_their_words() {
    let unreachable = Tailscale { run: |_| Ok(Output { status: failure(), stdout: vec![], stderr: b"failed to connect to local tailscaled; it doesn't appear to be running".to_vec() }) };
    assert_eq!(unreachable.expose(8080), Err(ExposeError::Stopped));
    let denied = Tailscale { run: |_| Ok(Output { status: failure(), stdout: vec![], stderr: b"access denied".to_vec() }) };
    assert_eq!(denied.expose(8080), Err(ExposeError::Failed(format!("tailscale status --json: {}: access denied", failure()))));
}

/// What the macOS app's binary prints, and exits 0, when it takes itself for the window.
const WINDOW: &str = "The operation could not be completed. (Tailscale.CLIError error 3.)";

#[test]
fn an_answer_that_is_not_json_is_told_without_the_tailnets_names() {
    let failed = |run| match (Tailscale { run }).expose(8080) {
        Err(ExposeError::Failed(said)) => said,
        other => panic!("{other:?}"),
    };
    assert_eq!(failed(|_| ok(WINDOW)), format!("tailscale status --json: {}: {WINDOW}", success()));
    let named = failed(|_| ok("no route to https://pc.tail1.ts.net:443 now"));
    assert!(named.ends_with("no route to *.ts.net now"), "{named}");
    // JSON cut short has every device in it.
    let cut = failed(|_| ok(r#"{"Self":{"HostName":"kims-laptop","DNSName":"pc.tail1"#));
    assert!(cut.contains("EOF") && !cut.contains("kims") && !cut.contains("tail1"), "{cut}");
}

/// The user's own serve on another port is neither in the way nor touched, and one set by hand as ours is
/// taken as it is.
#[test]
fn a_serve_on_another_port_is_left_alone() {
    static CALLS: Mutex<Vec<String>> = Mutex::new(Vec::new());
    static OURS: Mutex<bool> = Mutex::new(false);
    fn beside(args: &[&str]) -> std::io::Result<Output> {
        let line = args.join(" ");
        CALLS.lock().unwrap().push(line.clone());
        let mut ours = OURS.lock().unwrap();
        match line.as_str() {
            "status --json" => return ok(&status().to_string()),
            "serve status --json" => {
                let mut config = json!({"TCP":{"8443":{"HTTPS":true}},"Web":{"pc.tail1.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:6767"}}}}});
                if *ours {
                    config["TCP"]["443"] = json!({"HTTPS":true});
                    config["Web"]["pc.tail1.ts.net:443"] = json!({"Handlers":{"/":{"Proxy":"http://127.0.0.1:8080"}}});
                }
                return ok(&config.to_string());
            }
            "serve --bg --https=443 http://127.0.0.1:8080" => *ours = true,
            "serve --https=443 off" => *ours = false,
            other => panic!("unexpected {other}"),
        }
        ok("")
    }
    let tailscale = Tailscale { run: beside };
    let changes = || CALLS.lock().unwrap().iter().filter(|c| c.starts_with("serve -")).cloned().collect::<Vec<_>>();
    assert_eq!(tailscale.expose(8080).unwrap(), HOST);
    tailscale.withdraw(8080).unwrap();
    assert_eq!(changes(), ["serve --bg --https=443 http://127.0.0.1:8080", "serve --https=443 off"]);
    *OURS.lock().unwrap() = true;
    assert_eq!(tailscale.expose(8080).unwrap(), HOST);
    assert_eq!(changes().len(), 2);
}

#[test]
fn served_reads_without_setting_anything() {
    fn read_only(args: &[&str]) -> std::io::Result<Output> {
        match args.join(" ").as_str() {
            "status --json" => ok(&status().to_string()),
            "serve status --json" => ok("{}"),
            other => panic!("served must not run {other}"),
        }
    }
    assert_eq!(Tailscale { run: read_only }.served(8080), Err(ExposeError::Gone));
}
