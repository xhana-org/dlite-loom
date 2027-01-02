//! Reads each agent's remaining subscription quota from what its own CLI keeps on this machine.
//! Tokens are only read, never refreshed: the CLI that wrote them owns them.

use loom_contract::{QuotaError, QuotaWindow};
use serde_json::Value;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use QuotaError::{Expired, Failed, Rejected, SignedOut};

type Window = QuotaWindow<String>;

/// How one agent's quota is read.
pub struct Reader {
    agent: &'static str,
    /// Reading it has a cost of its own, so it waits to be asked.
    pub on_request: bool,
    read: fn(Option<&Path>, Option<Command>) -> Result<Vec<Window>, QuotaError>,
}

/// The agents whose quota is read without them telling it.
static READERS: &[Reader] = &[
    Reader { agent: "claude", on_request: false, read: |home, _| claude(home) },
    Reader { agent: "codex", on_request: false, read: |home, _| codex(home) },
    // Each `agy /usage` refreshes the quota on Google's side.
    Reader { agent: "antigravity", on_request: true, read: |_, launch| antigravity(launch) },
];

/// How `agent`'s quota is read here; None when only the agent itself can tell it.
pub fn reader(agent: &str) -> Option<&'static Reader> {
    READERS.iter().find(|r| r.agent == agent)
}

impl Reader {
    /// Reads this computer's own files: an adapter in another runtime keeps its sign-in elsewhere.
    /// `home`: the folder of the account to read, None for the agent's own (where its CLI keeps it).
    /// `launch`: the command that starts the agent's ACP side, None when it is not installed.
    pub fn fetch(&self, home: Option<&Path>, launch: Option<Command>) -> Result<Vec<Window>, QuotaError> {
        let windows = (self.read)(home, launch)?;
        if windows.is_empty() {
            eprintln!("[quota] fallback({}) returned empty windows", self.agent);
            return Err(Failed);
        }
        Ok(windows)
    }
}

/// Claude Code's own token → Claude's OAuth usage endpoint (undocumented).
fn claude(home: Option<&Path>) -> Result<Vec<Window>, QuotaError> {
    let creds = claude_credentials(home)?;
    let oauth = &creds["claudeAiOauth"];
    let token = oauth["accessToken"].as_str().ok_or(SignedOut)?;
    if oauth["expiresAt"].as_i64().is_some_and(|ms| ms <= now() * 1000) {
        return Err(Expired);
    }
    let bearer = format!("Bearer {token}");
    let usage = get(
        "https://api.anthropic.com/api/oauth/usage",
        &[("Authorization", &bearer), ("anthropic-beta", "oauth-2025-04-20")],
    )?;
    Ok(claude_windows(&usage))
}

/// Claude Code keeps its sign-in in the macOS Keychain; elsewhere, or when the Keychain refuses it,
/// in `.credentials.json` in its folder.
fn claude_credentials(home: Option<&Path>) -> Result<Value, QuotaError> {
    let named = home.map(Path::to_path_buf).or_else(|| std::env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from));
    let kept = cfg!(target_os = "macos").then(|| {
        let service = claude_keychain_service(named.as_deref());
        let read = Command::new("/usr/bin/security").args(["find-generic-password", "-s", &service, "-w"]).output().ok()?;
        serde_json::from_slice(&read.stdout).ok()
    }).flatten();
    match kept {
        Some(creds) => Ok(creds),
        None => read_json(&config_dir(home, "CLAUDE_CONFIG_DIR", ".claude")?.join(".credentials.json")),
    }
}

/// The Keychain item of the sign-in (undocumented): one for the default folder, and one for each
/// folder named to the CLI, by the start of its path's hash.
fn claude_keychain_service(folder: Option<&Path>) -> String {
    use sha2::{Digest, Sha256};
    let suffix = folder.map(|folder| {
        let hash = Sha256::digest(folder.to_string_lossy().as_bytes());
        hash[..4].iter().fold("-".to_owned(), |hex, byte| format!("{hex}{byte:02x}"))
    });
    format!("Claude Code-credentials{}", suffix.unwrap_or_default())
}

fn claude_windows(usage: &Value) -> Vec<Window> {
    let fields = usage.as_object().into_iter().flatten();
    fields
        .filter_map(|(key, w)| {
            // `seven_day_opus` is the weekly window of the Opus models only.
            let (span, scope) = ["five_hour", "seven_day"].iter().find_map(|span| match key.strip_prefix(span)? {
                "" => Some((span, None)),
                rest => Some((span, Some(rest.strip_prefix('_')?.to_owned()))),
            })?;
            window(span.to_string(), scope, &w["utilization"], w["resets_at"].as_str().and_then(parse_iso))
        })
        .collect()
}

/// Newest Codex session log with rate limits; the usage endpoint (undocumented) only when the
/// log's windows have all reset since.
fn codex(home: Option<&Path>) -> Result<Vec<Window>, QuotaError> {
    let root = config_dir(home, "CODEX_HOME", ".codex")?;
    let logged = codex_log(&root.join("sessions")).unwrap_or_default();
    if logged.iter().any(|w| w.resets_at.is_some_and(|at| at > now())) {
        return Ok(logged);
    }
    codex_api(&root).or_else(|error| if logged.is_empty() { Err(error) } else { Ok(logged) })
}

fn codex_log(sessions: &Path) -> Option<Vec<Window>> {
    // sessions/YYYY/MM/DD/rollout-*.jsonl: look in the two newest days, newest write first.
    let days: Vec<PathBuf> = newest(sessions, 2).iter()
        .flat_map(|year| newest(year, 2)).flat_map(|month| newest(&month, 2)).collect();
    let mut files: Vec<(SystemTime, PathBuf)> = days.iter()
        .flat_map(|day| std::fs::read_dir(day).into_iter().flatten().flatten())
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .collect();
    files.sort_by_key(|f| std::cmp::Reverse(f.0));
    // Logs grow to tens of MB and the newest entry sits at the end, so each file is read
    // backwards and the search stops at the first line with limits.
    files.iter().take(20).find_map(|(_, path)| last_line(path, TAIL_CHUNK, codex_line_windows))
}

fn codex_line_windows(line: &[u8]) -> Option<Vec<Window>> {
    let line = std::str::from_utf8(line).ok()?;
    if !line.contains("\"rate_limits\"") {
        return None;
    }
    let event: Value = serde_json::from_str(line).ok()?;
    let limits = &event["payload"]["rate_limits"];
    let windows: Vec<Window> = ["primary", "secondary"].iter()
        .filter_map(|slot| codex_window(slot, &limits[slot], limits[slot]["window_minutes"].as_i64(), limits[slot]["resets_at"].as_i64()))
        .collect();
    (!windows.is_empty()).then_some(windows)
}

const TAIL_CHUNK: usize = 64 * 1024;

/// The first `found` answer over the file's lines from the last one back, reading `chunk` bytes
/// at a time from the end. A line longer than a chunk is joined from its pieces once complete.
fn last_line<T>(path: &Path, chunk: usize, mut found: impl FnMut(&[u8]) -> Option<T>) -> Option<T> {
    use std::io::{Seek, SeekFrom};
    let mut file = std::fs::File::open(path).ok()?;
    let mut pos = file.metadata().ok()?.len();
    let mut buf = vec![0; chunk];
    // The line being assembled, its later pieces first.
    let mut pieces: Vec<Vec<u8>> = Vec::new();
    let mut line = |head: &[u8], pieces: &mut Vec<Vec<u8>>| -> Option<T> {
        if pieces.is_empty() {
            return found(head);
        }
        let mut whole = head.to_vec();
        whole.extend(pieces.drain(..).rev().flatten());
        found(&whole)
    };
    while pos > 0 {
        let start = pos.saturating_sub(chunk as u64);
        let len = (pos - start) as usize;
        file.seek(SeekFrom::Start(start)).ok()?;
        file.read_exact(&mut buf[..len]).ok()?;
        pos = start;
        let mut end = len;
        while let Some(newline) = buf[..end].iter().rposition(|&b| b == b'\n') {
            if let Some(hit) = line(&buf[newline + 1..end], &mut pieces) {
                return Some(hit);
            }
            end = newline;
        }
        pieces.push(buf[..end].to_vec());
    }
    line(&[], &mut pieces)
}

fn codex_api(root: &Path) -> Result<Vec<Window>, QuotaError> {
    let auth = read_json(&root.join("auth.json"))?;
    let tokens = &auth["tokens"];
    let bearer = format!("Bearer {}", tokens["access_token"].as_str().ok_or(SignedOut)?);
    let mut headers = vec![("Authorization", bearer.as_str())];
    if let Some(id) = tokens["account_id"].as_str() {
        headers.push(("ChatGPT-Account-Id", id));
    }
    Ok(wham_windows(&get("https://chatgpt.com/backend-api/wham/usage", &headers)?))
}

fn wham_windows(usage: &Value) -> Vec<Window> {
    let limit = &usage["rate_limit"];
    [("primary", "primary_window"), ("secondary", "secondary_window")].iter()
        .filter_map(|(slot, field)| {
            let w = &limit[field];
            codex_window(slot, w, w["limit_window_seconds"].as_i64().map(|s| s / 60), w["reset_at"].as_i64())
        })
        .collect()
}

fn codex_window(slot: &str, w: &Value, minutes: Option<i64>, resets_at: Option<i64>) -> Option<Window> {
    let label = match minutes {
        Some(300) => "five_hour".to_owned(),
        Some(10080) => "seven_day".to_owned(),
        Some(m) => format!("{m}m"),
        None => slot.to_owned(),
    };
    window(label, None, &w["used_percent"], resets_at)
}

/// `agy -p /usage --output-format json`. Each run refreshes the quota on Google's side.
fn antigravity(launch: Option<Command>) -> Result<Vec<Window>, QuotaError> {
    let raw = run_agy(agy_usage(&launch.ok_or(SignedOut)?)?)?;
    let data: Value = serde_json::from_slice(&raw).map_err(|err| {
        eprintln!("[quota] fallback(antigravity) invalid json from agy: {err}");
        Failed
    })?;
    if data["status"] != "SUCCESS" {
        // A Gemini API key sign-in has no subscription quota.
        let message = data["error"].as_str().unwrap_or_default().to_ascii_lowercase();
        let err = if message.contains("api key") || message.contains("api_key") { SignedOut } else { Failed };
        eprintln!("[quota] fallback(antigravity) agy status={}: {}", data["status"], data["error"]);
        return Err(err);
    }
    Ok(agy_windows(&data))
}

fn agy_windows(data: &Value) -> Vec<Window> {
    let groups = data["command"]["data"]["groups"].as_array().into_iter().flatten();
    groups.flat_map(|group| {
        let buckets = group["buckets"].as_array().into_iter().flatten();
        buckets.filter(|b| b["disabled"] != true).filter_map(|b| {
            let used = 100.0 - b["remaining_fraction"].as_f64()? * 100.0;
            let label = match b["window"].as_str()? {
                "5h" => "five_hour".to_owned(),
                "weekly" => "seven_day".to_owned(),
                other => other.to_owned(),
            };
            let scope = group["name"].as_str().map(str::to_owned);
            window(label, scope, &used.into(), b["reset_time"].as_str().and_then(parse_iso))
        }).collect::<Vec<_>>()
    }).collect()
}

/// The `agy … acp …` that `launch` is, with the usage command in place of `acp` and what follows. One
/// without `acp` is a program of the user's that need not take it.
fn agy_usage(launch: &Command) -> Result<Command, QuotaError> {
    let args: Vec<_> = launch.get_args().collect();
    let acp = args.iter().position(|arg| *arg == "acp").ok_or_else(|| {
        eprintln!("[quota] fallback(antigravity) is not started as agy acp, so its usage is not asked");
        Failed
    })?;
    let mut agy = Command::new(launch.get_program());
    agy.args(&args[..acp]).args(["-p", "/usage", "--output-format", "json"])
        .envs(launch.get_envs().filter_map(|(name, value)| Some((name, value?))));
    Ok(agy)
}

fn run_agy(mut agy: Command) -> Result<Vec<u8>, QuotaError> {
    agy.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        agy.creation_flags(0x08000000);
    }
    let mut child = agy.spawn().map_err(|err| {
        eprintln!("[quota] fallback(antigravity) agy did not start: {err}");
        Failed
    })?;
    let mut stdout = child.stdout.take().ok_or(Failed)?;
    let reader = std::thread::spawn(move || {
        let mut out = Vec::new();
        stdout.read_to_end(&mut out).map(|_| out)
    });
    let deadline = Instant::now() + Duration::from_secs(20);
    while child.try_wait().ok().flatten().is_none() {
        if Instant::now() > deadline {
            let _ = child.kill();
            eprintln!("[quota] fallback(antigravity) agy /usage timed out after 20s");
            return Err(Failed);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    reader.join().ok().and_then(Result::ok).ok_or_else(|| {
        eprintln!("[quota] fallback(antigravity) failed to read agy stdout");
        Failed
    })
}

fn window(label: String, scope: Option<String>, used_pct: &Value, resets_at: Option<i64>) -> Option<Window> {
    Some(Window { label, scope, used_pct: used_pct.as_f64()? as f32, resets_at: resets_at.filter(|&at| at > 0) })
}

/// An account's folder; for the agent's own, where its CLI looks: the folder variable `var`, else
/// `default` under home.
fn config_dir(home: Option<&Path>, var: &str, default: &str) -> Result<PathBuf, QuotaError> {
    home.map(Path::to_path_buf).or_else(|| std::env::var_os(var).map(PathBuf::from))
        .or_else(|| std::env::home_dir().map(|home| home.join(default)))
        .ok_or(SignedOut)
}

fn read_json(path: &Path) -> Result<Value, QuotaError> {
    let text = std::fs::read_to_string(path).map_err(|_| SignedOut)?;
    serde_json::from_str(&text).map_err(|_| SignedOut)
}

fn get(url: &str, headers: &[(&str, &str)]) -> Result<Value, QuotaError> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(15)))
        .http_status_as_error(false)
        .build()
        .into();
    let request = headers.iter().fold(agent.get(url), |r, (k, v)| r.header(*k, *v));
    let mut response = request.call().map_err(|err| {
        eprintln!("[quota] HTTP GET {url} transport error: {err}");
        Failed
    })?;
    let status = response.status().as_u16();
    match status {
        200..=299 => {}
        401 | 403 => {
            let body = response.body_mut().read_to_string().unwrap_or_default();
            eprintln!("[quota] HTTP GET {url} rejected ({status}): {}", snippet(&body));
            return Err(Rejected);
        }
        _ => {
            let body = response.body_mut().read_to_string().unwrap_or_default();
            eprintln!("[quota] HTTP GET {url} failed ({status}): {}", snippet(&body));
            return Err(Failed);
        }
    }
    let body = response.body_mut().read_to_string().map_err(|err| {
        eprintln!("[quota] HTTP GET {url} read body error: {err}");
        Failed
    })?;
    serde_json::from_str(&body).map_err(|err| {
        eprintln!("[quota] HTTP GET {url} json parse error: {err}");
        Failed
    })
}

fn snippet(body: &str) -> String {
    let compact: String = body.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut out: String = compact.chars().take(200).collect();
    if compact.chars().count() > 200 {
        out.push_str("...");
    }
    out
}

fn newest(dir: &Path, count: usize) -> Vec<PathBuf> {
    let mut entries: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect();
    entries.sort_by(|a, b| b.cmp(a));
    entries.truncate(count);
    entries
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

/// `2026-12-13T04:00:00.123+09:00` or `…Z` → Unix seconds.
fn parse_iso(text: &str) -> Option<i64> {
    let (date, time) = text.split_once('T')?;
    let num = |s: &str| s.parse::<i64>().ok();
    let mut d = date.splitn(3, '-').map(num);
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let mut t = time.get(..8)?.splitn(3, ':').map(num);
    let (h, min, s) = (t.next()??, t.next()??, t.next()??);
    let zone = time[8..].trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let offset = match zone {
        "" | "Z" => 0,
        _ => {
            let (zh, zm) = zone[1..].split_once(':')?;
            let sign = if zone.starts_with('-') { -1 } else { 1 };
            sign * (num(zh)? * 3600 + num(zm)? * 60)
        }
    };
    // Days from civil date (H. Hinnant).
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + day - 1;
    let days = era * 146_097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719_468;
    Some(days * 86_400 + h * 3600 + min * 60 + s - offset)
}

#[cfg(test)]
mod tests;
