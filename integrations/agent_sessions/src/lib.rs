//! Reads which model and effort a running agent CLI uses from the session log it writes itself:
//! Codex's rollout file (`turn_context` lines) and Claude Code's transcript (`message.model` on
//! assistant lines). Antigravity keeps no readable log, so it stays unknown. The same logs give
//! each prompt's tool calls (`turns`).

mod turns;

use loom_contract::{Agent, AgentCall, AgentItem, AgentRun, AgentSessions, AgentTurn};
use serde_json::Value;
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

type Run = AgentRun<String>;

/// A log may start a little before the shell reports the command (clocks, buffering).
const EARLY_MS: i64 = 5_000;
/// The longest first line read to find where and when a session started.
const HEAD_BYTES: u64 = 1 << 20;
const TAIL_CHUNK: usize = 64 * 1024;

#[derive(Default)]
pub struct AgentLogs {
    /// The log found for a session, so later reads only tail it.
    found: Mutex<HashMap<(&'static str, String, i64), PathBuf>>,
    /// Each log read so far for its turns, so a later read parses only what was appended.
    read: Mutex<HashMap<PathBuf, turns::Reader>>,
}

impl AgentLogs {
    /// The log of the `agent` session started in `directory` at or after `since_ms`.
    fn log(&self, agent: Agent, directory: Option<&str>, since_ms: i64) -> Option<PathBuf> {
        let key = (agent.key(), directory.unwrap_or_default().to_owned(), since_ms);
        if let Some(path) = self.found.lock().unwrap().get(&key) {
            return Some(path.clone());
        }
        let path = match agent {
            Agent::Codex => codex_log(&home("CODEX_HOME", ".codex")?.join("sessions"), directory, since_ms)?,
            Agent::Claude => claude_log(&home("CLAUDE_CONFIG_DIR", ".claude")?.join("projects"), directory, since_ms)?,
            Agent::Antigravity => return None,
        };
        self.found.lock().unwrap().insert(key, path.clone());
        Some(path)
    }
}

impl AgentSessions for AgentLogs {
    type Text = String;
    type Directory = str;
    type Items = Vec<AgentItem<String>>;
    type Turns = Vec<AgentTurn<String, Vec<AgentItem<String>>>>;
    fn running(&self, agent: Agent, directory: Option<&str>, since_ms: i64) -> Option<Run> {
        let path = self.log(agent, directory, since_ms)?;
        match agent {
            Agent::Codex => last_line(&path, TAIL_CHUNK, codex_turn),
            Agent::Claude => last_line(&path, TAIL_CHUNK, claude_turn),
            Agent::Antigravity => None,
        }
    }
    fn turns(&self, agent: Agent, directory: Option<&str>, since_ms: i64) -> Option<Self::Turns> {
        let path = self.log(agent, directory, since_ms)?;
        let mut read = self.read.lock().unwrap();
        let reader = read.entry(path.clone()).or_insert_with(|| turns::Reader::new(agent));
        reader.read(&path)
    }
}

/// `sessions/YYYY/MM/DD/rollout-*.jsonl` whose `session_meta` names `directory` and starts
/// at or after `since_ms`; the earliest such start is this terminal's session.
fn codex_log(sessions: &Path, directory: Option<&str>, since_ms: i64) -> Option<PathBuf> {
    let days = newest(sessions, 2)
        .iter()
        .flat_map(|year| newest(year, 2))
        .flat_map(|month| newest(&month, 2))
        .collect::<Vec<_>>();
    earliest(days.iter().flat_map(|day| recent_files(day, since_ms)), |path| {
        let line = first_lines(path, 1).into_iter().next()?;
        (line["type"] == "session_meta").then_some(())?;
        let payload = &line["payload"];
        let start = parse_iso(payload["timestamp"].as_str().or(line["timestamp"].as_str())?)?;
        Some((start, payload["cwd"].as_str()?.to_owned()))
    }, directory, since_ms)
}

/// `projects/<project>/<session>.jsonl` whose first lines name `directory` and start at or
/// after `since_ms`.
fn claude_log(projects: &Path, directory: Option<&str>, since_ms: i64) -> Option<PathBuf> {
    let folders = std::fs::read_dir(projects).into_iter().flatten().flatten()
        .map(|entry| entry.path())
        .filter(|path| modified_ms(path).is_some_and(|at| at >= since_ms - EARLY_MS));
    let files: Vec<PathBuf> = folders.flat_map(|folder| recent_files(&folder, since_ms)).collect();
    earliest(files.into_iter(), |path| {
        let lines = first_lines(path, 20);
        let start = lines.iter().find_map(|l| parse_iso(l["timestamp"].as_str()?))?;
        let cwd = lines.iter().find_map(|l| l["cwd"].as_str())?.to_owned();
        Some((start, cwd))
    }, directory, since_ms)
}

/// The file whose session started first at or after `since_ms` in `directory`.
fn earliest(
    files: impl Iterator<Item = PathBuf>,
    start: impl Fn(&Path) -> Option<(i64, String)>,
    directory: Option<&str>,
    since_ms: i64,
) -> Option<PathBuf> {
    files
        .filter_map(|path| {
            let (at, cwd) = start(&path)?;
            (at >= since_ms - EARLY_MS && directory.is_none_or(|d| same_directory(d, &cwd))).then_some((at, path))
        })
        .min_by_key(|(at, _)| *at)
        .map(|(_, path)| path)
}

fn codex_turn(line: &[u8]) -> Option<Run> {
    let line: Value = serde_json::from_slice(line).ok()?;
    (line["type"] == "turn_context").then_some(())?;
    let payload = &line["payload"];
    Some(Run {
        model: text(&payload["model"]),
        effort: text(&payload["effort"]),
        at_ms: parse_iso(line["timestamp"].as_str()?)?,
    })
}

fn claude_turn(line: &[u8]) -> Option<Run> {
    let line: Value = serde_json::from_slice(line).ok()?;
    // Subagents write to the same transcript with their own model.
    if line["type"] != "assistant" || line["isSidechain"] == true {
        return None;
    }
    let model = text(&line["message"]["model"]).filter(|m| m != "<synthetic>")?;
    Some(Run { model: Some(model), effort: None, at_ms: parse_iso(line["timestamp"].as_str()?)? })
}

fn text(value: &Value) -> Option<String> {
    value.as_str().filter(|s| !s.is_empty()).map(str::to_owned)
}

/// `C:\a\b`, `/C:/a/b/` and `c:/a/b` name the same folder on Windows; elsewhere only a trailing
/// slash is ignored.
fn same_directory(a: &str, b: &str) -> bool {
    fn plain(path: &str) -> String {
        let path = path.replace('\\', "/");
        let path = match path.as_bytes() {
            [b'/', drive, b':', ..] if drive.is_ascii_alphabetic() => &path[1..],
            _ => &path,
        };
        let path = path.trim_end_matches('/');
        if cfg!(windows) { path.to_lowercase() } else { path.to_owned() }
    }
    plain(a) == plain(b)
}

fn home(var: &str, default: &str) -> Option<PathBuf> {
    std::env::var_os(var).map(PathBuf::from).or_else(|| std::env::home_dir().map(|home| home.join(default)))
}

fn recent_files(dir: &Path, since_ms: i64) -> Vec<PathBuf> {
    std::fs::read_dir(dir).into_iter().flatten().flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
        .filter(|path| modified_ms(path).is_some_and(|at| at >= since_ms - EARLY_MS))
        .collect()
}

fn modified_ms(path: &Path) -> Option<i64> {
    let at = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(at.duration_since(UNIX_EPOCH).ok()?.as_millis() as i64)
}

fn newest(dir: &Path, count: usize) -> Vec<PathBuf> {
    let mut entries: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).collect();
    entries.sort_by(|a, b| b.cmp(a));
    entries.truncate(count);
    entries
}

/// Up to `count` complete JSON lines from the start of the file, within `HEAD_BYTES`.
fn first_lines(path: &Path, count: usize) -> Vec<Value> {
    let Ok(file) = File::open(path) else { return Vec::new() };
    let mut reader = BufReader::new(file.take(HEAD_BYTES));
    let mut lines = Vec::new();
    let mut buf = Vec::new();
    while lines.len() < count {
        buf.clear();
        match reader.read_until(b'\n', &mut buf) {
            Ok(0) | Err(_) => break,
            Ok(_) if buf.last() == Some(&b'\n') => {
                if let Ok(value) = serde_json::from_slice(&buf) {
                    lines.push(value);
                }
            }
            Ok(_) => break,
        }
    }
    lines
}

/// The first `found` answer over the file's lines from the last one back, reading `chunk` bytes
/// at a time from the end. A line longer than a chunk is joined from its pieces once complete.
fn last_line<T>(path: &Path, chunk: usize, mut found: impl FnMut(&[u8]) -> Option<T>) -> Option<T> {
    let mut file = File::open(path).ok()?;
    let mut pos = file.metadata().ok()?.len();
    let mut buf = vec![0; chunk];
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

/// `2026-12-13T04:00:00.123+09:00` or `…Z` → Unix milliseconds.
fn parse_iso(text: &str) -> Option<i64> {
    let (date, time) = text.split_once('T')?;
    let num = |s: &str| s.parse::<i64>().ok();
    let mut d = date.splitn(3, '-').map(num);
    let (y, m, day) = (d.next()??, d.next()??, d.next()??);
    let mut t = time.get(..8)?.splitn(3, ':').map(num);
    let (h, min, s) = (t.next()??, t.next()??, t.next()??);
    let rest = &time[8..];
    let fraction = rest.strip_prefix('.').map_or("", |r| &r[..r.find(|c: char| !c.is_ascii_digit()).unwrap_or(r.len())]);
    let millis = fraction.chars().chain("000".chars()).take(3).collect::<String>().parse::<i64>().ok()?;
    let zone = rest.trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let offset = match zone {
        "" | "Z" => 0,
        _ => {
            let (zh, zm) = zone.get(1..)?.split_once(':')?;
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
    Some((days * 86_400 + h * 3600 + min * 60 + s - offset) * 1000 + millis)
}

#[cfg(test)]
mod tests;
