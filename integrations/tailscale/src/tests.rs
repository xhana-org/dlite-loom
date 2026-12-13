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
    let ts = Tailscale::with_runner(fake);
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
    let ts = Tailscale::with_runner(|_| Err(std::io::Error::from(std::io::ErrorKind::NotFound)));
    assert_eq!(ts.expose(1), Err(ExposeError::Missing));
}
