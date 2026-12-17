//! Seats talking to each other (`xhana`): a request or a response is a prompt in the other seat's
//! queue, marked with who sent it. Who may talk to whom is the preset's published wiring, within
//! one group; two worker seats get a number of turnarounds until a user writes to the group again.

use crate::entry::{AgentEntry, Origin, Turn};
use crate::saved::Meta;
use crate::{Prompt, Seat, Sessions, State, lock};
use loom_contract::{AgentRuntime, ChatCursor, MAX_ROUND_TRIPS, WIRING_FILE, Wiring};
use loom_storage_io::AppData;
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::path::Path;

type Peers = BTreeMap<String, BTreeMap<String, u8>>;

/// Lines `read` gives unless asked for another number, and the most it gives.
pub const READ_LINES: usize = 20;
pub const MAX_READ_LINES: usize = 200;

/// Why a seat's command was refused: a code from `loom_contract::XHANA_ERRORS`, and the address
/// it is about when the message names one.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Refusal {
    pub code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub peer: Option<String>,
}

impl From<&'static str> for Refusal {
    fn from(code: &'static str) -> Self {
        Refusal { code, peer: None }
    }
}

type Result<T> = std::result::Result<T, Refusal>;

/// A request asks; a response answers. Both reach the other seat the same way.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Letter {
    Request,
    Response,
}

/// Where two worker seats' exchange stands: who sent last, and how often it turned around.
#[derive(Default)]
pub(crate) struct Exchange {
    last: String,
    turns: u8,
}

/// Each group's exchanges, by the pair of addresses (in order).
pub(crate) type Exchanges = HashMap<String, HashMap<(String, String), Exchange>>;

/// A seat another can see: where it is and how it is doing.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Peer {
    pub address: String,
    pub role: String,
    pub state: State,
    pub queued: usize,
    /// Turnarounds left with it; None when either side is the group's root (no limit).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turns_left: Option<u8>,
}

/// What `peers` answers: the caller's own seat and the seats it may talk to.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Roster {
    pub address: String,
    pub role: String,
    pub peers: Vec<Peer>,
}

/// A seat found in a group: its tab and seat.
struct Found {
    tab: String,
    seat: Seat,
}

fn pair(a: &str, b: &str) -> (String, String) {
    if a <= b { (a.to_owned(), b.to_owned()) } else { (b.to_owned(), a.to_owned()) }
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// The session whose agent holds `credential`, compared without stopping at the first difference.
    pub fn caller(&self, credential: &str) -> Option<String> {
        if credential.is_empty() {
            return None;
        }
        let tabs: Vec<_> = lock(&self.tabs).iter().map(|(tab, shared)| (tab.clone(), shared.clone())).collect();
        tabs.into_iter().find_map(|(tab, shared)| {
            let inner = shared.lock();
            inner.caller.as_deref().is_some_and(|held| same(held, credential)).then_some(tab)
        })
    }

    fn seat_of(&self, tab: &str) -> Option<Seat> {
        self.get(tab)?.lock().meta.seat.clone()
    }

    /// Every seat of `group`: open ones as they are now, the others as saved.
    fn seats(&self, group: &str) -> Vec<Found> {
        let mut found: Vec<Found> = lock(&self.tabs)
            .iter()
            .filter_map(|(tab, shared)| shared.lock().meta.seat.clone().map(|seat| Found { tab: tab.clone(), seat }))
            .filter(|f| f.seat.group == group)
            .collect();
        let open: Vec<_> = found.iter().map(|f| self.dir(&f.tab)).collect();
        for dir in std::fs::read_dir(self.root.join("sessions")).into_iter().flatten().flatten() {
            if open.contains(&dir.path()) {
                continue;
            }
            let meta = std::fs::read(dir.path().join("meta.json")).ok().and_then(|b| serde_json::from_slice::<Meta>(&b).ok());
            if let (Some(seat), Some(tab)) = (meta.and_then(|m| m.seat).filter(|s| s.group == group), dir.file_name().to_str()) {
                found.push(Found { tab: tab.to_owned(), seat });
            }
        }
        found
    }

    /// The caller's seat and the seat at `address` in its group, with the turnarounds the wiring
    /// gives their roles; `UNWIRED` when it gives none.
    fn reach(&self, from: &str, address: &str) -> Result<(Seat, Found, u8)> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        let other = self.seats(&me.group).into_iter().find(|f| f.seat.address == address && f.tab != from)
            .ok_or("UNKNOWN_ADDRESS")?;
        let turns = self.wired(&me, &other.seat.role).ok_or("UNWIRED")?;
        Ok((me, other, turns))
    }

    /// The turnarounds `me`'s role has with `role` in its preset's wiring, if they are wired.
    fn wired(&self, me: &Seat, role: &str) -> Option<u8> {
        let path = AppData(self.root.clone()).preset_published(&me.preset).join(WIRING_FILE);
        let wiring: Wiring<Peers> = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
        wiring.peers.get(&me.role)?.get(role).map(|turns| (*turns).min(MAX_ROUND_TRIPS))
    }

    /// Sends a request or a response from `from`'s seat to the seat at `to`. Returns what waits
    /// in its queue now. Two worker seats turning the exchange around past their limit get `LIMIT`.
    pub fn send(&self, from: &str, to: &str, letter: Letter, text: String, files: Vec<String>) -> Result<usize> {
        if text.trim().is_empty() && files.is_empty() {
            return Err("ARGS".into());
        }
        let (me, other, limit) = self.reach(from, to)?;
        let workers = me.group != from && other.seat.group != other.tab;
        let key = pair(&me.address, &other.seat.address);
        let mut exchanges = lock(&self.exchanges);
        let exchange = exchanges.entry(me.group.clone()).or_default();
        let turns = match exchange.get(&key) {
            Some(e) if workers && e.last != me.address => e.turns + 1,
            Some(e) => e.turns,
            None => 0,
        };
        if workers && turns > limit {
            return Err(Refusal { code: "LIMIT", peer: Some(other.seat.address) });
        }
        if self.get(&other.tab).is_none() && !self.restore(&other.tab) {
            return Err("ENDED".into());
        }
        let origin = match letter {
            Letter::Request => Origin::Request { from: me.address.clone() },
            Letter::Response => Origin::Response { from: me.address.clone() },
        };
        self.enqueue(&other.tab, Prompt { text, files, origin }).map_err(Refusal::from)?;
        if workers {
            exchange.insert(key, Exchange { last: me.address, turns });
        }
        drop(exchanges);
        Ok(self.status(&other.tab).map_or(0, |s| s.queued.len() + 1))
    }

    /// The user wrote to a seat of `group`: every exchange there starts over.
    pub(crate) fn user_wrote(&self, tab: &str) {
        if let Some(seat) = self.seat_of(tab) {
            lock(&self.exchanges).remove(&seat.group);
        }
    }

    /// The caller's seat and every seat of its group it may talk to.
    pub fn peers(&self, from: &str) -> Result<Roster> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        let exchanges = lock(&self.exchanges);
        let peers = self.seats(&me.group).into_iter()
            .filter(|f| f.tab != from)
            .filter_map(|f| {
                let limit = self.wired(&me, &f.seat.role)?;
                let status = self.status(&f.tab);
                let workers = me.group != from && f.seat.group != f.tab;
                let used = exchanges.get(&me.group).and_then(|e| e.get(&pair(&me.address, &f.seat.address))).map_or(0, |e| e.turns);
                Some(Peer {
                    address: f.seat.address,
                    role: f.seat.role,
                    state: status.as_ref().map_or(State::Ended, |s| s.state),
                    queued: status.map_or(0, |s| s.queued.len()),
                    turns_left: workers.then(|| limit.saturating_sub(used)),
                })
            })
            .collect();
        Ok(Roster { address: me.address, role: me.role, peers })
    }

    /// The seat at `of`: a line on how it is doing, then the last `lines` lines of its conversation.
    pub fn read_seat(&self, from: &str, of: &str, lines: Option<usize>) -> Result<String> {
        let (_, other, _) = self.reach(from, of)?;
        let lines = lines.unwrap_or(READ_LINES).clamp(1, MAX_READ_LINES);
        let Some(shared) = self.get(&other.tab) else {
            return Ok(format!("{} ({}) · ended", other.seat.address, other.seat.role));
        };
        let status = shared.store.status();
        let reading = shared.store.read(ChatCursor::default());
        let mut text: Vec<String> = Vec::new();
        for turn in reading.chat.history.turns.iter().map(|t| &**t).chain(reading.chat.tail.as_deref()) {
            transcript(turn, &mut text);
        }
        let skip = text.len().saturating_sub(lines);
        let state = serde_json::to_value(status.state).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default();
        let head = format!("{} ({}) · {state} · {} queued", other.seat.address, other.seat.role, status.queued.len());
        Ok(std::iter::once(head).chain(text.into_iter().skip(skip)).collect::<Vec<_>>().join("\n"))
    }

    /// Whether the caller may open a seat of `role` in its group: the preset and group it goes in.
    pub fn may_open(&self, from: &str, role: &str) -> Result<(String, String)> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        self.wired(&me, role).ok_or("UNWIRED")?;
        Ok((me.preset, me.group))
    }

    /// Whether the caller may close the seat at `address`: its tab. Never the group's root or itself.
    pub fn may_close(&self, from: &str, address: &str) -> Result<String> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        if address == me.address {
            return Err("SELF".into());
        }
        let (_, other, _) = self.reach(from, address)?;
        if other.tab == me.group {
            return Err("ROOT".into());
        }
        Ok(other.tab)
    }
}

/// A turn as lines another seat reads: who wrote in, what the agent said, the tools it ran, how
/// it ended. Thoughts, tool contents and other blocks are left out.
fn transcript(turn: &Turn, out: &mut Vec<String>) {
    for entry in &turn.entries {
        match entry {
            AgentEntry::User { text, origin, .. } => {
                let who = match origin {
                    Origin::User => "user".to_owned(),
                    Origin::Request { from } => format!("request from {from}"),
                    Origin::Response { from } => format!("response from {from}"),
                };
                let mut lines = text.lines();
                out.push(format!("> [{who}] {}", lines.next().unwrap_or_default()));
                out.extend(lines.map(|l| format!("> {l}")));
            }
            AgentEntry::Message { text } => out.extend(text.lines().map(str::to_owned)),
            AgentEntry::Tool { call, .. } => {
                let field = |name| call.get(name).and_then(Value::as_str).unwrap_or_default();
                out.push(format!("· tool: {} ({})", field("title"), field("status")));
            }
            AgentEntry::End { stop, .. } => {
                let why = stop.map_or("cut off".to_owned(), |s| serde_json::to_value(s).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default());
                out.push(format!("— end ({why})"));
            }
            AgentEntry::NewSession => out.push("— new agent session".to_owned()),
            AgentEntry::Thought { .. } | AgentEntry::Content { .. } | AgentEntry::Plan { .. } => {}
        }
    }
}

/// Compares without stopping at the first difference.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// A fresh credential for a session's agent: 32 random bytes as hex.
pub(crate) fn credential() -> Option<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
