//! Seats talking to each other (`xhana`): a request or a response is a prompt in the other seat's
//! queue, marked with who sent it. Who may talk to whom is the wiring of the preset's save that passed, within
//! one group; two worker seats get a number of turnarounds until a user writes to the group again.

use crate::entry::Origin;
use crate::saved::Saved;
use crate::{OptionValue, Problem, Prompt, Seat, Seating, Sessions, State, Status, lock, now_ms};
use loom_contract::{Account, AgentError, GitError};
use loom_contract::{AgentRuntime, ChatCursor, MAX_ROUND_TRIPS, RoleModel, Wiring, head::PEERS_AFTER_IDLE};
use serde::Serialize;
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::path::{Path, PathBuf};

type Peers = BTreeMap<String, BTreeMap<String, u8>>;
type Roles = BTreeSet<String>;
pub(crate) type Models = BTreeMap<String, Vec<RoleModel<String>>>;
type Seats = Vec<String>;
/// A preset's wiring as `agent_session` reads it.
pub(crate) type Wired = Wiring<Peers, Roles, Models, Seats, PathBuf>;

/// How seats of the preset of key `preset` are wired, by its save that passed.
pub(crate) fn wiring(presets: &crate::PresetsCell, preset: &str) -> Option<Wired> {
    lock(presets).clone()?.wiring(preset)
}

/// What a seat reads and the folder its file messages go in, by its preset's save that passed: what
/// its tool calls are matched against. A session keeps it until a new save of its preset is served.
#[derive(Default)]
pub(crate) struct Reads {
    pub(crate) docs: Vec<String>,
    pub(crate) messages: Option<PathBuf>,
}

/// What `seat`, on `tab`, reads; nothing for no seat, or when its preset has no save that passed.
pub(crate) fn reads(presets: &crate::PresetsCell, seat: Option<&Seat>, tab: &str) -> Reads {
    let Some(seat) = seat else { return Reads::default() };
    let docs = lock(presets).clone().and_then(|l| l.list(&seat.preset, &seat.role, tab).ok()).unwrap_or_default();
    Reads { docs, messages: wiring(presets, &seat.preset).and_then(|w| w.messages) }
}

/// The entry `seat`'s role is come in by, as it goes ahead of the seat's first prompt; none when no
/// entry enters the role, or its preset has no save that passed.
pub(crate) fn entry(presets: &crate::PresetsCell, seat: &Seat) -> Option<String> {
    lock(presets).clone()?.entry(&seat.preset, &seat.role).ok().flatten()
}

/// Whether `seat`'s role notifies the user when a turn ends (`notifyDone` in its preset's wiring).
pub(crate) fn notifies(presets: &crate::PresetsCell, seat: &Seat) -> bool {
    wiring(presets, &seat.preset).is_some_and(|w| w.notify.contains(&seat.role))
}

/// A role a new chat can take a seat as: the key the wiring calls it, and the models it prefers.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct ChatRole {
    pub key: String,
    pub models: Vec<RoleModel<String>>,
}


/// Lines `peek` gives unless asked for another number, and the most it gives.
const PEEK_LINES: usize = 10;
const MAX_PEEK_LINES: usize = 100;
/// What `xhana relay` takes for no relay at the seat's limit.
const OFF: &str = "off";

/// Why a seat's command was refused: a code from `loom_contract::XHANA_ERRORS`, and what its
/// message names: the seat it is about, the group's root to report to, or git's own words.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct Refusal {
    pub code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub peer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl From<&'static str> for Refusal {
    fn from(code: &'static str) -> Self {
        Refusal { code, peer: None, root: None, detail: None }
    }
}

type Result<T> = std::result::Result<T, Refusal>;

/// What `xhana create` asks for: a seat of `role`, its session on the model key `model`, working on
/// `branch` in its worktree when given.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct OpenSeat {
    pub role: String,
    /// The model key: `agent/model/effort`, or `agent/model` for the agent's own effort.
    pub model: String,
    pub branch: Option<String>,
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
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Peer {
    pub address: String,
    pub role: String,
    /// The model key it runs on (`agent/model/effort`), as its agent last reported it.
    pub model: Option<String>,
    /// The account its agent signs in with, by key, when it is not the agent's own.
    pub account: Option<String>,
    /// The branch checked out where it works.
    pub branch: Option<String>,
    /// How it is doing; an idle one says for how long (`idle 6 min`, `idle 60+ min`), which tells
    /// whether its agent's prompt cache is likely still warm.
    pub state: String,
    pub queued: usize,
    /// How full its context window is: `34%`, and `over 73%` from 70%, where the caller should mind it.
    pub context: Option<String>,
}

/// What `peers` answers: the caller's own seat and the seats it may talk to.
#[derive(Clone, PartialEq, Eq, Debug)]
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

    /// Queues `prompt` to a seat found in the caller's group. A session gone between finding it and
    /// queueing to it has ended.
    fn queue_to(&self, tab: &str, prompt: Prompt) -> Result<()> {
        self.enqueue(tab, prompt).map_err(|code| Refusal::from(if code == "NO_SESSION" { "ENDED" } else { code }))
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
            let meta = Saved::new(dir.path()).read_meta();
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

    /// The preset the caller's seat is of.
    pub fn preset_of(&self, from: &str) -> Result<String> {
        Ok(self.seat_of(from).ok_or("NO_SEAT")?.preset)
    }

    /// The turnarounds `me`'s role has with `role` in its preset's wiring, if they are wired.
    fn wired(&self, me: &Seat, role: &str) -> Option<u8> {
        let wiring = wiring(&self.presets, &me.preset)?;
        wiring.peers.get(&me.role)?.get(role).map(|turns| (*turns).min(MAX_ROUND_TRIPS))
    }

    /// Asks the seat at `to` something from `from`'s seat; its answer comes later as a response.
    /// Answers what waits in its queue now.
    pub fn request(&self, from: &str, to: &str, text: String, files: Vec<String>) -> Result<String> {
        self.send(from, to, |me| Origin::Request { from: me }, text, files).map(queued)
    }

    /// Answers the seat at `to` from `from`'s seat, and what waits in its queue now.
    pub fn respond(&self, from: &str, to: &str, text: String, files: Vec<String>) -> Result<String> {
        self.send(from, to, |me| Origin::Response { from: me }, text, files).map(queued)
    }

    /// Sends a letter from `from`'s seat to the seat at `to`, marked by `origin` with the sender's
    /// address. Two worker seats turning the exchange around past their limit get `LIMIT`.
    fn send(&self, from: &str, to: &str, origin: fn(String) -> Origin, text: String, files: Vec<String>) -> Result<usize> {
        if text.trim().is_empty() && files.is_empty() {
            return Err("ARGS".into());
        }
        let (me, other, limit) = self.reach(from, to)?;
        let workers = !me.is_root(from) && !other.seat.is_root(&other.tab);
        let key = pair(&me.address, &other.seat.address);
        let mut exchanges = lock(&self.exchanges);
        let exchange = exchanges.entry(me.group.clone()).or_default();
        let turns = match exchange.get(&key) {
            Some(e) if workers && e.last != me.address => e.turns + 1,
            Some(e) => e.turns,
            None => 0,
        };
        // The exchange stops here; the sender reports what it has to the group's root.
        if workers && turns > limit {
            let root = self.seats(&me.group).into_iter().find(|f| f.seat.is_root(&f.tab)).map(|f| f.seat.address);
            return Err(Refusal { code: "LIMIT", peer: Some(other.seat.address), root, detail: None });
        }
        if !self.awake(&other.tab) {
            return Err("ENDED".into());
        }
        let origin = origin(me.address.clone());
        self.queue_to(&other.tab, Prompt { text, files, origin })?;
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
        let worktrees = lock(&self.worktrees).clone();
        let peers = self.seats(&me.group).into_iter()
            .filter(|f| f.tab != from)
            .filter_map(|f| {
                self.wired(&me, &f.seat.role)?;
                let status = self.status(&f.tab);
                Some(Peer {
                    address: f.seat.address,
                    role: f.seat.role,
                    model: status.as_deref().and_then(model_of),
                    account: status.as_deref().filter(|s| s.account > 0).map(|s| Account { agent: &s.agent, n: s.account }.to_string()),
                    branch: status.as_deref().zip(worktrees.as_ref()).and_then(|(s, trees)| trees.branch_of(&s.directory)),
                    state: status.as_deref().map_or_else(|| "ended".to_owned(), state_text),
                    queued: status.as_ref().map_or(0, |s| s.queued.len()),
                    context: status.as_deref().and_then(context_of),
                })
            })
            .collect();
        Ok(Roster { address: me.address, role: me.role, peers })
    }

    /// What a group root that has not answered for `LONG_IDLE_MIN` minutes reads ahead of the
    /// user's next prompt: its peers, as `xhana peers` shows them. None when the setting is off,
    /// the tab is not a root or has no peers, or it answered within the hour.
    pub(crate) fn peers_after_idle(&self, tab: &str) -> Option<String> {
        if !loom_policy::store().current().chat.peers_after_idle || !self.seat_of(tab)?.is_root(tab) {
            return None;
        }
        let status = self.status(tab)?;
        let at = status.metrics.answered_ms.filter(|_| status.state == State::Idle)?;
        if now_ms().saturating_sub(at) / 60_000 < LONG_IDLE_MIN {
            return None;
        }
        peers_note(&self.peers(tab).ok()?)
    }

    /// The documents `ids` name, one after another, of those the caller's role reads; none is `ARGS`.
    /// One it cannot read refuses them all, naming it.
    pub fn read_doc(&self, from: &str, ids: &[String]) -> Result<Value> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        let presets = self.presets()?;
        let ids: Vec<&str> = ids.iter().map(|id| id.trim()).filter(|id| !id.is_empty()).collect();
        if ids.is_empty() {
            return Err("ARGS".into());
        }
        let texts = ids.iter()
            .map(|id| presets.read(&me.preset, &me.role, from, id).map_err(|code| Refusal { detail: Some((*id).to_owned()), ..Refusal::from(code) }))
            .collect::<Result<Vec<_>>>()?;
        Ok(Value::String(texts.join("\n")))
    }

    /// The roles a new chat can take a seat as in the preset of key `preset`, by its save that passed: what a seat
    /// follows, not an edit still unsaved.
    pub fn chat_roles(&self, preset: &str) -> Vec<ChatRole> {
        let Some(mut wiring) = wiring(&self.presets, preset) else { return Vec::new() };
        wiring
            .seats
            .into_iter()
            .map(|key| ChatRole { models: wiring.models.remove(&key).unwrap_or_default(), key })
            .collect()
    }

    /// A new save of the preset of key `preset` is served, changing documents `changed`: its seats read it afresh,
    /// and each that read it and whose role reads one of them names those in its next prompt.
    pub fn reread(&self, preset: &str, changed: &[String]) {
        let Ok(presets) = self.presets() else { return };
        let tabs: Vec<_> = lock(&self.tabs).values().cloned().collect();
        for shared in tabs {
            let mut inner = shared.lock();
            let Some(seat) = inner.meta.seat.clone().filter(|s| s.preset == preset) else { continue };
            inner.reads = None;
            if !inner.meta.briefed || changed.is_empty() {
                continue;
            }
            let Ok(reads) = presets.list(preset, &seat.role, &shared.tab) else { continue };
            inner.stale.extend(reads.into_iter().filter(|id| changed.contains(id)));
        }
    }

    /// Every seat: its tab, its preset and its role.
    pub fn seated(&self) -> Vec<(String, String, String)> {
        let tabs: Vec<_> = lock(&self.tabs).values().cloned().collect();
        tabs.iter().filter_map(|shared| shared.lock().meta.seat.clone().map(|seat| (shared.tab.clone(), seat.preset, seat.role))).collect()
    }

    /// The seat on `tab` reads other documents than before, `changed` of those it had saying otherwise: it
    /// reads them afresh, and names those in its next prompt.
    pub fn reread_by(&self, tab: &str, changed: &[String]) {
        let Some(shared) = lock(&self.tabs).get(tab).cloned() else { return };
        let mut inner = shared.lock();
        inner.reads = None;
        if inner.meta.briefed {
            inner.stale.extend(changed.iter().cloned());
        }
    }

    /// The seat at `of`: a line on how it is doing, then the last `lines` lines of its conversation.
    pub fn peek(&self, from: &str, of: &str, lines: Option<usize>) -> Result<String> {
        let (_, other, _) = self.reach(from, of)?;
        let lines = lines.unwrap_or(PEEK_LINES).clamp(1, MAX_PEEK_LINES);
        let Some(shared) = self.get(&other.tab) else {
            return Ok(format!("{} ({}) · ended", other.seat.address, other.seat.role));
        };
        let status = shared.store.status();
        let reading = shared.store.read(ChatCursor::default());
        let mut text: Vec<String> = Vec::new();
        for turn in reading.chat.history.turns.iter().map(|t| &**t).chain(reading.chat.tail.as_deref()) {
            crate::entry::transcript(turn, crate::entry::PEEK, &mut text);
        }
        let skip = text.len().saturating_sub(lines);
        let state = state_text(&status);
        let mut head = format!("{} ({}) · {state} · {} queued", other.seat.address, other.seat.role, status.queued.len());
        if let Some(context) = context_of(&status) {
            head.push_str(&format!(" · context {context}"));
        }
        Ok(std::iter::once(head).chain(text.into_iter().skip(skip)).collect::<Vec<_>>().join("\n"))
    }

    /// Has the seat at `address` compact its context: its agent's own `/compact` command, queued
    /// after what it is doing. Only the group's root may, and only where the agent offers it.
    pub fn compact(&self, from: &str, address: &str) -> Result<String> {
        let (me, other, _) = self.reach(from, address)?;
        if !me.is_root(from) {
            return Err("ROOT_ONLY".into());
        }
        if !self.awake(&other.tab) {
            return Err("ENDED".into());
        }
        if !self.status(&other.tab).is_some_and(|s| s.commands.iter().any(|c| c.name == COMPACT)) {
            return Err("UNSUPPORTED".into());
        }
        let prompt = Prompt { text: format!("/{COMPACT}"), files: Vec::new(), origin: Origin::Command { from: me.address } };
        self.queue_to(&other.tab, prompt)?;
        Ok(queued(self.status(&other.tab).map_or(0, |s| s.queued.len() + 1)))
    }

    /// Wakes the seat at `address` later (it goes on where it stopped): when its agent's used-up
    /// usage windows reset (else the reset its agent gave with its error), or `minutes` from now. The group's root only. Answers how long until then.
    pub fn resume_later(&self, from: &str, address: &str, minutes: Option<u64>) -> Result<String> {
        let (me, other, _) = self.reach(from, address)?;
        if !me.is_root(from) {
            return Err("ROOT_ONLY".into());
        }
        let now = (now_ms() / 1000) as i64;
        let at = match minutes {
            Some(minutes) => now + (minutes.min(7 * 24 * 60) * 60) as i64,
            // When its used-up usage windows reset, read afresh: it knows which window (five-hour,
            // weekly) stopped it, and the latest of them. The time the agent gave with its error
            // only when that tells nothing: it may name one window while another is used up too.
            None => {
                let status = self.status(&other.tab);
                let lookup = lock(&self.reset_of).clone();
                let windows = lookup.zip(status.as_ref()).and_then(|(reset_of, s)| reset_of(&Account { agent: &s.agent, n: s.account }.to_string()));
                let said = match status.and_then(|s| s.error.clone()) {
                    Some(AgentError::RateLimited { resets_at: Some(at), .. }) => Some(at),
                    _ => None,
                };
                windows.or(said).filter(|&at| at > now).ok_or("NO_RESET")?
            }
        };
        self.schedule_retry(&other.tab, at).map_err(|code| Refusal::from(match code {
            "NO_PROMPT" => "NO_TASK",
            "NO_SESSION" => "ENDED",
            code => code,
        }))?;
        Ok(span(at.saturating_sub(now).max(0) as u64))
    }

    /// The seat in `tab` is there to take a prompt: open as it is, or brought back (a saved one
    /// not reopened yet, or one whose agent ended). False when it cannot be.
    pub(crate) fn awake(&self, tab: &str) -> bool {
        let open = self.get(tab).is_some_and(|s| s.lock().state != State::Ended);
        open || self.restore(tab)
    }

    /// `xhana relay`: has the seat at `address` go on where `target` says (`crate::read_target`: an
    /// account key of any agent, `claude:1`, the model to run on there after it, `codex:1/gpt-5/high`)
    /// when its own account stops at its usage limit, a new agent session there that gets its last
    /// `turns` turns (the settings' `agents.relayTurns` when not given), the seat's address, role
    /// and group kept. At once when it is stopped there now, else whenever it is. `off`: it stops
    /// at its limit. The group's root only, and only while relay is on here (`RELAY_OFF`). Answers
    /// the target, `at its limit` after it when it waits for one.
    pub fn relay(&self, from: &str, address: &str, target: &str, turns: Option<u64>) -> Result<String> {
        if !loom_policy::store().relay() {
            return Err("RELAY_OFF".into());
        }
        let (me, other, _) = self.reach(from, address)?;
        if !me.is_root(from) {
            return Err("ROOT_ONLY".into());
        }
        // Any number: what fits in `HANDOFF_LINES` is handed over.
        let turns = match turns {
            Some(0) => return Err("ARGS".into()),
            turns => turns.map(|n| n.min(u32::MAX as u64) as u32),
        };
        let target = target.trim();
        let relay = if target == OFF {
            None
        } else {
            let (account, _) = crate::read_target(target, &BTreeMap::new()).filter(|(a, _)| self.runtime.knows(a.agent)).ok_or("NO_ACCOUNT")?;
            crate::account_home(&self.root, account.agent, account.n).map_err(|_| "NO_ACCOUNT")?;
            Some(target.to_owned())
        };
        let set = crate::Relay { target: relay.clone(), turns };
        let now = self.set_relay(&other.tab, set).map_err(|code| match code {
            "NO_SESSION" => Refusal::from("ENDED"),
            code => Refusal { detail: crate::refusal_detail(code), ..Refusal::from(code) },
        })?;
        Ok(match relay {
            None => OFF.to_owned(),
            Some(target) if now => target,
            Some(target) => format!("{target} at its limit"),
        })
    }

    /// Opens a seat of `role` in the caller's group: a worker tab under the group's root (from the
    /// places set), its session started on the agent and model asked for, in the tab's folder or,
    /// with a branch, that branch's worktree. The tab is taken away again when either fails. Answers
    /// the new seat's address, the one thing the caller did not give.
    pub fn open_seat(&self, from: &str, a: OpenSeat) -> Result<String> {
        let (preset, group) = self.may_open(from, &a.role)?;
        let (agent, model, effort) = self.split_model_key(a.model.trim()).ok_or("ARGS")?;
        let places = lock(&self.places).clone().ok_or("FULL")?;
        let place = places.place(&group)?;
        let settings = crate::model_settings(model, effort);
        let seating = Seating { preset, role: a.role.clone(), group };
        let branch = a.branch.as_deref().map(str::trim).filter(|b| !b.is_empty());
        let opened = self.seat_folder(place.folder, branch)
            .and_then(|folder| Ok(self.start(&place.tab, &agent, folder.as_deref(), settings, Some(seating))?))
            .and_then(|()| self.seat_of(&place.tab).map(|seat| seat.address).ok_or_else(|| "NO_SEAT".into()));
        if opened.is_err() {
            places.remove(&place.tab);
        }
        opened
    }

    /// Where a seat placed in `folder` works: there, or with `branch` that branch's worktree.
    fn seat_folder(&self, folder: Option<PathBuf>, branch: Option<&str>) -> Result<Option<PathBuf>> {
        let Some(branch) = branch else { return Ok(folder) };
        let folder = folder.ok_or("NO_REPO")?;
        let worktrees = lock(&self.worktrees).clone().ok_or("NO_GIT")?;
        match worktrees.worktree_for(&folder, branch) {
            Ok(worktree) => Ok(Some(worktree)),
            Err(GitError::Refused(text)) => Err(Refusal { detail: Some(text), ..Refusal::from("GIT") }),
            Err(GitError::Missing | GitError::Failed) => Err("NO_GIT".into()),
        }
    }

    /// Ends the seat at `address` in the caller's group and takes its tab away. Never the group's
    /// root or the caller itself.
    pub fn close_seat(&self, from: &str, address: &str) -> Result<String> {
        self.end_seat(from, address, Self::close).map(|()| "closed".to_owned())
    }

    /// Like `close_seat`, and the seat's agent-side session is deleted too.
    pub fn delete_seat(&self, from: &str, address: &str) -> Result<String> {
        self.end_seat(from, address, Self::delete).map(|()| "deleted".to_owned())
    }

    fn end_seat(&self, from: &str, address: &str, end: fn(&Self, &str)) -> Result<()> {
        let tab = self.may_close(from, address)?;
        if let Some(places) = lock(&self.places).clone() {
            places.remove(&tab);
        }
        end(self, &tab);
        Ok(())
    }

    /// Whether the caller may open a seat of `role` in its group: the preset and group it goes in.
    pub(crate) fn may_open(&self, from: &str, role: &str) -> Result<(String, String)> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        self.wired(&me, role).ok_or("UNWIRED")?;
        Ok((me.preset, me.group))
    }

    /// Whether the caller may close the seat at `address`: its tab. Never the group's root or itself.
    pub(crate) fn may_close(&self, from: &str, address: &str) -> Result<String> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        if address == me.address {
            return Err("SELF".into());
        }
        let (_, other, _) = self.reach(from, address)?;
        if other.seat.is_root(&other.tab) {
            return Err("ROOT".into());
        }
        Ok(other.tab)
    }
}

/// Why a worker seat stopped, as its group's root is told.
pub(crate) fn why_stopped(error: &Problem) -> String {
    match error {
        AgentError::RateLimited { resets_at, window } => {
            let window = window.as_deref().map(|w| format!(" ({w})")).unwrap_or_default();
            let reset = resets_at.map(|at| format!("; resets in {}", span(at.saturating_sub((now_ms() / 1000) as i64).max(0) as u64))).unwrap_or_default();
            format!("usage limit reached{window}{reset}")
        }
        AgentError::SignedOut(message) => format!("its agent is signed out: {message}"),
        AgentError::Refused(message) => format!("its agent refused: {message}"),
        AgentError::Failed(message) => format!("its turn failed: {message}"),
        AgentError::Missing => "its agent is not installed".to_owned(),
        AgentError::Ended => "its agent ended".to_owned(),
    }
}

/// A stretch of time as `2 h 13 min`, `13 min`, or `under a minute`.
fn span(seconds: u64) -> String {
    match (seconds / 3600, seconds % 3600 / 60) {
        (0, 0) => "under a minute".to_owned(),
        (0, m) => format!("{m} min"),
        (h, 0) => format!("{h} h"),
        (h, m) => format!("{h} h {m} min"),
    }
}

#[test]
fn spans_read_in_hours_and_minutes() {
    assert_eq!(span(30), "under a minute");
    assert_eq!(span(13 * 60 + 5), "13 min");
    assert_eq!(span(2 * 3600), "2 h");
    assert_eq!(span(2 * 3600 + 13 * 60), "2 h 13 min");
}

/// The agent command that compacts a session's context, as agents advertise it.
const COMPACT: &str = "compact";

fn context_of(status: &Status) -> Option<String> {
    status.metrics.context.and_then(|(used, size)| context_text(used, size))
}

/// A context window's fill as a peer reads it: its share, marked `over` from 70%, where the
/// caller should mind it.
fn context_text(used: u64, size: u64) -> Option<String> {
    let percent = (used.saturating_mul(100)).checked_div(size)?;
    Some(if percent < 70 { format!("{percent}%") } else { format!("over {percent}%") })
}

/// The model key a session runs on: its agent, then its `model` and `thought_level` options as
/// the agent last reported them; None until the agent reports a model.
fn model_of(status: &Status) -> Option<String> {
    let current = |name: &str| status.options.iter().find(|o| crate::is_option(o, name)).and_then(|o| match &o.current {
        OptionValue::Choice(value) if !value.is_empty() => Some(value.as_str()),
        _ => None,
    });
    let model = current(crate::MODEL)?;
    Some([Some(status.agent.as_str()), Some(model), current(crate::EFFORT)].into_iter().flatten().collect::<Vec<_>>().join("/"))
}

#[test]
fn a_peers_context_shows_its_share_and_is_flagged_from_seventy() {
    assert_eq!(context_text(49, 100), Some("49%".into()));
    assert_eq!(context_text(100_000, 200_000), Some("50%".into()));
    assert_eq!(context_text(139_000, 200_000), Some("69%".into()));
    assert_eq!(context_text(140_000, 200_000), Some("over 70%".into()));
    assert_eq!(context_text(1, 0), None);
}

/// What a letter's sender reads: how many wait in the seat's queue now, its own included.
fn queued(count: usize) -> String {
    format!("queued: {count}")
}

impl Roster {
    /// What `xhana peers` prints: the caller's own seat, then its peers a line each.
    pub fn text(&self) -> String {
        format!("address: {}\nrole: {}\npeers:\n{}", self.address, self.role, self.peer_lines())
    }

    fn peer_lines(&self) -> String {
        self.peers.iter().map(Peer::line).collect::<Vec<_>>().join("\n")
    }
}

impl Peer {
    /// One line, each field named, the ones it has not said left out.
    fn line(&self) -> String {
        let given = |key: &str, value: &Option<String>| value.as_ref().map(|v| format!(", {key}: {v}")).unwrap_or_default();
        format!("- address: {}, role: {}{}{}{}, state: {}, queued: {}{}", self.address, self.role, given("model", &self.model),
            given("account", &self.account), given("branch", &self.branch), self.state, self.queued, given("context", &self.context))
    }
}

/// The roster's peers as `xhana peers` lists them, under its head; none with no peers.
fn peers_note(roster: &Roster) -> Option<String> {
    (!roster.peers.is_empty()).then(|| format!("{PEERS_AFTER_IDLE}:\n{}\n\n", roster.peer_lines()))
}

#[test]
fn peers_and_the_idle_note_list_each_peer_the_same_way() {
    let peer = Peer { address: "pear".into(), role: "worker".into(), model: Some("claude/opus/high".into()), account: None, branch: None, state: "idle 3 min".into(), queued: 0, context: Some("40%".into()) };
    let roster = Roster { address: "apple".into(), role: "orchestrator".into(), peers: vec![peer] };
    let line = "- address: pear, role: worker, model: claude/opus/high, state: idle 3 min, queued: 0, context: 40%";
    assert_eq!(roster.text(), format!("address: apple\nrole: orchestrator\npeers:\n{line}"));
    assert_eq!(peers_note(&roster).unwrap(), format!("{PEERS_AFTER_IDLE}:\n{line}\n\n"));
    assert_eq!(peers_note(&Roster { peers: Vec::new(), ..roster.clone() }), None);
    // Another account than the agent's own is named after the model it runs on.
    let other = Peer { account: Some("claude:1".into()), ..roster.peers[0].clone() };
    assert!(other.line().starts_with("- address: pear, role: worker, model: claude/opus/high, account: claude:1, state:"));
}

/// Minutes past which an idle seat reads `idle 60+ min`.
const LONG_IDLE_MIN: u64 = 60;

/// A seat's state as another seat reads it; an idle one with how long it has been idle since its
/// last answer, in whole minutes.
fn state_text(status: &Status) -> String {
    let state = serde_json::to_value(status.state).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default();
    match (status.state, status.metrics.answered_ms) {
        (State::Idle, Some(at)) => idle(now_ms().saturating_sub(at) / 60_000),
        _ => state,
    }
}

fn idle(minutes: u64) -> String {
    if minutes >= LONG_IDLE_MIN { format!("idle {LONG_IDLE_MIN}+ min") } else { format!("idle {minutes} min") }
}

#[test]
fn idle_seats_say_for_how_long_up_to_an_hour() {
    assert_eq!(idle(0), "idle 0 min");
    assert_eq!(idle(6), "idle 6 min");
    assert_eq!(idle(59), "idle 59 min");
    assert_eq!(idle(60), "idle 60+ min");
    assert_eq!(idle(600), "idle 60+ min");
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
