//! `RemoteExposure` over Tailscale Serve: the loopback port is served at
//! `https://<this computer>.<tailnet>.ts.net/` to the user's own tailnet only.
//!
//! Only HTTPS port 443, path `/`, proxied to `http://127.0.0.1:<port>`, is ever set or removed.
//! Anything else already on 443 is the user's and is left alone (`Taken`); a 443 open to the
//! public internet through Funnel is refused (`Public`). Funnel is never turned on.

use loom_contract::{ExposeError, RemoteExposure};
use serde_json::Value;
use std::process::{Command, Output};

type Error = ExposeError<String>;

/// Runs the `tailscale` CLI. Replaced in tests.
pub type Runner = fn(&[&str]) -> std::io::Result<Output>;

pub struct Tailscale {
    run: Runner,
}

impl Default for Tailscale {
    fn default() -> Self {
        Tailscale { run: run_cli }
    }
}

fn run_cli(args: &[&str]) -> std::io::Result<Output> {
    let mut cmd = Command::new("tailscale");
    cmd.args(args);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.output()
}

impl Tailscale {
    pub fn with_runner(run: Runner) -> Self {
        Tailscale { run }
    }

    fn call(&self, args: &[&str]) -> Result<String, Error> {
        let output = (self.run)(args).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => ExposeError::Missing,
            _ => ExposeError::Failed(e.to_string()),
        })?;
        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).into_owned())
        } else {
            let message = String::from_utf8_lossy(&output.stderr).trim().chars().take(400).collect::<String>();
            Err(ExposeError::Failed(message))
        }
    }

    fn json(&self, args: &[&str]) -> Result<Value, Error> {
        let text = self.call(args)?;
        if text.trim().is_empty() {
            return Ok(Value::Object(Default::default()));
        }
        serde_json::from_str(&text).map_err(|_| ExposeError::Failed("unreadable tailscale output".into()))
    }

    fn host(&self) -> Result<String, Error> {
        host_of(&self.json(&["status", "--json"])?)
    }
}

/// This computer's tailnet host name, when Tailscale runs and the tailnet has HTTPS.
pub fn host_of(status: &Value) -> Result<String, Error> {
    if status.get("BackendState").and_then(Value::as_str) != Some("Running") {
        return Err(ExposeError::Stopped);
    }
    let name = status.pointer("/Self/DNSName").and_then(Value::as_str).unwrap_or("").trim_end_matches('.');
    if name.is_empty() {
        return Err(ExposeError::Stopped);
    }
    let certs = status.get("CertDomains").and_then(Value::as_array);
    if !certs.is_some_and(|c| c.iter().any(|d| d.as_str().is_some_and(|d| d.trim_end_matches('.').eq_ignore_ascii_case(name)))) {
        return Err(ExposeError::NoHttps);
    }
    Ok(name.to_ascii_lowercase())
}

/// What is on HTTPS 443 of this host now.
#[derive(Debug, PartialEq, Eq)]
pub enum Slot {
    Free,
    /// Exactly our proxy to `port` at `/`.
    Ours,
    Taken,
    Public,
}

fn target(port: u16) -> [String; 2] {
    [format!("http://127.0.0.1:{port}"), format!("http://localhost:{port}")]
}

/// Reads `tailscale serve status --json` for `host:443`.
pub fn slot(config: &Value, host: &str, port: u16) -> Slot {
    let key = format!("{host}:443");
    let funnel = config.get("AllowFunnel").and_then(|f| {
        f.as_object()?.iter().find(|(k, _)| k.eq_ignore_ascii_case(&key)).map(|(_, v)| v.as_bool() == Some(true))
    });
    if funnel == Some(true) {
        return Slot::Public;
    }
    let tcp = config.pointer("/TCP/443");
    let web = config.get("Web").and_then(Value::as_object)
        .and_then(|w| w.iter().find(|(k, _)| k.eq_ignore_ascii_case(&key)).map(|(_, v)| v));
    match (tcp, web) {
        (None, None) => Slot::Free,
        (_, Some(web)) => {
            let handlers = web.get("Handlers").and_then(Value::as_object);
            let ours = handlers.is_some_and(|h| {
                h.len() == 1 && h.get("/").and_then(|r| r.get("Proxy")).and_then(Value::as_str)
                    .is_some_and(|p| target(port).iter().any(|t| p.trim_end_matches('/') == t))
            });
            let plain_https = tcp.is_none_or(|t| t.get("HTTPS").and_then(Value::as_bool) == Some(true) && t.get("TCPForward").is_none());
            if ours && plain_https { Slot::Ours } else { Slot::Taken }
        }
        (Some(_), None) => Slot::Taken,
    }
}

impl RemoteExposure for Tailscale {
    type Text = String;

    fn expose(&self, port: u16) -> Result<String, Error> {
        let host = self.host()?;
        match slot(&self.json(&["serve", "status", "--json"])?, &host, port) {
            Slot::Ours => return Ok(host),
            Slot::Taken => return Err(ExposeError::Taken),
            Slot::Public => return Err(ExposeError::Public),
            Slot::Free => {}
        }
        let proxy = format!("http://127.0.0.1:{port}");
        self.call(&["serve", "--bg", "--https=443", &proxy])?;
        // Check what is there now rather than trusting the command.
        match slot(&self.json(&["serve", "status", "--json"])?, &host, port) {
            Slot::Ours => Ok(host),
            Slot::Public => {
                let _ = self.call(&["serve", "--https=443", "off"]);
                Err(ExposeError::Public)
            }
            _ => Err(ExposeError::Taken),
        }
    }

    fn withdraw(&self, port: u16) -> Result<(), Error> {
        let host = match self.host() {
            Ok(host) => host,
            // Nothing of ours can be served while Tailscale is stopped.
            Err(ExposeError::Stopped | ExposeError::NoHttps) => return Ok(()),
            Err(e) => return Err(e),
        };
        match slot(&self.json(&["serve", "status", "--json"])?, &host, port) {
            Slot::Ours => self.call(&["serve", "--https=443", "off"]).map(|_| ()),
            // Not ours: leave it.
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests;
