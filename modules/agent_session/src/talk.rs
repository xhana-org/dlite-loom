//! Seats talking to each other (`xhana`): a request or a response is a prompt in the other seat's
//! queue, marked with who sent it. Who may talk to whom is the wiring of the preset's save that passed, within
//! one group; two worker seats get a number of turnarounds until a user writes to the group again. A plugin
//! is written to by its document's path; its script answers, and writes to the session that owns it. Who may
//! write to whom is told once (`line`), whichever two they are; the rest is the same for all. Any sender may wait
//! for its answer, which then comes to it and not as a letter.

use crate::entry::Origin;
use crate::{OptionValue, Problem, Prompt, Seat, Seating, Sessions, State, Status, lock, now_ms};
use loom_contract::{Account, AgentError, GitError};
use loom_contract::{AgentRuntime, ChatCursor, MAX_ROUND_TRIPS, PLUGINS, PluginDesk, PluginLetter, Wiring, head::PEERS_AFTER_IDLE};
use serde::Serialize;
use serde_json::Value;
use loom_contract::{Correspondent, LetterRoute, TurnLimit};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, mpsc};
use std::time::Duration;

type Peers = BTreeMap<String, BTreeMap<String, u8>>;
type Roles = BTreeSet<String>;
pub(crate) type Models = BTreeMap<String, Vec<String>>;
type Seats = Vec<String>;
/// A preset's wiring as `agent_session` reads it.
pub(crate) type Wired = Wiring<Peers, Roles, Models, Seats, PathBuf, BTreeMap<String, loom_contract::ExecutionTarget<String>>>;

/// How seats of the preset of key `preset` are wired, by its save that passed.
pub(crate) fn wiring(groups: &crate::GroupsCell, preset: &str) -> Option<Wired> {
    groups.get()?.wiring(preset)
}

/// The roles a new chat can take a seat as in a preset wired so.
pub fn chat_roles(wiring: Option<Wired>) -> Vec<ChatRole> {
    let Some(mut wiring) = wiring else { return Vec::new() };
    wiring.seats.into_iter().map(|key| ChatRole { models: wiring.models.remove(&key).unwrap_or_default(), key }).collect()
}

/// What a seat reads and the folder its file messages go in, by its preset's save that passed: what
/// its tool calls are matched against. A session keeps it until a new save of its preset is served.
#[derive(Default)]
pub(crate) struct Reads {
    pub(crate) docs: Vec<String>,
    pub(crate) messages: Option<PathBuf>,
}

/// What `seat`, on `tab`, reads; nothing for no seat, or when its preset has no save that passed.
pub(crate) fn reads(groups: &crate::GroupsCell, seat: Option<&Seat>, tab: &str) -> Reads {
    let Some(seat) = seat else { return Reads::default() };
    let docs = groups.get().and_then(|l| l.list(tab).ok()).unwrap_or_default();
    Reads { docs, messages: wiring(groups, &seat.preset).and_then(|w| w.messages) }
}

/// Whether `seat`'s role notifies the user when a turn ends (`notifyDone` in its preset's wiring).
pub(crate) fn notifies(groups: &crate::GroupsCell, seat: &Seat) -> bool {
    wiring(groups, &seat.preset).is_some_and(|w| w.notify.contains(&seat.role))
}

/// A role a new chat can take a seat as: the key the wiring calls it, and the keys of the models it prefers.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct ChatRole {
    pub key: String,
    pub models: Vec<String>,
}


/// Stands before the ticket in what a waited-for answer is sent to.
pub(crate) const TICKET: char = '#';
/// Stands between a seat's address and its tab where a plugin is told whom to answer: an address alone is
/// one of a group's.
const AT: char = '@';

pub(crate) type Desk = Arc<dyn PluginDesk<Text = String, Files = Vec<String>>>;

/// What came of a request: what was said, or why nothing could be.
pub type Said = std::result::Result<String, String>;

/// Who writes, and who is written to.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Party {
    /// The seat on this tab.
    Seat(String),
    /// The plugin by this name, through its script.
    Plugin(String),
}

/// That one may write to another, and how.
type End = Correspondent<String>;
type Route = LetterRoute<String>;
type Turns = TurnLimit<String>;
pub(crate) type Reply = mpsc::SyncSender<Said>;

struct Line {
    route: Route,
    /// Address to print in the prompt.
    from: String,
    turns: Option<Turns>,
}

fn endpoint(tab: &str, seat: &Seat) -> End {
    End::Seat { tab: tab.to_owned(), binding: seat.binding }
}

/// An answer as the one waiting for it reads it.
fn with_files(text: &str, files: &[String]) -> String {
    let files = files.iter().map(|file| format!("File: {file}"));
    std::iter::once(text.to_owned()).filter(|t| !t.is_empty()).chain(files).collect::<Vec<_>>().join("\n")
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


/// A seat another can see: where it is and how it is doing.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Peer {
    pub host: Option<String>,
    pub address: String,
    pub role: String,
    /// The model key it runs on (`agent/model/effort`), as its agent last reported it.
    pub model: Option<String>,
    /// The account its agent signs in with, by key, when it is not the agent's own.
    pub account: Option<String>,
    /// The branch checked out where it works.
    pub branch: Option<String>,
    /// How it is doing; an idle one says for how long (`idle 6 min`, `idle 60+ min`), and whether
    /// its agent's process was let go meanwhile (`dormant (idle 6 min)`), which tells
    /// whether its agent's prompt cache is likely still warm.
    pub state: String,
    pub queued: usize,
    /// How full its context window is: `34%`, and `over 73%` from 70%, where the caller should mind it.
    pub context: Option<String>,
}

/// What `peers` answers: the caller's own seat and the seats it may talk to.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Roster {
    pub host: Option<String>,
    pub address: String,
    pub role: String,
    pub peers: Vec<Peer>,
}

/// A seat found in a group: its tab and seat.
struct Found {
    tab: String,
    seat: Seat,
}


impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// The session whose agent holds `credential`, compared without stopping at the first difference.
    pub fn caller(&self, credential: &str) -> Option<(String, u64)> {
        if credential.is_empty() {
            return None;
        }
        let tabs: Vec<_> = lock(&self.tabs).iter().map(|(tab, shared)| (tab.clone(), shared.clone())).collect();
        tabs.into_iter().find_map(|(tab, shared)| {
            let inner = shared.lock();
            inner.caller.as_deref().is_some_and(|held| same(held, credential)).then_some((tab, inner.meta.binding?))
        })
    }


    fn seat_of(&self, tab: &str) -> Option<Seat> {
        self.groups().ok()?.seat(tab)
    }

    /// Queues `prompt` to a seat found in the caller's group. A session gone between finding it and
    /// queueing to it has ended.
    fn queue_to(&self, tab: &str, prompt: Prompt) -> Result<()> {
        self.enqueue(tab, prompt).map_err(|code| Refusal::from(if code == "NO_SESSION" { "ENDED" } else { code }))
    }

    fn seats(&self, group: &str) -> Vec<Found> {
        let Ok(owner) = self.groups() else { return Vec::new() };
        owner.members(group).into_iter().map(|(tab, seat)| Found { tab, seat }).collect()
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
        let links = self.groups().ok()?.links(&me.preset, &me.role);
        links.get(role).copied()
    }

    /// Whether `from` may write to `to`, and how. A seat is named by its address, a plugin by its document's path;
    /// to a plugin's script, a seat is what it was told to answer, or, when it `asks` and names no one, its owner.
    fn line(&self, from: &Party, to: &str, asks: bool) -> Result<Line> {
        match (from, to.strip_prefix(PLUGINS)) {
            (Party::Seat(tab), Some(plugin)) => {
                let me = self.seat_of(tab).ok_or("NO_SEAT")?;
                // Its document says that it is placed for the seat, and for agents.
                if asks && !self.groups()?.list(tab)?.iter().any(|doc| doc == to) {
                    return Err(Refusal { detail: Some(plugin.to_owned()), ..Refusal::from("NOT_PLACED") });
                }
                let route = Route { from: endpoint(tab, &me), to: End::Plugin(plugin.to_owned()) };
                Ok(Line { route, from: format!("{}{AT}{tab}", me.address), turns: None })
            }
            (Party::Seat(tab), None) => {
                let (me, other, limit) = self.reach(tab, to)?;
                let route = Route { from: endpoint(tab, &me), to: endpoint(&other.tab, &other.seat) };
                let workers = !me.is_root(tab) && !other.seat.is_root(&other.tab);
                let turns = workers.then(|| Turns { group: me.group, pair: [me.address.clone(), other.seat.address], limit, each: false });
                Ok(Line { route, from: me.address, turns })
            }
            (Party::Plugin(plugin), _) => {
                let tab = match to {
                    "" if asks => self.desk()?.owner(plugin).ok_or("NO_OWNER")?,
                    _ if asks => return Err("DENIED".into()),
                    to => to.split_once(AT).ok_or("UNKNOWN_ADDRESS")?.1.to_owned(),
                };
                let from = format!("{PLUGINS}{plugin}");
                // The two could go on waking each other until the user looks.
                let seat = self.seat_of(&tab).ok_or("ENDED")?;
                let route = Route { from: End::Plugin(plugin.clone()), to: endpoint(&tab, &seat) };
                let turns = asks.then(|| Turns { group: seat.group, pair: [from.clone(), seat.address], limit: MAX_ROUND_TRIPS, each: true });
                Ok(Line { route, from, turns })
            }
        }
    }

    /// Asks `to` something. With `wait` (seconds) it answers with what is said back; else with what came of sending
    /// it, and what is said comes later as a response.
    pub fn request(&self, from: &Party, to: &str, text: String, files: Vec<String>, wait: Option<u64>) -> Result<String> {
        if wait.is_some_and(|s| s > loom_contract::XHANA_MAX_WAIT_SECS) { return Err("ARGS".into()); }
        let line = self.line(from, to, true)?;
        let groups = self.groups()?;
        let waiting = wait.map(|seconds| {
            let (reply, receiver) = mpsc::sync_channel(1);
            groups.expect(&line.route, reply).map(|ticket| (ticket, receiver, seconds))
        }).transpose()?;
        let ticket = waiting.as_ref().map(|(ticket, ..)| ticket.clone());
        let origin = Origin::Request { from: line.from.clone(), ticket };
        let sent = self.counted(&line, || self.carry(&line.route.to, Prompt { text, files, origin }));
        let Some((ticket, receiver, seconds)) = waiting else { return sent };
        let answer = sent.and_then(|_| {
            receiver.recv_timeout(Duration::from_secs(seconds)).map_err(|error| match error {
                mpsc::RecvTimeoutError::Disconnected => Refusal::from("WAIT_INTERRUPTED"),
                mpsc::RecvTimeoutError::Timeout => Refusal::from("TIMEOUT"),
            })
        }).or_else(|error| {
            // An answer may have reached the owner before the delivery receipt or cancellation.
            groups.cancel_wait(&ticket);
            receiver.try_recv().map_err(|_| error)
        })?;
        answer.map_err(|why| Refusal { detail: Some(why), ..Refusal::from("SCRIPT") })
    }

    /// Answers what `to` stands for: whoever waits there, or else the seat or plugin itself.
    pub fn respond(&self, from: &Party, to: &str, said: Said, files: Vec<String>) -> Result<String> {
        let (to, ticket) = to.split_once(TICKET).map_or((to, None), |(to, ticket)| (to, Some(ticket)));
        let line = self.line(from, to, false)?;
        self.counted(&line, || {
            if let Some(ticket) = ticket
                && self.groups()?.answer(ticket, &line.route, said.clone().map(|text| with_files(&text, &files))) {
                return Ok("sent".into());
            }
            let text = said.unwrap_or_else(|why| format!("It could not answer. {why}"));
            self.carry(&line.route.to, Prompt { text, files, origin: Origin::Response { from: line.from.clone() } })
        })
    }

    /// Sends by `line` when the two have turns left, and counts it once it went.
    fn counted(&self, line: &Line, send: impl FnOnce() -> Result<String>) -> Result<String> {
        let Some(limit) = &line.turns else { return send() };
        let groups = self.groups()?;
        let reservation = groups.begin_turn(limit).map_err(|code| {
            if !matches!(code, "LIMIT" | "TOO_MANY") { return Refusal::from(code); }
            let root = groups.seat(&limit.group).filter(|s| s.is_root(&limit.group)).map(|s| s.address);
            Refusal { peer: Some(limit.pair[1].clone()), root, ..Refusal::from(code) }
        })?;
        let sent = send();
        // A lost receipt cannot prove the other agent did not get a turn.
        let delivered = sent.is_ok() || matches!(&sent, Err(e) if e.code == "UNCONFIRMED");
        groups.end_turn(limit, reservation, delivered);
        sent
    }

    fn carry(&self, to: &End, letter: Prompt) -> Result<String> {
        match to {
            End::Seat { tab, binding } => {
                self.route_letter(tab, *binding, letter).map(queued).map_err(Refusal::from)
            }
            End::Plugin(plugin) => {
                let reply_to = letter.origin.reply_to();
                self.desk()?.deliver(plugin, PluginLetter { reply_to, text: letter.text, files: letter.files })?;
                Ok("sent".into())
            }
        }
    }

    fn desk(&self) -> Result<Desk> {
        Ok(lock(&self.plugins).clone().ok_or("PLUGIN_OFF")?)
    }

    /// The user wrote to a seat of `group`: every exchange there starts over.
    pub(crate) fn user_wrote(&self, tab: &str) {
        if let Ok(groups) = self.groups() && let Some(seat) = groups.seat(tab) {
            groups.reset_turns(&seat.group);
        } else if let Some(shared) = self.get(tab) && let Some(a) = &shared.lock().assignment {
            a.notify(super::runtime_link::Request::UserWrote);
        }
    }

    /// The caller's seat and every seat of its group it may talk to.
    pub fn peers(&self, from: &str) -> Result<Roster> {
        let me = self.seat_of(from).ok_or("NO_SEAT")?;
        let worktrees = lock(&self.worktrees).clone();
        let links = self.groups()?.links(&me.preset, &me.role);
        let seats = self.seats(&me.group);
        let owner = self.groups()?.identity().id.clone();
        let distributed = seats.iter().any(|s| s.seat.execution.runtime.id != owner);
        let label = |s: &Seat| distributed.then(|| format!("{}@{:.8}", s.execution.runtime.platform, s.execution.runtime.id));
        let peers = seats.into_iter()
            .filter(|f| f.tab != from)
            .filter_map(|f| {
                links.get(&f.seat.role)?;
                let status = self.saved_status(&f.tab);
                let remote = f.seat.execution.runtime.id != owner;
                let worker = super::subscription::worker_status(status.as_deref(), &self.destinations, &f.tab, &f.seat);
                let unheard = match self.runs_here(&f.tab, &f.seat) { Err("NOT_CONNECTED") => "offline", Err("UNSUPPORTED") => "starting", _ => "ended" };
                Some(Peer {
                    host: label(&f.seat),
                    address: f.seat.address,
                    role: f.seat.role,
                    model: status.as_deref().and_then(model_of),
                    account: status.as_deref().filter(|s| s.account > 0).map(|s| Account { agent: &s.agent, n: s.account }.to_string()),
                    branch: status.as_deref().filter(|_| !remote).zip(worktrees.as_ref()).and_then(|(s, trees)| trees.branch_of(&s.directory)),
                    state: worker.as_ref().map(|s| state_label(s.state, s.dormant, s.activity.answered_ms))
                        .unwrap_or_else(|| unheard.into()),
                    queued: worker.as_ref().map_or(0, |s| s.queued),
                    context: worker.as_ref().and_then(|s| s.context).and_then(context_text),
                })
            })
            .collect();
        Ok(Roster { host: label(&me), address: me.address, role: me.role, peers })
    }

    /// A session's status, one the app has not opened since it started read from disk first. Its
    /// agent stays asleep.
    fn saved_status(&self, tab: &str) -> Option<std::sync::Arc<Status>> {
        self.status(tab).or_else(|| self.open_history(tab).then(|| self.status(tab)).flatten())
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
    pub fn read_doc(&self, from: &str, binding: u64, ids: &[String]) -> Result<Value> {
        self.groups()?.read(from, binding, ids).map(Value::String)
            .map_err(|(code, detail)| Refusal { detail, ..Refusal::from(code) })
    }

    /// A passed save invalidates the visible snapshot of each seat on this preset.
    pub fn reread(&self, preset: &str) {
        for (tab, key, _) in self.seated() {
            if key == preset { self.reread_by(&tab); }
        }
        self.release_unused_executors();
    }

    /// Live seats whose documents are owned here, including subscribed executions.
    pub fn seated(&self) -> Vec<(String, String, String)> {
        let mut tabs: Vec<_> = lock(&self.tabs).keys().cloned().collect();
        let remote: Vec<_> = lock(&self.destinations).keys().cloned().collect();
        tabs.extend(remote);
        tabs.into_iter().filter_map(|tab| {
            let seat = self.seat_of(&tab)?;
            Some((tab, seat.preset, seat.role))
        }).collect()
    }

    pub fn reread_by(&self, tab: &str) {
        let Ok(groups) = self.groups() else { return };
        let Some(seat) = groups.seat(tab) else { return };
        if seat.execution.runtime.id != groups.identity().id {
            return self.refresh_assignment(tab, &seat);
        }
        let Some(shared) = self.get(tab) else { return };
        let mut inner = shared.lock();
        if inner.meta.binding != Some(seat.binding) { return; }
        if let Some((_, versions)) = groups.brief(tab, seat.binding) {
            inner.sync_documents(versions);
        }
    }

    /// The seat at `of`: a line on how it is doing, then the last `lines` lines of its conversation.
    pub fn peek(&self, from: &str, of: &str, lines: Option<usize>) -> Result<String> {
        let (_, other, _) = self.reach(from, of)?;
        let lines = lines.unwrap_or(PEEK_LINES).clamp(1, MAX_PEEK_LINES);
        self.peek_seat(&other.tab, &other.seat, lines)
    }

    pub(super) fn preview(&self, tab: &str, address: &str, role: &str, lines: usize) -> String {
        let Some((status, shared)) = self.saved_status(tab).zip(self.get(tab)) else {
            return format!("{address} ({role}) · ended");
        };
        let reading = shared.store.read(ChatCursor::default());
        let mut text: Vec<String> = Vec::new();
        for turn in reading.chat.history.turns.iter().map(|t| &**t).chain(reading.chat.tail.as_deref()) {
            crate::entry::transcript(turn, crate::entry::PEEK, &mut text);
        }
        let skip = text.len().saturating_sub(lines.min(MAX_PEEK_LINES));
        let state = state_text(&status);
        let mut head = format!("{address} ({role}) · {state} · {} queued", status.queued.len());
        if let Some(context) = status.metrics.context.and_then(context_text) {
            head.push_str(&format!(" · context {context}"));
        }
        std::iter::once(head).chain(text.into_iter().skip(skip)).collect::<Vec<_>>().join("\n")
    }

    /// Has the seat at `address` compact its context: its agent's own `/compact` command, queued
    /// after what it is doing; a sleeping agent wakes for it. Only the group's root may, and only
    /// where the agent offers it.
    pub fn compact(&self, from: &str, address: &str) -> Result<String> {
        let (me, other, _) = self.reach(from, address)?;
        if !me.is_root(from) {
            return Err("ROOT_ONLY".into());
        }
        self.runs_here(&other.tab, &other.seat)?;
        if !self.awake(&other.tab) {
            return Err("ENDED".into());
        }
        if !self.get(&other.tab).is_some_and(|s| s.lock().meta.compacts) {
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
        self.runs_here(&other.tab, &other.seat)?;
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

    /// `xhana relay`: has the seat at `address` go on where `target` says (`crate::relay::read_target`: an
    /// account key of any agent, `claude:1`, the model to run on there after it, `codex:1/gpt-5/high`)
    /// when its own account stops at its usage limit, a new agent session there that gets its last
    /// `turns` turns (the settings' `agents.handoffTurns` when not given), the seat's address, role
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
        self.runs_here(&other.tab, &other.seat)?;
        // Any number: what fits in `crate::handoff::HANDOFF_LINES` is handed over.
        let turns = match turns {
            Some(0) => return Err("ARGS".into()),
            turns => turns.map(|n| n.min(u32::MAX as u64) as u32),
        };
        let target = target.trim();
        let relay = if target == OFF {
            None
        } else {
            let (account, _) = crate::relay::read_target(target, &BTreeMap::new()).filter(|(a, _)| self.runtime.knows(a.agent)).ok_or("NO_ACCOUNT")?;
            crate::accounts::account_home(&self.root, account.agent, account.n).map_err(|_| "NO_ACCOUNT")?;
            Some(target.to_owned())
        };
        let set = crate::relay::Relay { target: relay.clone(), turns };
        let now = self.set_relay(&other.tab, set).map_err(|code| match code {
            "NO_SESSION" => Refusal::from("ENDED"),
            code => Refusal { detail: crate::handoff::refusal_detail(code), ..Refusal::from(code) },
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
        if let Some(target) = self.groups()?.wiring(&preset).and_then(|mut w| w.executions.remove(&a.role)) {
            return self.open_worker_on(preset, group, a, target);
        }
        let (agent, model, effort) = self.split_model_key(a.model.trim()).ok_or("ARGS")?;
        let places = lock(&self.places).clone().ok_or("FULL")?;
        let place = places.place(&group)?;
        let settings = crate::model_settings(model, effort);
        let seating = Seating { preset, role: a.role, group };
        let branch = a.branch.as_deref().map(str::trim).filter(|b| !b.is_empty());
        let opened = self.seat_folder(place.folder, branch)
            .and_then(|folder| Ok(self.open(&place.tab, &agent, folder.as_deref(), settings, Some(seating))?))
            .and_then(|()| self.seat_of(&place.tab).map(|seat| seat.address).ok_or_else(|| "NO_SEAT".into()));
        if opened.is_err() {
            places.remove(&place.tab);
        }
        opened
    }

    /// Where a seat placed in `folder` works: there, or with `branch` that branch's worktree.
    pub(super) fn seat_folder(&self, folder: Option<PathBuf>, branch: Option<&str>) -> Result<Option<PathBuf>> {
        let Some(branch) = branch else { return Ok(folder) };
        let folder = folder.ok_or("NO_REPO")?;
        let worktrees = lock(&self.worktrees).clone().ok_or("NO_GIT")?;
        match worktrees.worktree_for(&folder, branch) {
            Ok(worktree) => Ok(Some(worktree)),
            Err(GitError::Refused(text)) => Err(Refusal { detail: Some(text), ..Refusal::from("GIT") }),
            Err(GitError::Missing | GitError::Failed | GitError::TimedOut) => Err("NO_GIT".into()),
        }
    }

    /// Ends the seat at `address` in the caller's group and takes its tab away. Never the group's
    /// root or the caller itself.
    pub fn close_seat(&self, from: &str, address: &str) -> Result<String> {
        let tab = self.may_close(from, address)?;
        self.end_seat(&tab)?;
        Ok("closed".into())
    }

    pub async fn delete_seat(&self, from: &str, address: &str) -> Result<String> {
        let tab = self.may_close(from, address)?;
        self.delete_remote(&[&tab]).await.map_err(|_| "UNAVAILABLE")?;
        self.end_seat(&tab)?;
        Ok("deleted".into())
    }

    fn end_seat(&self, tab: &str) -> Result<()> {
        self.close(tab).map_err(|_| "UNAVAILABLE")?;
        if let Some(places) = lock(&self.places).clone() {
            places.remove(tab);
        }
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
pub(crate) const COMPACT: &str = "compact";

/// A context window's fill as a peer reads it: its share, marked `over` from 70%, where the
/// caller should mind it.
fn context_text((used, size): (u64, u64)) -> Option<String> {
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
    assert_eq!(context_text((49, 100)), Some("49%".into()));
    assert_eq!(context_text((100_000, 200_000)), Some("50%".into()));
    assert_eq!(context_text((139_000, 200_000)), Some("69%".into()));
    assert_eq!(context_text((140_000, 200_000)), Some("over 70%".into()));
    assert_eq!(context_text((1, 0)), None);
}

/// What a letter's sender reads: how many wait in the seat's queue now, its own included.
fn queued(count: usize) -> String {
    format!("queued: {count}")
}

impl Roster {
    /// What `xhana peers` prints: the caller's own seat, then its peers a line each.
    pub fn text(&self) -> String {
        let host = self.host.as_ref().map(|h| format!("\nhost: {h}")).unwrap_or_default();
        format!("address: {}\nrole: {}{host}\npeers:\n{}", self.address, self.role, self.peer_lines())
    }

    fn peer_lines(&self) -> String {
        self.peers.iter().map(Peer::line).collect::<Vec<_>>().join("\n")
    }
}

impl Peer {
    /// One line, each field named, the ones it has not said left out.
    fn line(&self) -> String {
        let given = |key: &str, value: &Option<String>| value.as_ref().map(|v| format!(", {key}: {v}")).unwrap_or_default();
        format!("- address: {}, role: {}{}{}{}{}, state: {}, queued: {}{}", self.address, self.role, given("host", &self.host), given("model", &self.model),
            given("account", &self.account), given("branch", &self.branch), self.state, self.queued, given("context", &self.context))
    }
}

/// The roster's peers as `xhana peers` lists them, under its head; none with no peers.
fn peers_note(roster: &Roster) -> Option<String> {
    (!roster.peers.is_empty()).then(|| format!("{PEERS_AFTER_IDLE}:\n{}\n\n", roster.peer_lines()))
}

#[test]
fn peers_and_the_idle_note_list_each_peer_the_same_way() {
    let peer = Peer { host: None, address: "pear".into(), role: "worker".into(), model: Some("claude/opus/high".into()), account: None, branch: None, state: "idle 3 min".into(), queued: 0, context: Some("40%".into()) };
    let roster = Roster { host: None, address: "apple".into(), role: "orchestrator".into(), peers: vec![peer] };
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
/// last answer, in whole minutes, and `dormant` once its agent's process was let go.
fn state_text(status: &Status) -> String {
    state_label(status.state, status.dormant, status.metrics.answered_ms)
}

fn state_label(state: State, dormant: bool, answered_ms: Option<u64>) -> String {
    let label = match (state, answered_ms) {
        (State::Idle, Some(at)) => idle(now_ms().saturating_sub(at) / 60_000),
        _ => serde_json::to_value(state).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default(),
    };
    if dormant { format!("dormant ({label})") } else { label }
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
