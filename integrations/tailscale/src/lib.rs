//! `RemoteExposure` over Tailscale Serve: the loopback port is served at
//! `https://<this computer>.<tailnet>.ts.net/` to the user's own tailnet only.
//!
//! Only HTTPS port 443, path `/`, proxied to `http://127.0.0.1:<port>`, is ever set or removed.
//! Anything else already on 443 is the user's and is left alone (`Taken`); a 443 open to the
//! public internet through Funnel is refused (`Public`). Funnel is never turned on.

use loom_contract::{ExposeError, RemoteExposure};
use serde_json::Value;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

type Error = ExposeError<String>;

/// Runs the `tailscale` CLI. Replaced in tests.
type Runner = fn(&[&str]) -> std::io::Result<Output>;

pub struct Tailscale {
    run: Runner,
}

impl Default for Tailscale {
    fn default() -> Self {
        Tailscale { run: run_cli }
    }
}

/// How long one CLI call may take before it is stopped.
const LIMIT: Duration = Duration::from_secs(20);

/// Where the installers put the CLI, looked at when PATH has none: an app started before Tailscale
/// was installed keeps its old PATH, and the macOS app keeps its CLI inside itself.
fn installed() -> Vec<PathBuf> {
    if cfg!(windows) {
        // ProgramW6432 is the 64-bit folder even for a 32-bit build, which sees (x86) as ProgramFiles.
        let base = std::env::var_os("ProgramW6432").or_else(|| std::env::var_os("ProgramFiles")).unwrap_or_else(|| r"C:\Program Files".into());
        vec![Path::new(&base).join("Tailscale").join("tailscale.exe")]
    } else if cfg!(target_os = "macos") {
        ["/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale"].map(PathBuf::from).into()
    } else {
        Vec::new()
    }
}

fn on_path() -> Option<PathBuf> {
    let name = format!("tailscale{}", std::env::consts::EXE_SUFFIX);
    std::env::split_paths(&std::env::var_os("PATH")?).map(|dir| dir.join(&name)).find(|path| path.is_file())
}

/// The CLI this crate runs.
fn program() -> Option<PathBuf> {
    on_path().or_else(|| installed().into_iter().find(|path| path.is_file()))
}

/// The CLI as the user types it in a terminal. The Windows installer puts it on PATH, which only an app
/// started before that lacks; a new terminal has it.
fn typed() -> String {
    match program() {
        Some(path) if !cfg!(windows) && on_path().is_none() => path.display().to_string(),
        _ => "tailscale".into(),
    }
}

/// Setting serve up can stop and wait for the tailnet's admin to allow it; status reads never do.
fn may_ask_consent(args: &[&str]) -> bool {
    args.first() == Some(&"serve") && !args.contains(&"status")
}

/// Whether a running call has printed the whole consent link: something follows it, so the
/// pipe did not cut it off mid-address.
fn consent_shown(text: &str) -> bool {
    text.find("https://login.tailscale.com/").is_some_and(|start| text[start..].contains(char::is_whitespace))
}

/// The page the CLI asks the user to open to allow serving, if its output has one.
fn consent_link(text: &str) -> Option<String> {
    let start = text.find("https://login.tailscale.com/")?;
    let link: String = text[start..].chars().take_while(|c| !c.is_whitespace()).collect();
    Some(link.trim_end_matches(['.', ',', ')']).to_owned())
}

/// What a pipe has said so far, read on its own thread so the caller can look while it runs.
struct Captured {
    bytes: Arc<Mutex<Vec<u8>>>,
    reader: std::thread::JoinHandle<()>,
}

impl Captured {
    fn start(pipe: Option<impl Read + Send + 'static>) -> Self {
        let bytes = Arc::new(Mutex::new(Vec::new()));
        let sink = bytes.clone();
        let reader = std::thread::spawn(move || {
            let Some(mut pipe) = pipe else { return };
            let mut chunk = [0u8; 4096];
            while let Ok(n @ 1..) = pipe.read(&mut chunk) {
                sink.lock().unwrap_or_else(|p| p.into_inner()).extend_from_slice(&chunk[..n]);
            }
        });
        Captured { bytes, reader }
    }

    /// Waits until the pipe closes, so nothing it said is missed, but not past `deadline`: a
    /// process the CLI started may hold the pipe open after the CLI itself is gone.
    fn finish(&self, deadline: Instant) {
        while !self.reader.is_finished() && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn text(&self) -> String {
        String::from_utf8_lossy(&self.bytes.lock().unwrap_or_else(|p| p.into_inner())).into_owned()
    }

    fn take(&self) -> Vec<u8> {
        std::mem::take(&mut *self.bytes.lock().unwrap_or_else(|p| p.into_inner()))
    }
}

fn spawn(program: &std::ffi::OsStr, args: &[&str]) -> std::io::Result<Child> {
    let mut cmd = Command::new(program);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    // The macOS app's binary is its window and its CLI in one, and takes itself for the window unless it
    // sees a terminal's variables or this one (Tailscale's CLI docs). Any other CLI ignores it.
    cmd.env("TAILSCALE_BE_CLI", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
}

/// Runs the CLI with a time limit. A call that stops to ask for consent is ended as soon as its
/// link shows: it would otherwise wait until someone allows it in a browser.
fn run_cli(args: &[&str]) -> std::io::Result<Output> {
    let mut child = spawn(program().ok_or(std::io::ErrorKind::NotFound)?.as_os_str(), args)?;
    let out = Captured::start(child.stdout.take());
    let err = Captured::start(child.stderr.take());
    let deadline = Instant::now() + LIMIT;
    let watch = may_ask_consent(args);
    let status = loop {
        if let Some(status) = child.try_wait()? {
            out.finish(deadline);
            err.finish(deadline);
            break status;
        }
        if watch && consent_shown(&(out.text() + &err.text())) {
            // What it printed is enough; a process it started may still hold the pipes open,
            // so the readers are left to finish on their own.
            let _ = child.kill();
            break child.wait()?;
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(std::io::Error::new(std::io::ErrorKind::TimedOut, format!("tailscale {}: no answer within {} s", args.join(" "), LIMIT.as_secs())));
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    Ok(Output { status, stdout: out.take(), stderr: err.take() })
}

/// What a call that went wrong tells: the arguments, how it ended and what it said, wherever it wrote that.
/// People paste this into reports, so the tailnet's host names are left out.
fn told(args: &[&str], output: &Output) -> String {
    let said: Vec<String> = [&output.stderr, &output.stdout].into_iter()
        .flat_map(|bytes| String::from_utf8_lossy(bytes).split_whitespace().map(str::to_owned).collect::<Vec<_>>())
        .map(|word| if word.contains(".ts.net") { "*.ts.net".into() } else { word })
        .collect();
    format!("tailscale {}: {}: {}", args.join(" "), output.status, said.join(" ")).chars().take(400).collect()
}

impl Tailscale {
    fn call(&self, args: &[&str]) -> Result<Output, Error> {
        let output = (self.run)(args).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => ExposeError::Missing,
            _ => ExposeError::Failed(e.to_string()),
        })?;
        if may_ask_consent(args) {
            let said = String::from_utf8_lossy(&output.stdout).into_owned() + &String::from_utf8_lossy(&output.stderr);
            if let Some(link) = consent_link(&said) {
                return Err(ExposeError::Consent(link));
            }
        }
        if output.status.success() { Ok(output) } else { Err(ExposeError::Failed(told(args, &output))) }
    }

    fn json(&self, args: &[&str]) -> Result<Value, Error> {
        let output = self.call(args)?;
        let text = output.stdout.trim_ascii();
        if text.is_empty() {
            return Ok(Value::Object(Default::default()));
        }
        serde_json::from_slice(text).map_err(|error| ExposeError::Failed(match text {
            // JSON cut short holds the names of the user's devices: only where it broke is told.
            [b'{', ..] => format!("tailscale {}: {error}", args.join(" ")),
            _ => told(args, &output),
        }))
    }

    /// `status --json` answers in every backend state, signed out included. The CLI says "failed
    /// to connect to local tailscaled" (or "local Tailscale service") when the daemon is not
    /// running: that is `Stopped`. Any other failure keeps its own words.
    fn host(&self) -> Result<String, Error> {
        match self.json(&["status", "--json"]) {
            Err(ExposeError::Failed(said)) if said.to_ascii_lowercase().contains("failed to connect to local tailscale") => Err(ExposeError::Stopped),
            other => host_of(&other?),
        }
    }
}

/// This computer's tailnet host name, when Tailscale runs and the tailnet has HTTPS: MagicDNS
/// names it with a trailing dot and any case; the contract's form is lowercase without the dot.
fn host_of(status: &Value) -> Result<String, Error> {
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
enum Slot {
    Free,
    /// Exactly our proxy to `port` at `/`.
    Ours,
    Taken,
    Public,
}

/// What `expose` proxies to.
fn target(port: u16) -> String {
    format!("http://127.0.0.1:{port}")
}

/// Whether a stored proxy target is this port: what `expose` sets, or the same hand-typed with
/// `localhost` (the CLI takes `localhost:PORT` targets, as its package docs show).
fn is_ours(proxy: &str, port: u16) -> bool {
    let proxy = proxy.trim_end_matches('/');
    proxy == target(port) || proxy == format!("http://localhost:{port}")
}

/// Reads `tailscale serve status --json` for `host:443`.
fn slot(config: &Value, host: &str, port: u16) -> Slot {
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
    // A `tailscale serve` running in someone's terminal holds its port under `Foreground`; Serve
    // refuses a background listener on that port.
    let foreground = config.get("Foreground").and_then(Value::as_object)
        .is_some_and(|sessions| sessions.values().any(|session| session.pointer("/TCP/443").is_some()));
    match (tcp, web) {
        (None, None) if foreground => Slot::Taken,
        (None, None) => Slot::Free,
        (_, Some(web)) => {
            let handlers = web.get("Handlers").and_then(Value::as_object);
            let ours = handlers.is_some_and(|h| {
                h.len() == 1 && h.get("/").and_then(|r| r.get("Proxy")).and_then(Value::as_str)
                    .is_some_and(|p| is_ours(p, port))
            });
            let plain_https = tcp.is_none_or(|t| t.get("HTTPS").and_then(Value::as_bool) == Some(true) && t.get("TCPForward").is_none());
            if ours && plain_https { Slot::Ours } else { Slot::Taken }
        }
        (Some(_), None) => Slot::Taken,
    }
}

impl RemoteExposure for Tailscale {
    type Text = String;

    fn tool(&self) -> String {
        typed()
    }

    fn expose(&self, port: u16) -> Result<String, Error> {
        let host = self.host()?;
        match slot(&self.json(&["serve", "status", "--json"])?, &host, port) {
            Slot::Ours => return Ok(host),
            Slot::Taken => return Err(ExposeError::Taken),
            Slot::Public => return Err(ExposeError::Public),
            Slot::Free => {}
        }
        self.call(&["serve", "--bg", "--https=443", &target(port)])?;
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

    /// A background serve comes back after `tailscale down`, a restart or a reboot, so it is looked
    /// for whether or not Tailscale runs now, under whatever host name it was set for.
    fn served(&self, port: u16) -> Result<String, Error> {
        let host = self.host()?;
        match slot(&self.json(&["serve", "status", "--json"])?, &host, port) {
            Slot::Ours => Ok(host),
            Slot::Free => Err(ExposeError::Gone),
            Slot::Taken => Err(ExposeError::Taken),
            Slot::Public => Err(ExposeError::Public),
        }
    }

    fn withdraw(&self, port: u16) -> Result<(), Error> {
        let served = |config: &Value| {
            config.get("Web").and_then(Value::as_object).is_some_and(|web| {
                web.keys().filter_map(|key| key.strip_suffix(":443")).any(|host| slot(config, host, port) == Slot::Ours)
            })
        };
        let config = match self.json(&["serve", "status", "--json"]) {
            // No CLI, no serve config to take back.
            Err(ExposeError::Missing) => return Ok(()),
            other => other?,
        };
        if !served(&config) {
            return Ok(());
        }
        self.call(&["serve", "--https=443", "off"])?;
        // `off` acts on this computer's current name; check rather than trust it.
        if served(&self.json(&["serve", "status", "--json"])?) {
            return Err(ExposeError::Failed("tailscale serve still proxies 443 to this app".into()));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests;
