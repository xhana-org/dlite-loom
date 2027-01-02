//! Agent sessions, one per sidebar tab. A tab's session runs one agent (reached through the
//! `AgentRuntime` contract) and owns everything about it: the conversation it published, the
//! prompts waiting their turn, permission requests, what the agent reported of its use, and its
//! files on disk, so it comes back after the app restarts (and resumes the agent's own session
//! where the agent can load it).
//!
//! Each session has one worker task. It connects on demand, sends prompts one at a time and
//! releases the idle adapter. Updates from the agent and calls from the host change the session under its
//! lock; readers get snapshots published at most every 33 ms, each followed by a wake.
//! What happened, as against what changed, goes out once as a [`SessionFact`] to `hear`: a usage
//! limit, a turn that ended as meant, and the start of a wait on the user.
//!
//! Prompts combine the group’s seat brief with the session’s delivery state: the first
//! entry line ([`Inner::brief`]) and each letter's head ([`Inner::frame`], by [`Origin`]).

mod ask;
mod assignment;
mod runtime_link;
mod entry;
mod recent;
mod saved;
mod store;
mod subscription;
mod talk;
mod target;
#[cfg(test)]
mod tests;

pub use ask::{AskModel, AskQuestion, AskStep, Questionnaire, Step};
use assignment::Assignment;
pub use assignment::GroupCommand;
pub use entry::{AgentEntry, Origin, Source, Turn};
pub use talk::{chat_roles, ChatRole, OpenSeat, Party, Peer, Refusal, Roster, Said};
pub use store::{
    Activity, ChatReaders, ChatView, ChoiceInfo, Reading, CommandInfo, Metrics, OptionInfo, OptionValue, PermissionAsk, PermissionChoiceInfo, SeatAsks,
    State, Status, Unsent, Waiting,
};

use entry::History;
use recent::Recent;
use loom_contract::{
    Account, AgentCapabilities, AgentError, AgentHandle, AgentRuntime, AgentSink, AgentUpdate, ChatCursor, ConfigOption, ConfigValue,
    BranchWorktrees, PromptBlock, GroupSeats, TabPlaces, SessionFact, StopReason, TurnEnd,
    PermissionKind, PluginDesk, XHANA_ERRORS, head::{HANDOFF, LETTER, UPDATED},
};
use loom_storage_io::{AppData, Record};
use saved::{Meta, Relay, Saved, valid_external_id};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::time::{Duration, Instant};
use store::{ChatStore, Published};
use tokio::runtime::Handle;
use tokio::sync::Notify;
use tokio::task::JoinHandle;

type Problem = AgentError<String>;

/// What a stopped session is woken with: its conversation already holds the prompt it stopped on,
/// so sending that again would repeat it.
pub const WAKE: &str = "Continue where you left off.";

/// Prompts a session holds while one runs.
pub const MAX_QUEUE: usize = 64;
/// The most lines a handed-over conversation runs to: the newest turns that fit, whole.
pub const HANDOFF_LINES: usize = 8000;
/// Readers hear of changes at most this often.
const FLUSH: Duration = Duration::from_millis(33);
/// The settings a seat's model and effort go in, matched as any setting is: by an option's id or its category.
const MODEL: &str = "model";
const EFFORT: &str = "thought_level";

fn is_option(option: &OptionInfo, name: &str) -> bool {
    option.id == name || option.category.as_deref() == Some(name)
}

/// A model key as a seat would open on it: the agent, model and effort (none of them when the agent
/// is not one the app runs or the model is empty), and whether the agent lists that model and effort
/// as it last reported them. An agent that has reported no list offers whatever is asked of it.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct ModelKey {
    pub key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    pub offered: bool,
}

/// What the user last used, for the screens a session is started from.
#[derive(Clone, PartialEq, Eq, Debug, Serialize)]
pub struct LastUsed {
    /// The last used first.
    pub models: Vec<ModelKey>,
    /// The role last started with (`standalone` with no seat); none before the first start.
    pub role: Option<String>,
}

/// How long an agent has to say whether it takes a typed-in model: it may ask its service first.
const TRY_WITHIN: Duration = Duration::from_secs(40);
/// How long a probed agent has to connect: one started through `npx` or `uvx` downloads itself the first time.
const CONNECT_WITHIN: Duration = Duration::from_secs(90);
/// How long a connected agent may take to open a session, or say what one offers.
const SESSION_WITHIN: Duration = Duration::from_secs(20);
/// The option category of an agent's permission mode (ACP session config `mode`).
const MODE: &str = "mode";
/// The mode a seat of the app's own role opens in, whatever the user set for the agent: the first of
/// these the agent has. In each it asks before it acts, and [`only_reads`] decides.
const ASKING_MODES: [&str; 3] = ["read-only", "default", "plan"];

/// Whether a tool call, by its ACP kind, only reads files. One that names no kind does not count.
fn only_reads(call: Option<&serde_json::Value>) -> bool {
    matches!(call.and_then(|c| c["kind"].as_str()), Some("read" | "search" | "think"))
}
/// How often the turn in progress is saved while it grows.
const PENDING_EVERY: Duration = Duration::from_secs(1);

/// What the user sends: text, and files the agent reads by path.
#[derive(Clone, PartialEq, Eq, Debug, Deserialize)]
pub struct Prompt {
    pub text: String,
    #[serde(default)]
    pub files: Vec<String>,
    /// Set by the host, never by the caller: a prompt the user sends is the user's.
    #[serde(skip)]
    pub origin: Origin,
}

pub type Seat = loom_contract::Seat<String>;
pub type Seating = loom_contract::Seating<String>;

enum Placement {
    Owned(Option<Seating>),
    Assigned(Assignment),
}

/// Standalone sessions also have a provider, but no group address.
#[derive(Serialize)]
pub struct SessionIdentity {
    pub agent: Option<String>,
    pub title: Option<String>,
    pub seat: Option<Seat>,
    pub execution: loom_contract::SessionRef<String>,
    pub membership: Option<loom_contract::Membership<String>>,
}

/// A setting to apply when a new session opens, before its first prompt. `option` is an option's
/// id or its category (`model`, `thought_level`, …): by category it applies to whichever option
/// the new session reports for it, so a setting can be picked before the agent ever ran.
#[derive(Clone, PartialEq, Eq, Debug, Serialize, Deserialize)]
pub struct Setting {
    pub option: String,
    pub value: OptionValue,
}

/// The folder account `n` of `agent` signs in from: None for the agent's own; `NO_ACCOUNT` when
/// this computer has no such account.
fn account_home(root: &Path, agent: &str, n: u8) -> Result<Option<PathBuf>, &'static str> {
    let home = AppData(root.to_path_buf()).account_home(Account { agent, n });
    if home.as_ref().is_none_or(|home| home.is_dir()) { Ok(home) } else { Err("NO_ACCOUNT") }
}

/// Whether account `n` of `agent` is at its usage limit now, as its usage reads (it may read it
/// afresh, so never under a session's lock). False when nothing says so.
fn at_limit(reset_of: &ResetCell, agent: &str, n: u8) -> bool {
    let lookup = lock(reset_of).clone();
    lookup.is_some_and(|reset_of| reset_of(&Account { agent, n }.to_string()).is_some())
}

/// What fills a refusal's `{detail}` that this module gives: the handoff's line limit.
pub(crate) fn refusal_detail(code: &str) -> Option<String> {
    (code == "TOO_LONG").then(|| HANDOFF_LINES.to_string())
}

/// The rest of a model key after its agent read as the model and the effort: the last part is the
/// effort when what is before it is a model `agent` lists or it is an effort of any of the agent's
/// models, or when the agent has reported none yet; otherwise it belongs to the model, whose own
/// name may hold a `/`.
fn split_rest(agent: &str, rest: &str, options: &BTreeMap<String, Vec<OptionInfo>>) -> Option<(String, Option<String>)> {
    if rest.trim().is_empty() {
        return None;
    }
    let Some((model, effort)) = rest.rsplit_once('/') else { return Some((rest.into(), None)) };
    let models = options.get(agent).and_then(|o| o.iter().find(|o| is_option(o, MODEL))).map_or(&[][..], |o| &o.choices);
    let listed = |id: &str| models.iter().any(|m| m.value == id);
    let mut known = models.iter().filter_map(|m| m.efforts.as_deref()).flatten().peekable();
    let is_effort = !listed(rest) && (listed(model) || known.peek().is_none() || known.any(|e| e.value == effort));
    Some(if is_effort && !model.is_empty() && !effort.is_empty() { (model.into(), Some(effort.into())) } else { (rest.into(), None) })
}

/// The model key `settings` open a session of `agent` on; none when they name no model.
fn settings_key(agent: &str, settings: &[Setting]) -> Option<String> {
    let word = |name: &str| settings.iter().find(|s| s.option == name).and_then(|s| match &s.value {
        OptionValue::Choice(value) => Some(value.as_str()),
        OptionValue::Flag(_) => None,
    });
    let model = word(MODEL)?;
    Some([agent, model].into_iter().chain(word(EFFORT)).collect::<Vec<_>>().join("/"))
}

/// The settings a session opens on to run `model`, at `effort` or the agent's own.
pub(crate) fn model_settings(model: String, effort: Option<String>) -> Vec<Setting> {
    let choice = |value: String| OptionValue::Choice(value);
    let mut settings = vec![Setting { option: MODEL.into(), value: choice(model) }];
    settings.extend(effort.map(|e| Setting { option: EFFORT.into(), value: choice(e) }));
    settings
}

/// A relay target as written (`agents.relayTarget`, `xhana relay`): an account key, then the model
/// and effort picked to run on there as the rest of a model key of that account's agent
/// (`codex:1/gpt-5/high`). The account and the picked model's settings; None when the first part
/// is no account key.
pub(crate) fn read_target<'a>(word: &'a str, options: &BTreeMap<String, Vec<OptionInfo>>) -> Option<(Account<&'a str>, Option<Vec<Setting>>)> {
    let (account, rest) = word.trim().split_once('/').map_or((word.trim(), None), |(a, r)| (a, Some(r)));
    let account = Account::from_key(account)?;
    let picked = rest.and_then(|rest| split_rest(account.agent, rest, options)).map(|(m, e)| model_settings(m, e));
    Some((account, picked))
}

/// Where a relay goes on: an account of any agent, and the settings it opens on there; None keeps
/// the session's own, as on the same agent with nothing picked.
#[derive(Clone, PartialEq, Debug)]
struct Hop {
    agent: String,
    n: u8,
    settings: Option<Vec<Setting>>,
}

impl Hop {
    /// The settings the session opens on after the hop: its own with nothing picked; on the same
    /// agent its own with the picked model and effort in place of its own; on another agent the
    /// picked ones alone, its own being that agent's.
    fn settings_from(&self, meta: &Meta, options: &[OptionInfo]) -> Vec<Setting> {
        let Some(picked) = &self.settings else { return meta.settings.clone() };
        if self.agent != meta.agent {
            return picked.clone();
        }
        let is_model = |id: &str| [MODEL, EFFORT].iter().any(|name| id == *name || options.iter().any(|o| o.id == id && is_option(o, name)));
        meta.settings.iter().filter(|s| !is_model(&s.option)).cloned().chain(picked.iter().cloned()).collect()
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

impl OptionValue {
    fn view(&self) -> ConfigValue<'_> {
        match self {
            OptionValue::Choice(choice) => ConfigValue::Choice(choice),
            OptionValue::Flag(flag) => ConfigValue::Flag(*flag),
        }
    }
}

impl From<&ConfigOption<'_>> for OptionInfo {
    fn from(o: &ConfigOption<'_>) -> Self {
        OptionInfo {
            id: o.id.into(),
            name: o.name.into(),
            description: o.description.map(Into::into),
            category: o.category.map(Into::into),
            excluded: Vec::new(),
            current: match o.current {
                ConfigValue::Choice(choice) => OptionValue::Choice(choice.into()),
                ConfigValue::Flag(flag) => OptionValue::Flag(flag),
            },
            choices: o.choices.iter().map(|c| ChoiceInfo {
                value: c.value.into(),
                name: c.name.into(),
                description: c.description.map(Into::into),
                custom: false,
                efforts: None,
            }).collect(),
        }
    }
}

/// What is kept about each agent's settings, by agent key: what its last session reported, the
/// efforts of each model it was on when it did (an agent tells them for that model alone), and the
/// values the user typed in that the agent took though it does not list them (by option id),
/// what it can do, as its last connection said, and when the app last installed or updated it.
#[derive(Default, Serialize, Deserialize)]
struct Remembered {
    #[serde(default)]
    options: BTreeMap<String, Vec<OptionInfo>>,
    #[serde(default)]
    efforts: BTreeMap<String, BTreeMap<String, Vec<ChoiceInfo>>>,
    #[serde(default)]
    custom: BTreeMap<String, BTreeMap<String, Vec<String>>>,
    #[serde(default)]
    capabilities: BTreeMap<String, AgentCapabilities>,
    /// Unix milliseconds.
    #[serde(default)]
    updated: BTreeMap<String, i64>,
}

/// Each agent's settings, for picking before a session opens and for keeping typed-in values.
struct Cache {
    path: PathBuf,
    saved: Mutex<Remembered>,
    /// The agents that did not open a session when last asked.
    troubles: Mutex<BTreeMap<String, Trouble>>,
}

/// Why an installed agent cannot be used as it is.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trouble {
    /// The user has to sign in first.
    SignedOut,
    /// It did not connect, or opened no session.
    Failed,
}

impl Cache {
    fn write(&self, saved: &Remembered) {
        if let Ok(bytes) = serde_json::to_vec_pretty(saved) {
            let _ = loom_storage_io::replace(&self.path, &bytes);
        }
    }

    /// Keeps how `agent` fared (None: it opened a session). False when that is no news.
    fn fared(&self, agent: &str, trouble: Option<Trouble>) -> bool {
        let mut troubles = lock(&self.troubles);
        let before = match trouble {
            Some(trouble) => troubles.insert(agent.to_owned(), trouble),
            None => troubles.remove(agent),
        };
        before != trouble
    }

    /// Keeps what `agent` lists in a session of its own: nothing the user set is in it.
    fn list(&self, agent: &str, options: Vec<OptionInfo>) {
        self.fared(agent, None);
        let option = |name: &str| options.iter().find(|o| is_option(o, name));
        let on = option(MODEL).and_then(|o| if let OptionValue::Choice(on) = &o.current { Some(on.clone()) } else { None });
        let efforts = option(EFFORT).map(|o| o.choices.clone()).unwrap_or_default();
        let mut saved = lock(&self.saved);
        let told = on.is_none_or(|on| saved.efforts.entry(agent.into()).or_default().insert(on, efforts.clone()).is_some_and(|known| known == efforts));
        if told && saved.options.get(agent).is_some_and(|known| *known == options) {
            return;
        }
        saved.options.insert(agent.to_owned(), options);
        self.write(&saved);
    }

    /// Keeps what a session of `agent` reports. An agent may list the model it runs for as long as it
    /// runs it: a value it is on that its own list does not have stays out of the list.
    fn note(&self, agent: &str, options: &[OptionInfo]) {
        let known = self.of(agent);
        self.list(agent, options.iter().map(|option| {
            let mut option = option.clone();
            if let (OptionValue::Choice(on), Some(own)) = (&option.current, known.iter().find(|o| o.id == option.id))
                && !own.choices.is_empty() && !own.choices.iter().any(|c| c.value == *on)
            {
                option.choices.retain(|c| c.value != *on);
            }
            option
        }).collect());
    }

    /// Whether `agent` lists `value` for option `id`, as last reported.
    fn lists(&self, agent: &str, id: &str, value: &str) -> bool {
        lock(&self.saved).options.get(agent).and_then(|o| o.iter().find(|o| o.id == id))
            .is_some_and(|o| o.choices.iter().any(|c| c.value == value))
    }

    /// Keeps a typed-in value the agent took for option `id`.
    fn remember(&self, agent: &str, id: &str, value: &str) {
        let mut saved = lock(&self.saved);
        let values = saved.custom.entry(agent.into()).or_default().entry(id.into()).or_default();
        if values.iter().any(|v| v == value) {
            return;
        }
        values.push(value.into());
        self.write(&saved);
    }

    fn forget(&self, agent: &str, id: &str, value: &str) {
        let mut saved = lock(&self.saved);
        if let Some(values) = saved.custom.get_mut(agent).and_then(|c| c.get_mut(id)) {
            values.retain(|v| v != value);
            self.write(&saved);
        }
    }

    /// Every agent's settings as last reported, with the values the user typed in. Efforts are each
    /// model's own: the agent's option for them is only of the model it was on.
    fn all(&self) -> BTreeMap<String, Vec<OptionInfo>> {
        let options = lock(&self.saved).options.clone();
        options.into_iter().map(|(agent, options)| {
            let mut options = self.known(&agent, &options);
            options.retain(|o| !is_option(o, EFFORT));
            (agent, options)
        }).collect()
    }

    /// Keeps what a connection said `agent` can do: true when that is news.
    fn connected(&self, agent: &str, caps: &AgentCapabilities) -> bool {
        let mut saved = lock(&self.saved);
        if saved.capabilities.insert(agent.to_owned(), *caps) == Some(*caps) {
            return false;
        }
        self.write(&saved);
        true
    }

    fn updated(&self, agent: &str) {
        let mut saved = lock(&self.saved);
        saved.updated.insert(agent.to_owned(), now_ms() as i64);
        self.write(&saved);
    }

    /// What `agent` can do; None before the app has connected to it.
    fn can(&self, agent: &str) -> Option<AgentCapabilities> {
        lock(&self.saved).capabilities.get(agent).copied()
    }

    /// `agent`'s settings as last reported.
    fn of(&self, agent: &str) -> Vec<OptionInfo> {
        lock(&self.saved).options.get(agent).cloned().unwrap_or_default()
    }

    /// `options` with the agent's typed-in values among their option's choices, marked as typed in
    /// also where the agent lists one itself while it runs it, and with each model's efforts.
    fn known(&self, agent: &str, options: &[OptionInfo]) -> Vec<OptionInfo> {
        let saved = lock(&self.saved);
        let (custom, efforts) = (saved.custom.get(agent), saved.efforts.get(agent));
        options.iter().map(|option| {
            let mut option = option.clone();
            for value in custom.and_then(|c| c.get(&option.id)).into_iter().flatten() {
                match option.choices.iter_mut().find(|c| &c.value == value) {
                    Some(listed) => listed.custom = true,
                    None => option.choices.push(ChoiceInfo { value: value.clone(), name: value.clone(), description: None, custom: true, efforts: None }),
                }
            }
            if is_option(&option, MODEL) {
                option.excluded = loom_policy::excluded_models(agent).to_vec();
                option.choices.retain(|m| !option.excluded.contains(&m.value));
                for model in &mut option.choices {
                    model.efforts = efforts.and_then(|e| e.get(&model.value)).cloned();
                }
            }
            option
        }).collect()
    }
}

/// What one publish of a tab's session changed, for its readers.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Serialize, Deserialize)]
pub struct Change {
    /// Its agent, title or seat changed.
    pub identity: bool,
    /// Present on first publication and on transitions only.
    pub activity: Option<Activity>,
}

type Wake = Arc<dyn Fn(&str, Change) + Send + Sync>;
type Hear = Arc<dyn Fn(&str, SessionFact) + Send + Sync>;
type Places = Arc<dyn TabPlaces<Text = String, Folder = PathBuf>>;
type PlacesCell = Arc<Mutex<Option<Places>>>;
type Worktrees = Arc<dyn BranchWorktrees<Text = String, Folder = PathBuf>>;
type DocumentVersions = BTreeMap<String, u64>;
type Groups = Arc<dyn GroupSeats<Text = String, Reply = talk::Reply, Members = Vec<(String, Seat)>, Links = BTreeMap<String, u8>, Docs = Vec<String>, Versions = DocumentVersions, Wiring = talk::Wired>>;
type GroupsCell = Arc<std::sync::OnceLock<Groups>>;

/// Every tab's agent session.
pub struct Sessions<R: AgentRuntime> {
    runtime: Arc<R>,
    root: PathBuf,
    tabs: Arc<Mutex<HashMap<String, Arc<Shared<R::Handle>>>>>,
    cache: Arc<Cache>,
    recent: Recent,
    /// Hears that the agents, or what the user last used of them, changed ([`Sessions::watch_agents`]).
    agents_changed: Arc<Mutex<Option<AgentsChanged>>>,
    wake: Wake,
    hear: Hear,
    rt: Handle,
    /// Grants the moments sessions wait for (a retry after a usage limit).
    scheduler: loom_scheduler::Scheduler,
    /// Where the tabs sessions open go in the sidebar ([`Sessions::set_places`]).
    places: PlacesCell,
    /// Where a seat opened on a branch works ([`Sessions::set_worktrees`]).
    worktrees: Mutex<Option<Worktrees>>,
    /// What seats read and how they are wired ([`Sessions::set_groups`]).
    groups: GroupsCell,
    destinations: Arc<Mutex<HashMap<String, runtime_link::Destination>>>,
    executors: Mutex<HashMap<String, Arc<runtime_link::Peer>>>,
    readers: Mutex<HashMap<String, usize>>,
    /// Takes seats' letters to plugins ([`Sessions::set_plugins`]).
    plugins: Mutex<Option<talk::Desk>>,
    /// When an account (by key) can work again after a usage limit: read from its usage windows.
    reset_of: ResetCell,
}

/// An agent the app can start ([`Sessions::providers`]).
pub type Provider = loom_contract::Provider<String, Vec<u8>>;

type AgentsChanged = Arc<dyn Fn() + Send + Sync>;
type ResetOf = Arc<dyn Fn(&str) -> Option<i64> + Send + Sync>;
type ResetCell = Arc<Mutex<Option<ResetOf>>>;

/// How a worker opens its session.
enum Opening {
    /// Only the conversation is resident until a prompt or draft arrives.
    Deferred,
    /// A new session, these settings applied first.
    New(Vec<Setting>),
    /// The agent's session with this id where the agent can load it, else a new one,
    /// re-applying saved settings if the resumed/new session does not already hold them.
    Resume(Option<String>, Vec<Setting>),
}

impl<R> Sessions<R>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    /// `wake(tab, change)` runs after each publish, `hear(tab, fact)` once per [`SessionFact`].
    /// Call inside a Tokio runtime: workers run on it.
    pub fn new(
        runtime: R,
        data: AppData,
        scheduler: loom_scheduler::Scheduler,
        wake: impl Fn(&str, Change) + Send + Sync + 'static,
        hear: impl Fn(&str, SessionFact) + Send + Sync + 'static,
    ) -> Self {
        let path = data.access(Record::AgentOptions, Path::to_path_buf);
        let recent = Recent::open(data.access(Record::AgentRecent, Path::to_path_buf));
        let saved = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        Self {
            runtime: Arc::new(runtime),
            root: data.0,
            tabs: Arc::default(),
            cache: Arc::new(Cache { path, saved: Mutex::new(saved), troubles: Mutex::default() }),
            recent,
            agents_changed: Arc::default(),
            wake: Arc::new(wake),
            hear: Arc::new(hear),
            rt: Handle::current(),
            scheduler,
            places: PlacesCell::default(),
            worktrees: Mutex::default(),
            groups: GroupsCell::default(),
            destinations: Arc::default(),
            executors: Mutex::default(),
            readers: Mutex::default(),
            plugins: Mutex::default(),
            reset_of: ResetCell::default(),
        }
    }

    fn dir(&self, tab: &str) -> PathBuf {
        AppData(self.root.clone()).session_dir(tab)
    }

    fn get(&self, tab: &str) -> Option<Arc<Shared<R::Handle>>> {
        lock(&self.tabs).get(tab).cloned()
    }

    /// How to learn when an agent (by key) can work again after a usage limit: the latest reset of
    /// its used-up usage windows, read afresh elsewhere (`xhana resume`).
    pub fn set_reset_lookup(&self, reset_of: impl Fn(&str) -> Option<i64> + Send + Sync + 'static) {
        *lock(&self.reset_of) = Some(Arc::new(reset_of));
    }

    /// Where seats opened with `xhana create` go: their worker tab and folder.
    pub fn set_places(&self, places: impl TabPlaces<Text = String, Folder = PathBuf> + 'static) {
        *lock(&self.places) = Some(Arc::new(places));
    }

    /// Where a seat opened with `xhana create --branch` works: its branch's worktree.
    pub fn set_worktrees(&self, worktrees: impl BranchWorktrees<Text = String, Folder = PathBuf> + 'static) {
        *lock(&self.worktrees) = Some(Arc::new(worktrees));
    }

    /// The preset seats read (`xhana read`) and are wired by, and whether a seat may open.
    pub fn set_groups(&self, groups: impl GroupSeats<Text = String, Reply = talk::Reply, Members = Vec<(String, Seat)>, Links = BTreeMap<String, u8>, Docs = Vec<String>, Versions = DocumentVersions, Wiring = talk::Wired> + 'static) {
        assert!(self.groups.set(Arc::new(groups)).is_ok());
    }

    /// Where letters to plugins go.
    pub fn set_plugins(&self, desk: impl PluginDesk<Text = String, Files = Vec<String>> + 'static) {
        *lock(&self.plugins) = Some(Arc::new(desk));
    }

    fn groups(&self) -> Result<Groups, &'static str> {
        self.groups.get().cloned().ok_or("UNAVAILABLE")
    }

    /// The runtime that starts the agents.
    pub fn runtime(&self) -> &R {
        &self.runtime
    }

    /// Every agent the app can start, as this computer has it now, the runtime's first ones first:
    /// the one list of agents and their accounts, which every reader takes from. Made at each read of
    /// what the user set (the runtime is set up from it), the accounts' folders and what was kept here.
    pub fn providers(&self) -> Vec<Provider> {
        let kept = AppData(self.root.clone()).accounts();
        let updated = lock(&self.cache.saved).updated.clone();
        self.runtime.providers().map(|p: Provider| Provider {
            updated: updated.get(&p.key).copied(),
            accounts: std::iter::once(0).chain(kept.iter().filter(|a| p.login.is_some() && a.agent == p.key).map(|a| a.n)).collect(),
            ..p
        }).collect()
    }

    /// The accounts whose usage the user follows (the status bar, `xhana quota`): every one of each
    /// installed agent that is on, or off with a session still open on it, where the agent said it
    /// tells its usage or `read_here` says it is read without that.
    pub fn metered(&self, read_here: impl Fn(&str) -> bool) -> Vec<Account<String>> {
        let open: Vec<_> = lock(&self.tabs).values().cloned().collect();
        let open: Vec<String> = open.iter().map(|shared| shared.lock().meta.agent.clone()).collect();
        let told = |agent: &str| read_here(agent) || self.cache.can(agent).is_some_and(|can| can.quota);
        self.providers().into_iter().filter(|p| p.installed && (p.on || open.contains(&p.key)) && told(&p.key))
            .flat_map(|p| p.accounts.into_iter().map(move |n| Account { agent: p.key.clone(), n })).collect()
    }

    /// The app ran `agent`'s install line to its end.
    pub fn installed(&self, agent: &str) {
        self.cache.updated(agent);
        self.used(true);
    }

    /// Runs `changed` when what the user set of the agents changes, and when what is kept here of them does.
    pub fn watch_agents(&self, changed: impl Fn() + Send + Sync + 'static) {
        let changed: AgentsChanged = Arc::new(changed);
        *lock(&self.agents_changed) = Some(changed.clone());
        let seen = Mutex::new(None);
        loom_policy::store().subscribe(move |_| {
            let now = loom_policy::store().with_acp(Clone::clone);
            let before = lock(&seen).replace(now.clone());
            if before.is_some_and(|before| before != now) {
                changed();
            }
        });
    }

    /// Each agent's settings as last reported, with the values the user typed in, by agent key.
    pub fn cached_options(&self) -> BTreeMap<String, Vec<OptionInfo>> {
        self.cache.all()
    }

    /// Whether each agent deletes its own sessions, by agent key, as its last connection said.
    pub fn cached_deletes(&self) -> BTreeMap<String, bool> {
        lock(&self.cache.saved).capabilities.iter().map(|(agent, can)| (agent.clone(), can.delete_session)).collect()
    }

    /// The installed agents that cannot be used as they are, as they last said.
    pub fn troubles(&self) -> BTreeMap<String, Trouble> {
        lock(&self.cache.troubles).clone()
    }

    /// A model key read as the agent, model and effort to start on: the agent is the first part and
    /// must be one the app runs, and [`split_rest`] reads the others.
    pub(crate) fn split_model_key(&self, key: &str) -> Option<(String, String, Option<String>)> {
        self.split_key(key, &self.cached_options())
    }

    fn split_key(&self, key: &str, options: &BTreeMap<String, Vec<OptionInfo>>) -> Option<(String, String, Option<String>)> {
        let (agent, rest) = key.split_once('/')?;
        if !self.runtime.knows(agent) {
            return None;
        }
        split_rest(agent, rest, options).map(|(model, effort)| (agent.into(), model, effort))
    }

    /// Each key as a seat would open on it, by the one rule `xhana create` uses: the model dialog reads
    /// its keys here rather than splitting them itself.
    pub fn model_keys(&self, keys: &[String]) -> Vec<ModelKey> {
        let options = self.cached_options();
        keys.iter().map(|key| {
            let parts = self.split_key(key.trim(), &options);
            let offered = parts.as_ref().is_some_and(|(agent, model, effort)| {
                let models = options.get(agent).and_then(|o| o.iter().find(|o| is_option(o, MODEL))).map_or(&[][..], |o| &o.choices);
                let listed = models.iter().find(|m| m.value == *model);
                let takes = |effort: &String| listed.and_then(|m| m.efforts.as_ref()).is_none_or(|all| all.iter().any(|e| e.value == *effort));
                (models.is_empty() || listed.is_some()) && effort.as_ref().is_none_or(takes)
            });
            let (agent, model, effort) = parts.map_or((None, None, None), |(a, m, e)| (Some(a), Some(m), e));
            ModelKey { key: key.clone(), agent, model, effort, offered }
        }).collect()
    }

    /// What the user last used, models of agents not in use left out.
    pub fn last_used(&self) -> LastUsed {
        let used = self.recent.used();
        LastUsed { models: self.model_keys(&self.in_use(&used.models)), role: used.role }
    }

    /// The model a session of a role that prefers `role` opens on, or a question for one starts at:
    /// [`recent::pick`]. None when there is none to go by.
    pub fn pick_model(&self, role: &[String]) -> Option<ModelKey> {
        let (recent, role) = (self.in_use(&self.recent.used().models), self.known_keys(role));
        self.model_keys(std::slice::from_ref(recent::pick(&recent, &role)?)).pop()
    }

    fn known_keys(&self, keys: &[String]) -> Vec<String> {
        let options = self.cached_options();
        keys.iter().filter(|key| self.split_key(key.trim(), &options).is_some()).cloned().collect()
    }

    /// Those of `keys` on an agent the user has in use.
    fn in_use(&self, keys: &[String]) -> Vec<String> {
        let on: Vec<String> = self.runtime.providers::<Vec<u8>>().filter(|p| p.on).map(|p| p.key).collect();
        let mut keys = self.known_keys(keys);
        keys.retain(|key| on.iter().any(|agent| key.trim().split_once('/').is_some_and(|(of, _)| of == agent)));
        keys
    }

    /// Tells the app when `news`.
    fn used(&self, news: bool) {
        let changed = lock(&self.agents_changed).clone().filter(|_| news);
        if let Some(changed) = changed {
            changed();
        }
    }

    /// Stops offering a value the user typed in for an agent's option.
    pub fn forget_choice(&self, agent: &str, id: &str, value: &str) {
        self.cache.forget(agent, id, value);
        self.republish(agent);
    }

    /// `agent`'s typed-in values changed: its sessions show them in their own lists.
    fn republish(&self, agent: &str) {
        let tabs: Vec<_> = lock(&self.tabs).values().cloned().collect();
        for shared in tabs {
            if shared.lock().meta.agent == agent {
                shared.changed();
            }
        }
    }

    /// Probes one agent over ACP to refresh its cached model/effort options.
    pub async fn probe_options(&self, agent: &str, directory: &Path) -> bool {
        probe_one(self.runtime.clone(), self.cache.clone(), agent.to_owned(), directory.to_path_buf()).await
    }

    /// Asks `agent` for a model by an ID the user typed, as typed, in a session made for the question
    /// alone. Resolves to the model the agent says it is on: offered from then on when it does not
    /// list it, along with the settings it has there. What it refuses is not kept.
    pub async fn try_model(&self, agent: &str, model: &str, directory: &Path) -> Result<String, Problem> {
        let account = loom_policy::store().account(agent);
        let home = account_home(&self.root, agent, account).map_err(|code| AgentError::Failed(code.into()))?;
        let seen = Seen::default();
        let ask = async {
            let (handle, caps) = self.runtime.connect(agent, None, home.as_deref(), seen.clone()).await?;
            self.cache.connected(agent, &caps);
            let session = handle.new_session(directory, None).await?;
            let own = seen.options();
            let id = own.iter().find(|o| is_option(o, MODEL)).map(|o| o.id.clone())
                .ok_or_else(|| AgentError::Refused("this agent takes no model".into()))?;
            self.cache.list(agent, own);
            let answer = handle.set_option(&id, ConfigValue::Choice(model)).await;
            if caps.delete_session {
                let _ = handle.delete_session(&session).await;
            }
            answer.map(|()| id)
        };
        let id = tokio::time::timeout(TRY_WITHIN, ask).await.map_err(|_| AgentError::Failed("no answer".into()))??;
        let options = seen.options();
        let on = match options.iter().find(|o| o.id == id).map(|o| &o.current) {
            Some(OptionValue::Choice(on)) => on.clone(),
            _ => model.to_owned(),
        };
        if !self.cache.lists(agent, &id, &on) {
            self.cache.remember(agent, &id, &on);
        }
        self.cache.note(agent, &options);
        self.republish(agent);
        Ok(on)
    }

    /// Probes every installed agent in use, concurrently, to refresh their cached options; true
    /// when any changed.
    pub async fn probe_installed(&self, directory: &Path) -> bool {
        self.probe(directory, false).await
    }

    pub async fn probe_missing(&self, directory: &Path) -> bool {
        self.probe(directory, true).await
    }

    async fn probe(&self, directory: &Path, missing_only: bool) -> bool {
        let missing = |agent: &str| {
            let saved = lock(&self.cache.saved);
            saved.options.get(agent).is_none_or(Vec::is_empty) || !saved.capabilities.contains_key(agent)
        };
        let tasks: Vec<_> = self.providers().into_iter().filter(|p| p.on && p.installed &&
            (!missing_only || missing(&p.key))
        ).map(|p| {
            self.rt.spawn(probe_one(self.runtime.clone(), self.cache.clone(), p.key, directory.to_path_buf()))
        }).collect();
        let mut updated = false;
        for task in tasks {
            if task.await.unwrap_or(false) {
                updated = true;
            }
        }
        updated
    }

    fn spawn(&self, shared: &Arc<Shared<R::Handle>>, generation: u64, opening: Opening) {
        spawn(&self.runtime, shared, generation, opening);
    }

    /// Starts a new conversation in `tab` with `agent` working in `directory` (the home folder
    /// when it is none, not absolute or not a folder; `FOLDER` without one), replacing any
    /// session the tab had; `settings` apply before the first prompt. With `seating`, the session
    /// takes a seat in its group under an address free there (`FULL` when none is), once its role
    /// has something to read (`UNAVAILABLE` when its preset has no save that passed). The user starts it:
    /// the next one opens on the same model and role ([`Sessions::last_used`]).
    pub fn start(&self, tab: &str, agent: &str, directory: Option<&Path>, settings: Vec<Setting>, seating: Option<Seating>) -> Result<(), &'static str> {
        let seat = seating.as_ref().map(|s| (s.preset.clone(), s.role.clone()));
        let model = settings_key(agent, &settings);
        self.open(tab, agent, directory, settings, seating)?;
        let news = self.recent.role(seat.as_ref().map(|(preset, role)| (preset.as_str(), role.as_str())));
        let news = model.is_some_and(|key| self.recent.model(key)) || news;
        self.used(news);
        Ok(())
    }

    /// [`Sessions::start`], whoever asks for it.
    pub(crate) fn open(&self, tab: &str, agent: &str, directory: Option<&Path>, settings: Vec<Setting>, seating: Option<Seating>) -> Result<(), &'static str> {
        self.launch(tab, agent, directory, settings, Placement::Owned(seating))
    }

    fn launch(&self, tab: &str, agent: &str, directory: Option<&Path>, settings: Vec<Setting>, placement: Placement) -> Result<(), &'static str> {
        let directory = directory.filter(|d| d.is_absolute() && d.is_dir()).map(Path::to_path_buf)
            .or_else(|| match &placement { Placement::Owned(_) => std::env::home_dir(), Placement::Assigned(_) => None }).ok_or("FOLDER")?;
        let directory = directory.as_path();
        // The account the user picked for this agent's new sessions; it stays the session's own.
        let account = loom_policy::store().account(agent);
        account_home(&self.root, agent, account)?;
        if matches!(placement, Placement::Owned(_)) && self.get(tab).is_none()
            && Saved::new(self.dir(tab)).read_meta().is_some_and(|meta| meta.membership.is_some()) {
            return Err("BUSY");
        }
        let mut tabs = lock(&self.tabs);
        let groups = self.groups()?;
        if groups.seat(tab).is_some_and(|s| s.execution.runtime.id != groups.identity().id)
            || tabs.get(tab).is_some_and(|s| s.lock().meta.membership.is_some()) {
            return Err("BUSY");
        }
        let (seat, assignment) = match placement {
            Placement::Owned(seating) => (self.groups()?.assign(tab, seating)?, None),
            Placement::Assigned(assignment) => {
                if tab.is_empty() || tabs.contains_key(tab) || self.groups()?.seat(tab).is_some() || self.dir(tab).exists() {
                    return Err("BUSY");
                }
                (None, Some(assignment))
            }
        };
        let binding = seat.as_ref().map(|s| s.binding).or_else(|| assignment.as_ref().map(|a| a.binding));
        let membership = assignment.as_ref().map(|a| a.membership.clone());
        let meta = Meta { agent: agent.into(), account, relay: None, title: None, directory: directory.into(), session: None, epoch: 0, settings: settings.clone(), seat, binding, membership, owner_device: assignment.as_ref().and_then(|a| a.peer.device.clone()), briefed: false, documents: Default::default(), system_brief: false, handoff: 0, questions: Vec::new(), asked: 0, context: None, compacts: false };
        let shared = tabs.entry(tab.to_owned()).or_insert_with(|| Shared::new(tab, self, Inner::new(meta.clone(), History::default(), None))).clone();
        drop(tabs);
        let generation = {
            let mut inner = shared.lock();
            let inner = &mut *inner;
            inner.stop_worker();
            inner.generation += 1;
            inner.history.clear();
            inner.meta = Meta { epoch: inner.history.epoch, ..meta };
            let fresh = Inner::new(inner.meta.clone(), std::mem::take(&mut inner.history), inner.saved.take());
            let generation = inner.generation;
            *inner = Inner { generation, assignment, seq: inner.seq, unsent: std::mem::take(&mut inner.unsent), ..fresh };
            inner.options = self.cache.of(agent);
            if let Some(saved) = &mut inner.saved {
                let result = saved.reset().and_then(|()| saved.meta(&inner.meta));
                inner.saving(result);
            }
            generation
        };
        self.spawn(&shared, generation, Opening::New(settings));
        Ok(())
    }

    /// Only resume a conversation under the seat generation it was started with.
    fn bind(&self, tab: &str, mut meta: Meta) -> Option<Meta> {
        let groups = self.groups().ok()?;
        meta.seat = groups.seat(tab);
        if meta.membership.is_some() { return (meta.binding.is_some() && meta.seat.is_none()).then_some(meta); }
        if meta.seat.as_ref().is_some_and(|s| s.execution.runtime.id != groups.identity().id || s.execution.tab != tab) { return None; }
        (meta.binding == meta.seat.as_ref().map(|s| s.binding)).then_some(meta)
    }

    fn open_saved(&self, tab: &str, assignment: Option<Assignment>, deferred: bool) -> bool {
        if let Some(shared) = self.get(tab) {
            if assignment.is_some() { return false; }
            if deferred { return true; }
            let resume = {
                let mut inner = shared.lock();
                if inner.state != State::Ended {
                    drop(inner);
                    shared.prepare();
                    return true;
                }
                inner.generation += 1;
                inner.state = State::Starting;
                inner.error = None;
                inner.reported = false;
                (inner.generation, inner.meta.session.clone(), inner.meta.settings.clone())
            };
            self.spawn(&shared, resume.0, Opening::Resume(resume.1, resume.2));
            return true;
        }
        let Some((saved, meta, turns)) = Saved::restore(&self.dir(tab)) else { return false };
        let Some(meta) = self.bind(tab, meta) else { return false };
        if meta.owner_device.as_ref() != assignment.as_ref().and_then(|a| a.peer.device.as_ref())
            || meta.membership.as_ref() != assignment.as_ref().map(|a| &a.membership)
            || assignment.as_ref().is_some_and(|a| Some(a.binding) != meta.binding) { return false; }
        let history = History::restore(meta.epoch, turns);
        let opening = if deferred { Opening::Deferred } else { Opening::Resume(meta.session.clone(), meta.settings.clone()) };
        let mut inner = Inner::new(meta, history, Some(saved));
        inner.assignment = assignment;
        inner.options = self.cache.of(&inner.meta.agent);
        inner.metrics.context = inner.meta.context;
        inner.metrics.answered_ms = inner.history.answered_ms();
        if deferred {
            inner.state = State::Idle;
            for setting in &inner.meta.settings {
                if let Some(option) = inner.options.iter_mut().find(|o| is_option(o, &setting.option)) {
                    option.current = setting.value.clone();
                }
            }
        }
        let generation = inner.generation;
        let shared = Shared::new(tab, self, inner);
        let winner = lock(&self.tabs).entry(tab.to_owned()).or_insert_with(|| shared.clone()).clone();
        if !Arc::ptr_eq(&winner, &shared) {
            if shared.lock().assignment.is_some() { return false; }
            if !deferred { winner.prepare(); }
            return true;
        }
        self.spawn(&shared, generation, opening);
        true
    }

    /// Queues a prompt; it goes out when the ones before it are answered. One the user wrote starts
    /// the exchanges of the tab's group over.
    fn prompt_local(&self, tab: &str, prompt: Prompt) -> Result<(), &'static str> {
        let user = prompt.origin.by_user();
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        // Set before the prompt is queued: idle an hour, nothing waits ahead of it to take the note.
        if let Some(note) = user.then(|| self.peers_after_idle(tab)).flatten() {
            shared.lock().peers_note = Some(note);
        }
        if let Err(code) = shared.take(prompt) {
            shared.lock().peers_note = None;
            return Err(code);
        }
        if user {
            self.user_wrote(tab);
            // The user's own sessions: a worker's model was its opener's to pick.
            let model = {
                let inner = shared.lock();
                let own = inner.meta.membership.is_none() && inner.meta.seat.as_ref().is_none_or(|s| !s.is_builtin() && s.is_root(tab));
                own.then(|| inner.model_key()).flatten()
            };
            self.used(model.is_some_and(|key| self.recent.model(key)));
        }
        Ok(())
    }

    fn enqueue(&self, tab: &str, prompt: Prompt) -> Result<(), &'static str> {
        self.get(tab).ok_or("NO_SESSION")?.take(prompt)
    }


    /// Stops the running turn. Waiting permission requests are declined and queued prompts come
    /// back as `unsent`.
    fn cancel_local(&self, tab: &str) -> Result<(), &'static str> {
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        let handle = {
            let mut inner = shared.lock();
            inner.unsend();
            let running = matches!(inner.state, State::Running | State::AwaitingPermission);
            if running {
                inner.state = State::Cancelling;
                inner.permissions.clear();
            }
            inner.handle.clone().filter(|_| running)
        };
        shared.changed();
        if let Some(handle) = handle {
            handle.cancel();
        }
        Ok(())
    }

    /// Answers a permission request with a choice's id, or declines it.
    fn answer_local(&self, tab: &str, request: u64, choice: Option<&str>) -> Result<(), &'static str> {
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        let handle = {
            let mut inner = shared.lock();
            let before = inner.permissions.len();
            inner.permissions.retain(|p| p.request != request);
            if inner.permissions.is_empty() && inner.state == State::AwaitingPermission {
                inner.state = State::Running;
            }
            inner.handle.clone().filter(|_| inner.permissions.len() < before)
        };
        shared.changed();
        if let Some(handle) = handle {
            handle.answer(request, choice);
        }
        Ok(())
    }

    /// Changes a setting of the running session, by its id or its category. The agent's refusal
    /// comes back as it said it.
    pub async fn set_option(&self, tab: &str, id: &str, value: OptionValue) -> Result<(), Problem> {
        let shared = self.get(tab).ok_or(AgentError::Ended)?;
        shared.prepare();
        let (handle, id, generation) = loop {
            let changed = shared.initialized.notified();
            {
                let inner = shared.lock();
                if inner.closed || inner.state == State::Ended { return Err(AgentError::Ended); }
                if inner.state != State::Starting {
                    let id = inner.options.iter().find(|o| is_option(o, id)).map_or_else(|| id.to_owned(), |o| o.id.clone());
                    break (inner.handle.clone().ok_or(AgentError::Ended)?, id, inner.generation);
                }
            }
            changed.await;
        };
        handle.set_option(&id, value.view()).await?;
        shared.with(generation, |i| i.remember_setting(&id, value)).ok_or(AgentError::Ended)?;
        shared.changed();
        Ok(())
    }

    pub fn read(&self, tab: &str, cursor: ChatCursor) -> Option<Reading> {
        self.read_window(tab, cursor, None)
    }

    pub fn read_window(&self, tab: &str, cursor: ChatCursor, window: Option<loom_contract::ChatWindow>) -> Option<Reading> {
        self.get(tab).map(|s| s.store.read_window(cursor, window))
    }

    /// The tab's last publish as a step from the snapshot before it (`ChatStore::step`), with that snapshot's `seq`.
    pub fn step(&self, tab: &str) -> Option<(u64, Reading)> {
        self.get(tab).and_then(|s| s.store.step())
    }

    /// Whether `target` (a link or a path) is in the tab's conversation: only what the agent or the
    /// user wrote there may be opened from it.
    pub fn mentions(&self, tab: &str, target: &str) -> bool {
        let Some(shared) = self.get(tab) else { return false };
        if target.is_empty() {
            return false;
        }
        let decoded = percent_decode_utf8(target);
        let candidates: Vec<&str> = std::iter::once(target)
            .chain(decoded.as_deref())
            .collect();
        // Inside JSON the target is written escaped (a Windows path's backslashes doubled).
        let escaped: Vec<String> = candidates
            .iter()
            .filter_map(|c| serde_json::to_string(c).ok())
            .map(|q| q[1..q.len() - 1].to_owned())
            .collect();
        let inner = shared.lock();
        let history = &inner.history;
        history.turns.iter().map(|t| &**t).chain(history.live.as_ref())
            .flat_map(|t| &t.entries)
            .any(|entry| match entry {
                AgentEntry::User { text, files, .. } => candidates.iter().any(|c| text.contains(c) || files.iter().any(|f| f == c)),
                AgentEntry::Message { text } | AgentEntry::Thought { text } => candidates.iter().any(|c| text.contains(c)),
                AgentEntry::Tool { call, .. } => {
                    let s = call.to_string();
                    escaped.iter().any(|e| s.contains(e.as_str()))
                }
                AgentEntry::Plan { entries } => {
                    let s = entries.to_string();
                    escaped.iter().any(|e| s.contains(e.as_str()))
                }
                _ => false,
            })
    }

    /// Missing tabs are drafts.
    /// Reading a saved identity never opens the history or resumes the process.
    pub fn session_identities(&self, tabs: &[String]) -> HashMap<String, SessionIdentity> {
        tabs.iter().filter_map(|tab| {
            let execution = self.session_ref(tab)?;
            let groups = self.groups().ok()?;
            let seat = groups.seat(tab);
            let identity = |meta: Option<&Meta>| SessionIdentity {
                agent: meta.map(|m| m.agent.clone()), title: meta.and_then(|m| m.title.clone()), execution: execution.clone(),
                membership: meta.and_then(|m| m.membership.clone()).or_else(|| seat.as_ref().map(|s| loom_contract::Membership {
                    owner: groups.identity().clone(), group: s.group.clone(), seat: tab.clone(), role: s.role.clone(), address: s.address.clone(),
                })),
                seat: seat.clone(),
            };
            let identity = match self.get(tab) {
                Some(shared) => identity(Some(&shared.lock().meta)),
                None if execution.runtime.id != groups.identity().id => {
                    let mut item = identity(None);
                    if let Some((agent, title)) = lock(&self.destinations).get(tab).and_then(|d| d.agent.clone()) {
                        item.agent = Some(agent);
                        item.title = title;
                    }
                    item
                }
                None => identity(Some(&self.bind(tab, Saved::new(self.dir(tab)).read_meta()?)?)),
            };
            Some((tab.clone(), identity))
        }).collect()
    }

    pub fn status(&self, tab: &str) -> Option<Arc<Status>> {
        self.get(tab).map(|s| s.store.status())
    }

    /// What the sidebar shows of each of `tabs` that has a session now.
    pub fn activities(&self, tabs: &[String]) -> HashMap<String, Activity> {
        tabs.iter().filter_map(|tab| {
            let activity = self.status(tab).map(|s| Activity::of(&s))
                .or_else(|| lock(&self.destinations).get(tab)?.status.as_ref().map(|s| s.activity))?;
            Some((tab.clone(), activity))
        }).collect()
    }

    /// Wakes the session at `at_s` (Unix seconds), as after its usage limit resets: one line that
    /// starts its next turn ([`WAKE`]). `NO_PROMPT` when it never ran one, so there is nothing to go on with.
    pub fn schedule_retry(&self, tab: &str, at_s: i64) -> Result<(), &'static str> {
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        {
            let mut inner = shared.lock();
            if inner.closed || inner.state == State::Ended {
                return Err("ENDED");
            }
            inner.metrics.sent_ms.ok_or("NO_PROMPT")?;
            let prompt = Prompt { text: WAKE.to_owned(), files: Vec::new(), origin: Origin::Resume };
            if let Some(task) = inner.retry_task.take() {
                task.abort();
            }
            inner.scheduled_at = Some(at_s);
            let target = shared.clone();
            // A moment past the reset, so the agent's own clock has it reset too.
            let lease = self.scheduler.at(at_s + 2);
            inner.retry_task = Some(self.rt.spawn(async move {
                lease.await;
                let ready = {
                    let mut inner = target.lock();
                    if inner.closed || inner.state == State::Ended || inner.scheduled_at != Some(at_s) {
                        false
                    } else {
                        inner.scheduled_at = None;
                        inner.error = None;
                        inner.queue.push_back(prompt);
                        true
                    }
                };
                if ready {
                    target.ready.notify_one();
                    target.changed();
                }
            }));
        }
        shared.changed();
        Ok(())
    }

    /// Has `tab`'s session go on with account `n` of its agent (0: the agent's own): a new agent
    /// session there that keeps the conversation shown, on the same settings. Only between turns:
    /// a turn under way is the account's own work (`RUNNING`). `NO_ACCOUNT` when this computer has
    /// no such account for its agent.
    pub fn switch_account(&self, tab: &str, n: u8) -> Result<(), &'static str> {
        if self.get(tab).is_none() && !self.restore(tab) {
            return Err("NO_SESSION");
        }
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        let agent = shared.lock().meta.agent.clone();
        account_home(&self.root, &agent, n)?;
        let spent = at_limit(&self.reset_of, &agent, n);
        let mut inner = shared.lock();
        if inner.closed {
            return Err("NO_SESSION");
        }
        if inner.meta.account == n {
            return Ok(());
        }
        if matches!(inner.state, State::Running | State::AwaitingPermission | State::Cancelling) {
            return Err("RUNNING");
        }
        let turns = loom_policy::store().relay_turns();
        let hop = Hop { agent, n, settings: None };
        inner.can_go_over(&self.root, &hop, turns, spent)?;
        inner.stop_worker();
        let (generation, opening) = inner.switch_to(&hop, turns, &self.cache);
        drop(inner);
        self.spawn(&shared, generation, opening);
        Ok(())
    }

    /// Sets where `tab`'s session goes on when its account stops at its usage limit. One stopped
    /// there now goes on at once: true when it did, else why it could not (`NO_ACCOUNT`,
    /// `NO_MODEL`, `EXHAUSTED`, `TOO_LONG`), the relay kept as set.
    pub(crate) fn set_relay(&self, tab: &str, relay: Relay) -> Result<bool, &'static str> {
        if self.get(tab).is_none() && !self.restore(tab) {
            return Err("NO_SESSION");
        }
        let shared = self.get(tab).ok_or("NO_SESSION")?;
        let target = relay.target.as_deref().and_then(|word| read_target(word, &BTreeMap::new())).map(|(a, _)| a);
        let spent = target.is_some_and(|a| at_limit(&self.reset_of, a.agent, a.n));
        let mut inner = shared.lock();
        if inner.closed {
            return Err("NO_SESSION");
        }
        inner.meta.relay = Some(relay);
        inner.save_meta();
        let Some((hop, turns)) = inner.due_relay(&shared.ties, spent).transpose()? else {
            drop(inner);
            shared.changed();
            return Ok(false);
        };
        inner.stop_worker();
        let (generation, opening) = inner.switch_to(&hop, turns, &self.cache);
        drop(inner);
        self.spawn(&shared, generation, opening);
        Ok(true)
    }

    /// One more account of `agent`, when its adapter can be pointed at one: a folder of its own
    /// to sign in to. `NO_ACCOUNT` for an agent with its own sign-in only.
    pub fn add_account<'a>(&self, agent: &'a str) -> Result<Account<&'a str>, &'static str> {
        self.providers().iter().find(|p| p.key == agent && p.login.is_some()).ok_or("NO_ACCOUNT")?;
        AppData(self.root.clone()).add_account(agent).ok_or("WRITE")
    }

    /// Removes the account `key` and the sign-in and agent sessions kept in its folder. Never an
    /// agent's own or one not here (`NO_ACCOUNT`), nor the one its agent's new sessions open on
    /// (`DEFAULT`), nor one a session is on, open or saved (`IN_USE`).
    pub fn remove_account(&self, key: &str) -> Result<(), &'static str> {
        let account = Account::from_key(key).filter(|a| a.n > 0).ok_or("NO_ACCOUNT")?;
        let agent = account.agent;
        account_home(&self.root, agent, account.n)?;
        if loom_policy::store().account(agent) == account.n {
            return Err("DEFAULT");
        }
        if self.metas().iter().any(|m| m.agent == agent && m.account == account.n) {
            return Err("IN_USE");
        }
        AppData(self.root.clone()).remove_account(account).map_err(|_| "WRITE")
    }

    /// What a shell gets so that the account `key`'s agent CLI, started where that agent's
    /// adapter runs, signs in there: nothing for an agent's own. None for an account not on this
    /// computer.
    pub fn account_env(&self, key: &str) -> Option<Vec<(String, String)>> {
        let account = Account::from_key(key)?;
        let agent = account.agent;
        let mut env = Vec::new();
        let Some(home) = account_home(&self.root, agent, account.n).ok()? else { return Some(env) };
        self.runtime.account_env(agent, &home, |name, value| env.push((name.to_owned(), value.to_owned())))
            .then_some(env)
    }

    /// Every session's meta: the open ones as they are now, the others as saved.
    fn metas(&self) -> Vec<Meta> {
        let open: Vec<(PathBuf, Meta)> = lock(&self.tabs).iter().map(|(tab, shared)| (self.dir(tab), shared.lock().meta.clone())).collect();
        let saved: Vec<Meta> = std::fs::read_dir(self.root.join("sessions")).into_iter().flatten().flatten()
            .filter(|dir| !open.iter().any(|(path, _)| *path == dir.path()))
            .filter_map(|dir| Saved::new(dir.path()).read_meta()).collect();
        open.into_iter().map(|(_, meta)| meta).chain(saved).collect()
    }

    /// One deadline for the whole group, including connections for cold tabs.
    pub async fn delete_remote(&self, tabs: &[&str]) -> Result<(), &'static str> {
        tokio::time::timeout(Duration::from_secs(5), async {
            for tab in tabs {
                self.delete_one(tab).await?;
            }
            Ok(())
        }).await.map_err(|_| "SESSION_TIMEOUT")?
    }

    /// A saved tab needs only its original account's connection. Never resume the conversation.
    async fn delete_one(&self, tab: &str) -> Result<(), &'static str> {
        let (meta, live) = if let Some(shared) = self.get(tab) {
            let inner = shared.lock();
            if inner.state == State::Starting { return Err("BUSY"); }
            (inner.meta.clone(), inner.handle.clone().zip(inner.capabilities))
        } else {
            let dir = self.dir(tab);
            if !dir.try_exists().map_err(|_| "READ")? { return Ok(()); }
            (Saved::new(dir).read_meta().ok_or("READ")?, None)
        };
        let Some(id) = meta.session else { return Ok(()) };
        if !valid_external_id(&id) { return Err("SESSION_ID"); }
        let (handle, caps) = match live {
            Some(pair) => pair,
            // An agent known not to delete its sessions is not started only to say so.
            None if self.cache.can(&meta.agent).is_some_and(|can| !can.delete_session) => return Err("SESSION_UNSUPPORTED"),
            None => {
                let home = account_home(&self.root, &meta.agent, meta.account)?;
                let (handle, caps) = self.runtime.connect(&meta.agent, None, home.as_deref(), Seen::default())
                    .await.map_err(|_| "SESSION_CONNECT")?;
                self.used(self.cache.connected(&meta.agent, &caps));
                (Arc::new(handle), caps)
            }
        };
        if !caps.delete_session { return Err("SESSION_UNSUPPORTED"); }
        handle.delete_session(&id).await.map_err(|_| "SESSION_DELETE")
    }

    /// Both close and delete release local files. Keep the writer attached on I/O failure.
    pub fn close(&self, tab: &str) -> Result<(), &'static str> {
        self.follow_remote(tab, false);
        let groups = self.groups()?;
        let worker = groups.seat(tab).filter(|s| !s.is_root(tab));
        let shared = self.get(tab);
        let mut assignment = None;
        {
            let mut inner = shared.as_ref().map(|s| s.lock());
            saved::remove(&loom_storage_io::seat_values(tab))?;
            saved::remove(&self.dir(tab))?;
            groups.assign(tab, None)?;
            lock(&self.destinations).remove(tab);
            if let Some(inner) = inner.as_mut() {
                assignment = inner.assignment.take();
                inner.closed = true;
                inner.saved = None;
                inner.stop_worker();
                if let Some(shared) = &shared { shared.initialized.notify_waiters(); }
            }
        }
        if let Some(a) = assignment { a.notify(runtime_link::Request::Closed); }
        self.release_unused_executors();
        if shared.is_some() {
            lock(&self.tabs).remove(tab);
        }
        if let Some(seat) = worker && let Some(root) = self.get(&seat.group) {
            root.workers_changed();
        }
        (self.wake)(tab, Change { identity: true, activity: Some(Activity::default()) });
        Ok(())
    }

    /// The app quits: every agent ends and every session stays saved.
    pub fn close_all(&self) {
        for peer in lock(&self.executors).values() { peer.stop(); }
        let tabs = std::mem::take(&mut *lock(&self.tabs));
        for shared in tabs.into_values() {
            let mut inner = shared.lock();
            if let (Some(live), Some(saved)) = (&inner.history.live, &inner.saved) {
                let _ = saved.pending(live);
            }
            inner.closed = true;
            inner.saved = None;
            inner.stop_worker();
            shared.initialized.notify_waiters();
            let assignment = inner.assignment.take();
            drop(inner);
            if let Some(a) = assignment { a.notify(runtime_link::Request::Closed); }
        }
    }
}

/// What every tab's session is tied to, the same for all of them.
struct Ties<H> {
    wake: Wake,
    hear: Hear,
    rt: Handle,
    cache: Arc<Cache>,
    /// Hears that what an agent offers changed ([`Sessions::watch_agents`]).
    agents_changed: Arc<Mutex<Option<AgentsChanged>>>,
    /// Every tab's session, to tell a worker seat's group root when it stops.
    tabs: Weak<Mutex<HashMap<String, Arc<Shared<H>>>>>,
    destinations: Arc<Mutex<HashMap<String, runtime_link::Destination>>>,
    groups: GroupsCell,
    /// The app's data folder, where accounts' folders are.
    root: PathBuf,
    /// Where a tab it opens goes in the sidebar.
    places: PlacesCell,
    /// When an account can work again after a usage limit.
    reset_of: ResetCell,
}

impl<H> Clone for Ties<H> {
    fn clone(&self) -> Self {
        Ties {
            wake: self.wake.clone(),
            hear: self.hear.clone(),
            rt: self.rt.clone(),
            cache: self.cache.clone(),
            agents_changed: self.agents_changed.clone(),
            tabs: self.tabs.clone(),
            destinations: self.destinations.clone(),
            groups: self.groups.clone(),
            root: self.root.clone(),
            places: self.places.clone(),
            reset_of: self.reset_of.clone(),
        }
    }
}

/// What a tab's worker, its agent's updates and the host's calls share.
struct Shared<H> {
    tab: String,
    inner: Mutex<Inner<H>>,
    store: ChatStore,
    /// A prompt was queued or the user started composing.
    ready: Notify,
    initialized: Notify,
    /// A publish is scheduled.
    flushing: AtomicBool,
    /// Only group roots track invalidation of the waiting list.
    workers_dirty: Option<Mutex<bool>>,
    ties: Ties<H>,
}

#[derive(Clone, Copy, PartialEq, Eq, Default)]
enum Replay {
    #[default]
    Off,
    /// A loaded session replays its history and nothing is kept locally: build turns from it.
    Seed,
    /// It replays history already kept: ignore it.
    Skip,
}

struct Inner<H> {
    assignment: Option<Assignment>,
    /// Counts workers; updates and steps of an older one are ignored.
    generation: u64,
    /// The last snapshot's number.
    seq: u64,
    closed: bool,
    meta: Meta,
    handle: Option<Arc<H>>,
    worker: Option<JoinHandle<()>>,
    retry_task: Option<JoinHandle<()>>,
    scheduled_at: Option<i64>,
    /// What this worker's agent presents to the host as this session (`xhana`); seated sessions only.
    caller: Option<String>,
    /// The group's root was told this seat stopped; cleared when the next turn starts.
    reported: bool,
    history: History,
    replay: Replay,
    saved: Option<Saved>,
    pending_at: Option<Instant>,
    state: State,
    error: Option<Problem>,
    capabilities: Option<AgentCapabilities>,
    resumed: Option<bool>,
    identity_changed: bool,
    /// The permission requests and questionnaires the last publish showed, by id.
    published_activity: Option<Activity>,
    published_asks: (Vec<u64>, Vec<String>),
    options: Vec<OptionInfo>,
    commands: Vec<CommandInfo>,
    permissions: Vec<PermissionAsk>,
    queue: VecDeque<Prompt>,
    unsent: Unsent,
    metrics: Metrics,
    resolver: target::Resolver,
    /// Latest visible snapshot, pending delivery in the next ordinary prompt.
    pending_documents: Option<DocumentVersions>,
    /// What the seat's tool calls are matched against, read at its first tool call.
    reads: Option<talk::Reads>,
    /// What `xhana peers` showed a group root idle for an hour when the user wrote: sent ahead of
    /// that prompt only, never kept in the chat.
    peers_note: Option<String>,
}

impl<H> Inner<H> {
    fn new(meta: Meta, history: History, saved: Option<Saved>) -> Self {
        Self {
            assignment: None,
            generation: 0,
            seq: 1,
            closed: false,
            meta,
            handle: None,
            worker: None,
            retry_task: None,
            scheduled_at: None,
            caller: None,
            reported: false,
            history,
            replay: Replay::Off,
            saved,
            pending_at: None,
            state: State::Starting,
            error: None,
            capabilities: None,
            resumed: None,
            identity_changed: true,
            published_activity: None,
            published_asks: Default::default(),
            options: Vec::new(),
            commands: Vec::new(),
            permissions: Vec::new(),
            queue: VecDeque::new(),
            unsent: Unsent::default(),
            metrics: Metrics::default(),
            resolver: target::Resolver::new(),
            pending_documents: None,
            reads: None,
            peers_note: None,
        }
    }

    /// Starts the session over where `hop` goes, keeping its conversation: a new agent session on
    /// that account, of another agent too, opened on the settings it had or those `hop` brings, its
    /// first prompt led by the last `turns` turns. The next worker's generation and opening. Its
    /// worker, if any, is the caller's to end: a worker that switches its own session goes on as
    /// the next one.
    fn switch_to(&mut self, hop: &Hop, turns: u32, cache: &Cache) -> (u64, Opening) {
        // Stopped at its usage limit: the new session goes on from there once it has the conversation.
        if matches!(self.error, Some(AgentError::RateLimited { .. })) && self.queue.is_empty() {
            self.queue.push_back(Prompt { text: WAKE.to_owned(), files: Vec::new(), origin: Origin::Resume });
        }
        self.release();
        self.generation += 1;
        self.state = State::Starting;
        self.error = None;
        self.capabilities = None;
        self.resumed = None;
        self.identity_changed = true;
        self.meta.settings = hop.settings_from(&self.meta, &self.options);
        if self.meta.agent != hop.agent {
            self.meta.agent = hop.agent.clone();
            self.meta.compacts = false;
            self.options = cache.of(&hop.agent);
        }
        self.meta.account = hop.n;
        self.meta.session = None;
        self.meta.briefed = false;
        self.meta.system_brief = false;
        self.meta.handoff = if self.history.turns.is_empty() { 0 } else { turns };
        self.save_meta();
        (self.generation, Opening::Resume(None, self.meta.settings.clone()))
    }

    /// Where it would go on at its usage limit, and how many turns it hands over, as its group's
    /// root set it, else as the settings say. Another agent runs on the model picked with the
    /// account, else on the first model its role's model node checks on that agent; none found
    /// leaves the hop without settings (`NO_MODEL`). None with relay off here, or no target but
    /// the account it is on.
    fn relay_target(&self, ties: &Ties<H>) -> Option<(Hop, u32)> {
        let store = loom_policy::store();
        if !store.relay() {
            return None;
        }
        let set = self.meta.relay.as_ref();
        let word = match set {
            Some(relay) => relay.target.clone(),
            None => store.relay_target(&self.meta.agent),
        }?;
        let options = ties.cache.all();
        let (account, picked) = read_target(&word, &options)?;
        let agent = account.agent;
        if agent == self.meta.agent && account.n == self.meta.account {
            return None;
        }
        let role_model = || {
            let seat = self.meta.seat.as_ref()?;
            let mut wiring = talk::wiring(&ties.groups, &seat.preset)?;
            wiring.models.remove(&seat.role)?.into_iter().find_map(|m| {
                let rest = m.strip_prefix(agent)?.strip_prefix('/')?;
                split_rest(agent, rest, &options).map(|(model, effort)| model_settings(model, effort))
            })
        };
        let settings = picked.or_else(|| if agent == self.meta.agent { None } else { role_model() });
        let turns = set.and_then(|r| r.turns).unwrap_or_else(|| store.relay_turns());
        Some((Hop { agent: agent.to_owned(), n: account.n, settings }, turns))
    }

    /// The relay due now, its account stopped at its usage limit between turns: where it goes on,
    /// or why it cannot. `spent`: whether the account it goes to is at its limit too, read before.
    fn due_relay(&self, ties: &Ties<H>, spent: bool) -> Option<Result<(Hop, u32), &'static str>> {
        let (hop, turns) = self.relay_target(ties).filter(|_| self.limited())?;
        Some(self.can_go_over(&ties.root, &hop, turns, spent).map(|()| (hop, turns)))
    }

    /// Stopped at its usage limit, between turns.
    fn limited(&self) -> bool {
        matches!(self.error, Some(AgentError::RateLimited { .. })) && self.state == State::Idle
    }

    /// Whether it can go on where `hop` goes, handing over its last `turns` turns: the account is
    /// on this computer (`NO_ACCOUNT`), another agent has a model to run on (`NO_MODEL`), the
    /// account is not at its limit too (`spent`, `EXHAUSTED`: two used-up accounts never hand a
    /// session back and forth), and the turns fit (`TOO_LONG`). Asked before anything changes.
    fn can_go_over(&self, root: &Path, hop: &Hop, turns: u32, spent: bool) -> Result<(), &'static str> {
        account_home(root, &hop.agent, hop.n)?;
        if hop.agent != self.meta.agent && hop.settings.is_none() {
            return Err("NO_MODEL");
        }
        if spent {
            return Err("EXHAUSTED");
        }
        self.last_turns(turns).map(drop).ok_or("TOO_LONG")
    }

    /// Ends the worker and with it the agent's process.
    fn stop_worker(&mut self) {
        if let Some(worker) = self.worker.take() {
            worker.abort();
        }
        self.release();
    }

    /// Lets go of the agent's process and what waits on it, the worker left running.
    fn release(&mut self) {
        if let Some(retry) = self.retry_task.take() {
            retry.abort();
        }
        self.scheduled_at = None;
        self.handle = None;
        self.caller = None;
    }

    fn saving(&mut self, result: std::io::Result<()>) {
        if let Err(e) = result {
            self.error = Some(AgentError::Failed(format!("SAVE: {e}")));
        }
    }

    fn save_meta(&mut self) {
        self.meta.epoch = self.history.epoch;
        self.meta.context = self.metrics.context;
        if let Some(saved) = &self.saved {
            let result = saved.meta(&self.meta);
            self.saving(result);
        }
    }

    fn remember_setting(&mut self, id: &str, value: OptionValue) {
        let category = self.options.iter().find(|o| o.id == id).and_then(|o| o.category.clone());
        self.meta.settings.retain(|s| s.option != id && category.as_deref() != Some(s.option.as_str()));
        self.meta.settings.push(Setting { option: id.to_owned(), value });
        self.save_meta();
    }

    /// The model key it runs on: as it was set, what was not set as its agent reports it once it is open.
    fn model_key(&self) -> Option<String> {
        let word = |name: &str| {
            let option = self.options.iter().find(|o| is_option(o, name));
            let set = self.meta.settings.iter().find(|s| s.option == name || option.is_some_and(|o| o.id == s.option)).map(|s| &s.value);
            match set.or(option.filter(|_| self.state != State::Starting).map(|o| &o.current))? {
                OptionValue::Choice(value) => Some(value.clone()),
                OptionValue::Flag(_) => None,
            }
        };
        let model = word(MODEL)?;
        Some([Some(self.meta.agent.clone()), Some(model), word(EFFORT)].into_iter().flatten().filter(|w| !w.is_empty()).collect::<Vec<_>>().join("/"))
    }

    /// What goes ahead of a prompt's own text, each part empty when it has nothing to say: the
    /// brief, the documents changed since, what a long-idle root's peers are doing, the letter's head.
    fn heads(&mut self, groups: &GroupsCell, tab: &str, origin: &Origin) -> String {
        [self.brief(groups, tab), self.handoff(), self.updated(), self.peers_note.take().unwrap_or_default(), self.frame(origin)].concat()
    }

    /// In the first prompt of a new agent session that goes on with this conversation, until a turn
    /// with it is answered (`meta.handoff` is cleared then): its
    /// last `meta.handoff` turns as [`entry::HANDOFF`] writes them, as many whole ones as fit in
    /// [`HANDOFF_LINES`]. The markers where agent
    /// sessions began anew are not turns of it.
    fn handoff(&mut self) -> String {
        if self.meta.handoff == 0 {
            return String::new();
        }
        match self.last_turns(self.meta.handoff) {
            Some((lines, kept, of)) if kept > 0 => format!("{HANDOFF}\n\nLast {kept} of {of} turns:\n{}\n\n", lines.join("\n")),
            _ => String::new(),
        }
    }

    /// The newest whole turns of its conversation, at most `asked`, that fit in [`HANDOFF_LINES`]
    /// together: their lines, how many, and of how many there are. `None` when the newest alone runs
    /// past them: never part of a turn, and no conversation to hand over is no relay (`TOO_LONG`).
    fn last_turns(&self, asked: u32) -> Option<(Vec<String>, usize, usize)> {
        let turns: Vec<&Turn> = self.history.turns.iter().map(|t| &**t)
            .filter(|t| !matches!(t.entries[..], [AgentEntry::NewSession])).collect();
        let mut kept: Vec<Vec<String>> = Vec::new();
        let mut total = 0;
        for turn in turns.iter().rev().take(asked as usize) {
            let mut lines = Vec::new();
            entry::transcript(turn, entry::HANDOFF, &mut lines);
            if total + lines.len() > HANDOFF_LINES {
                break;
            }
            total += lines.len();
            kept.push(lines);
        }
        if kept.is_empty() && !turns.is_empty() && asked > 0 {
            return None;
        }
        Some((kept.iter().rev().flatten().cloned().collect(), kept.len(), turns.len()))
    }

    /// The group supplies the same brief and document versions for both placements.
    fn instructions(&self, groups: &GroupsCell, tab: &str) -> Option<(String, DocumentVersions)> {
        if let Some(a) = &self.assignment { return Some((a.brief.clone(), a.versions.clone())); }
        groups.get()?.brief(tab, self.meta.seat.as_ref()?.binding)
    }

    fn sync_documents(&mut self, versions: DocumentVersions) {
        self.reads = None;
        self.pending_documents = (versions != self.meta.documents).then_some(versions);
    }

    /// Fall back to the first ordinary prompt when setup did not deliver the brief.
    fn brief(&mut self, groups: &GroupsCell, tab: &str) -> String {
        if self.meta.briefed { return String::new(); }
        let Some((brief, versions)) = self.instructions(groups, tab) else { return String::new() };
        self.pending_documents = None;
        self.meta.documents = versions;
        self.meta.briefed = true;
        self.save_meta();
        brief
    }

    /// Compare with what the agent was told, not intermediate saves or connection attempts.
    fn updated(&mut self) -> String {
        let Some(current) = self.pending_documents.take() else { return String::new() };
        let previous = std::mem::replace(&mut self.meta.documents, current);
        let reads: Vec<_> = self.meta.documents.iter()
            .filter(|(id, version)| previous.get(*id).is_some_and(|old| old != *version))
            .map(|(id, _)| id.as_str()).collect();
        let head = if reads.is_empty() { String::new() } else { format!("{} {UPDATED}\n\n", reads.join(", ")) };
        self.save_meta();
        head
    }

    /// What a letter starts with: one line with its kind and the seat it names under its letter's
    /// label. Prompts that are not letters start with nothing.
    fn frame(&self, origin: &Origin) -> String {
        match (origin.label(), origin.from()) {
            (Some(label), Some(from)) => format!("[{LETTER} {}] {label}: {}\n", origin.kind(), origin.reply_to().as_deref().unwrap_or(from)),
            _ => String::new(),
        }
    }

    /// Hands queued prompts back to the composer.
    fn unsend(&mut self) {
        if !self.queue.is_empty() {
            let prompts = self.queue.drain(..).map(|p| Waiting { text: p.text, origin: p.origin }).collect();
            self.unsent = Unsent { seq: self.unsent.seq + 1, prompts };
        }
    }

    /// Saves the turn in progress, at most once a second while it grows.
    fn keep_pending(&mut self, force: bool) {
        if self.replay != Replay::Off || !force && self.pending_at.is_some_and(|at| at.elapsed() < PENDING_EVERY) {
            return;
        }
        if let (Some(live), Some(saved)) = (&self.history.live, &self.saved) {
            let result = saved.pending(live);
            self.pending_at = Some(Instant::now());
            self.saving(result);
        }
    }

    /// Freezes the turn a prompt opened when its answer ends. True when the agent is gone.
    fn finish(&mut self, result: Result<TurnEnd, Problem>, took_ms: u64) -> bool {
        let (stop, usage) = match &result {
            Ok(end) => (Some(end.stop), end.usage),
            Err(AgentError::Ended) => {
                self.state = State::Ended;
                (None, None)
            }
            Err(e) => {
                self.error = Some(e.clone());
                (None, None)
            }
        };
        let answered_ms = now_ms();
        if let Some(turn) = self.history.freeze(Some(AgentEntry::End {
            stop,
            usage,
            took_ms: Some(took_ms),
            at_ms: Some(answered_ms),
        })) {
            let max = loom_policy::store().current().chat.history_lines as usize;
            let evicted = self.history.evict(max);
            if let Some(saved) = &mut self.saved {
                let mut result = saved.append(&turn);
                if evicted && result.is_ok() {
                    result = saved.compact(self.history.turns.iter().map(|t| &**t));
                }
                self.saving(result);
            }
        }
        self.metrics.last = usage.or(self.metrics.last);
        self.metrics.answered_ms = Some(answered_ms);
        self.metrics.took_ms = Some(took_ms);
        if self.meta.context != self.metrics.context { self.save_meta(); }
        self.permissions.clear();
        self.pending_at = None;
        if self.state == State::Ended {
            self.unsend();
            return true;
        }
        self.state = State::Idle;
        false
    }

    fn status(&self) -> Status {
        Status {
            agent: self.meta.agent.clone(),
            account: self.meta.account,
            directory: self.meta.directory.clone(),
            state: self.state,
            dormant: self.state == State::Idle && self.handle.is_none(),
            error: self.error.clone(),
            capabilities: self.capabilities,
            resumed: self.resumed,
            scheduled_at: self.scheduled_at,
            title: self.meta.title.clone(),
            options: self.options.clone(),
            commands: self.commands.clone(),
            permissions: self.permissions.clone(),
            questions: self.meta.questions.clone(),
            workers: Vec::new(),
            role: self.meta.seat.as_ref().map(|s| s.role.clone()).or_else(|| self.meta.membership.as_ref().map(|m| m.role.clone())),
            address: self.meta.seat.as_ref().map(|s| s.address.clone()).or_else(|| self.meta.membership.as_ref().map(|m| m.address.clone())),
            queued: self.queue.iter().map(|p| Waiting { text: p.text.clone(), origin: p.origin.clone() }).collect(),
            unsent: self.unsent.clone(),
            metrics: self.metrics.clone(),
        }
    }
}

impl<H: AgentHandle<Text = String, Directory = Path>> Shared<H> {
    fn new<R: AgentRuntime<Handle = H>>(tab: &str, sessions: &Sessions<R>, inner: Inner<H>) -> Arc<Self> {
        let ties = Ties {
            wake: sessions.wake.clone(),
            hear: sessions.hear.clone(),
            rt: sessions.rt.clone(),
            cache: sessions.cache.clone(),
            agents_changed: sessions.agents_changed.clone(),
            tabs: Arc::downgrade(&sessions.tabs),
            destinations: sessions.destinations.clone(),
            groups: sessions.groups.clone(),
            root: sessions.root.clone(),
            places: sessions.places.clone(),
            reset_of: sessions.reset_of.clone(),
        };
        Self::tied(tab, ties, inner)
    }

    /// A session in `tab` tied to what this one is.
    fn sibling(&self, tab: &str, meta: Meta, history: History) -> Arc<Self> {
        Self::tied(tab, self.ties.clone(), Inner::new(meta, history, None))
    }

    fn tied(tab: &str, ties: Ties<H>, mut inner: Inner<H>) -> Arc<Self> {
        let workers_dirty = inner.meta.seat.as_ref().filter(|s| s.is_root(tab)).map(|_| Mutex::new(true));
        let first = Published {
            versions: Vec::new(),
            epoch: inner.history.epoch,
            turns: inner.history.turns.clone(),
            next_id: inner.history.next_id,
            seq: 1,
            live: None,
            status: Arc::new(inner.status()),
            base: None,
        };
        // A new tab's session starts saving at once; a restored one gets the files it came from.
        inner.saved.get_or_insert_with(|| Saved::new(AppData(ties.root.clone()).session_dir(tab)));
        Arc::new(Shared {
            tab: tab.to_owned(),
            inner: Mutex::new(inner),
            store: ChatStore::new(first),
            ready: Notify::new(),
            initialized: Notify::new(),
            flushing: AtomicBool::new(false),
            workers_dirty,
            ties,
        })
    }

    fn lock(&self) -> MutexGuard<'_, Inner<H>> {
        lock(&self.inner)
    }

    /// Runs `step` for worker `generation`, unless the session moved on or closed.
    fn with<T>(&self, generation: u64, step: impl FnOnce(&mut Inner<H>) -> T) -> Option<T> {
        let mut inner = self.lock();
        (!inner.closed && inner.generation == generation).then(|| step(&mut inner))
    }

    fn prepare(&self) {
        let mut inner = self.lock();
        if !inner.closed && inner.state == State::Idle {
            if inner.handle.is_none() { inner.state = State::Starting; }
            self.ready.notify_one();
        }
    }

    /// Schedules a publish and a wake, at most one per `FLUSH`.
    fn changed(self: &Arc<Self>) {
        self.initialized.notify_waiters();
        if self.flushing.swap(true, Ordering::AcqRel) {
            return;
        }
        let shared = self.clone();
        self.ties.rt.spawn(async move {
            tokio::time::sleep(FLUSH).await;
            shared.flushing.store(false, Ordering::Release);
            let (change, asks_changed) = shared.publish();
            (shared.ties.wake)(&shared.tab, change);
            if asks_changed {
                shared.tell_root();
            }
        });
    }

    /// A worker seat's root publishes again, to show what this seat waits on (or no longer does).
    fn tell_root(&self) {
        let Some(group) = self.lock().meta.seat.as_ref().filter(|s| !s.is_root(&self.tab)).map(|s| s.group.clone()) else { return };
        let root = self.ties.tabs.upgrade().and_then(|tabs| lock(&tabs).get(&group).cloned());
        if let Some(root) = root {
            root.workers_changed();
        }
    }

    fn workers_changed(self: &Arc<Self>) {
        if let Some(dirty) = &self.workers_dirty {
            *lock(dirty) = true;
            self.changed();
        }
    }

    /// When this session is its group's root: the worker seats waiting on the user. Each session
    /// is locked on its own, never inside this one's lock.
    fn workers_waiting(&self) -> Vec<SeatAsks> {
        let Some(tabs) = self.ties.tabs.upgrade() else { return Vec::new() };
        let Some(groups) = self.ties.groups.get() else { return Vec::new() };
        let mut waiting: Vec<_> = groups.members(&self.tab).into_iter().filter_map(|(tab, seat)| {
            if seat.is_root(&tab) { return None; }
            let local = lock(&tabs).get(&tab).map(|s| s.store.status());
            let status = subscription::worker_status(local.as_deref(), &self.ties.destinations, &tab, &seat)?;
            status.activity.waiting.then(|| SeatAsks {
                tab, role: seat.role, address: seat.address,
                permissions: status.permissions, questions: status.questions,
            })
        }).collect();
        // In address order, so the list keeps its order from one publish to the next.
        waiting.sort_by(|a, b| a.address.cmp(&b.address));
        waiting
    }

    /// Publishes under the session's lock, so snapshots go out in the order they were taken. Also
    /// says whether what it waits on the user for changed since the last publish.
    fn publish(&self) -> (Change, bool) {
        // Serialize root snapshots before collecting members, without holding the session lock.
        let mut dirty = self.workers_dirty.as_ref().map(lock);
        let workers = match dirty.as_deref_mut() {
            Some(flag) if *flag => {
                *flag = false;
                self.workers_waiting()
            }
            Some(_) => self.store.status().workers.clone(),
            None => Vec::new(),
        };
        let mut inner = self.lock();
        inner.seq += 1;
        let mut status = inner.status();
        status.options = self.ties.cache.known(&status.agent, &status.options);
        status.workers = workers;
        let now = Activity::of(&status);
        let activity = (inner.published_activity.replace(now) != Some(now)).then_some(now);
        let asks = (status.permissions.iter().map(|p| p.request).collect(), status.questions.iter().map(|q| q.id.clone()).collect());
        let asks_changed = inner.published_asks != asks;
        inner.published_asks = asks;
        let change = Change { identity: std::mem::take(&mut inner.identity_changed), activity };
        let update = inner.assignment.is_some() && (asks_changed || activity.is_some() || {
            let previous = self.store.status();
            previous.state != status.state || previous.dormant != status.dormant || previous.queued.len() != status.queued.len()
        });
        let status = Arc::new(status);
        let seq = inner.seq;
        self.store.publish(Published {
            versions: inner.history.versions(seq),
            epoch: inner.history.epoch,
            turns: inner.history.turns.clone(),
            next_id: inner.history.next_id,
            seq: inner.seq,
            live: None,
            status: status.clone(),
            base: None,
        }, inner.history.live.as_ref());
        if let Some(a) = &inner.assignment && (a.following || change.identity || update) {
            let agent = change.identity.then(|| (inner.meta.agent.clone(), inner.meta.title.clone()));
            a.notify(runtime_link::Request::Changed(change, agent, update.then(|| subscription::WorkerStatus::of(&status))));
        }
        (change, asks_changed)
    }

    /// The worker could not go on: the session ends with why.
    fn stop(self: &Arc<Self>, generation: u64, error: Problem) {
        self.with(generation, |inner| {
            inner.state = State::Ended;
            inner.error = (error != AgentError::Ended).then_some(error);
            inner.handle = None;
            inner.unsend();
        });
        self.changed();
        self.report_stop(None);
    }

    /// Queues a prompt; it goes out when the ones before it are answered. The user's own prompt
    /// sets aside a scheduled retry and the error it was for; another seat's does not.
    fn take(self: &Arc<Self>, prompt: Prompt) -> Result<(), &'static str> {
        self.push(prompt, None).map(|_| ())
    }

    fn push(self: &Arc<Self>, prompt: Prompt, binding: Option<u64>) -> Result<usize, &'static str> {
        let queued = {
            let mut inner = self.lock();
            if inner.closed || inner.state == State::Ended || (binding.is_some() && inner.meta.binding != binding) {
                return Err("ENDED");
            }
            if inner.queue.len() >= MAX_QUEUE {
                return Err("BUSY");
            }
            if prompt.origin.by_user() {
                if let Some(task) = inner.retry_task.take() {
                    task.abort();
                }
                inner.scheduled_at = None;
                inner.error = None;
            }
            inner.queue.push_back(prompt);
            inner.queue.len()
        };
        self.ready.notify_one();
        self.changed();
        Ok(queued)
    }

    /// Once per stop (its turn failed, or its agent ended): a usage limit with its reset time is
    /// heard as [`SessionFact::Limited`], and a worker seat tells its group's root at once. A
    /// closed tab tells no one; a root and a seatless session tell no root.
    fn report_stop(self: &Arc<Self>, relay_refused: Option<&str>) {
        let (fact, notice) = {
            let mut inner = self.lock();
            if inner.closed || inner.reported {
                return;
            }
            let why = match (&inner.error, inner.state) {
                // The agent's process ended, with what it said as it went.
                (Some(AgentError::Failed(message)), State::Ended) => format!("its agent ended: {message}"),
                (None, State::Ended) => "its agent ended".to_owned(),
                (Some(error), _) => talk::why_stopped(error),
                _ => return,
            };
            inner.reported = true;
            // The relay that did not run, in its refusal's words.
            let why = match relay_refused.and_then(|code| XHANA_ERRORS.iter().find(|(c, _)| *c == code)) {
                Some((code, said)) => format!("{why}. {}", said.replace("{detail}", &refusal_detail(code).unwrap_or_default())),
                None => why,
            };
            let fact = match &inner.error {
                Some(AgentError::RateLimited { resets_at: Some(at), .. }) => Some(SessionFact::Limited { resets_at: *at }),
                _ => None,
            };
            if let Some(a) = &inner.assignment {
                a.notify(runtime_link::Request::Stopped(why.clone()));
            }
            let notice = inner.meta.seat.clone().filter(|seat| !seat.is_root(&self.tab))
                .map(|seat| (seat.group, seat.address, why));
            (fact, notice)
        };
        if let Some(fact) = fact {
            (self.ties.hear)(&self.tab, fact);
        }
        let Some((root, address, why)) = notice else { return };
        let root = self.ties.tabs.upgrade().and_then(|tabs| lock(&tabs).get(&root).cloned());
        if let Some(root) = root {
            root.worker_stopped(address, why);
        }
    }

    fn worker_stopped(self: &Arc<Self>, address: String, why: String) {
        let _ = self.take(Prompt {
            text: format!("{address} stopped: {why}"), files: Vec::new(),
            origin: Origin::Notice { from: address },
        });
    }

    fn update(self: &Arc<Self>, generation: u64, update: AgentUpdate<'_>) {
        let mut waiting = false;
        let mut refused = None;
        let applied = self.with(generation, |inner| {
            let conversation = inner.replay != Replay::Skip;
            match update {
                AgentUpdate::Chunk { speaker, message, content } if conversation => {
                    inner.history.chunk(speaker, message, content);
                    inner.keep_pending(false);
                }
                AgentUpdate::Tool { id, fields, .. } if conversation => {
                    let seat = inner.meta.seat.as_ref();
                    let reads = inner.reads.get_or_insert_with(|| match &inner.assignment {
                        Some(a) => talk::Reads { docs: a.versions.keys().cloned().collect(), messages: None },
                        None => talk::reads(&self.ties.groups, seat, &self.tab),
                    });
                    let (workspace, resolver) = (&inner.meta.directory, &inner.resolver);
                    inner.history.tool(id, fields, |call| resolver.resolve(call, workspace, reads.messages.as_deref(), &reads.docs));
                    inner.keep_pending(false);
                }
                AgentUpdate::Plan(entries) if conversation => {
                    inner.history.plan(entries);
                    inner.keep_pending(false);
                }
                AgentUpdate::Chunk { .. } | AgentUpdate::Tool { .. } | AgentUpdate::Plan(_) => {}
                AgentUpdate::Usage { used, size, cost } => {
                    inner.metrics.context = Some((used, size));
                    if let Some(cost) = cost {
                        inner.metrics.cost = Some((cost.amount, cost.currency.to_owned()));
                    }
                }
                AgentUpdate::Options(options) => {
                    inner.options = options.iter().map(OptionInfo::from).collect();
                    self.ties.cache.note(&inner.meta.agent, &inner.options);
                }
                AgentUpdate::Commands(commands) => {
                    inner.commands = commands.iter().map(|c| CommandInfo {
                        name: c.name.into(),
                        description: c.description.into(),
                        hint: c.hint.map(Into::into),
                    }).collect();
                    let compacts = commands.iter().any(|c| c.name == talk::COMPACT);
                    if inner.meta.compacts != compacts {
                        inner.meta.compacts = compacts;
                        inner.save_meta();
                    }
                }
                AgentUpdate::Title(title) => {
                    let title = title.trim();
                    if inner.meta.title.as_deref().unwrap_or_default() != title {
                        inner.meta.title = (!title.is_empty()).then(|| title.to_owned());
                        inner.identity_changed = true;
                        inner.save_meta();
                    }
                }
                AgentUpdate::Permission { request, tool, choices } => {
                    let tool: serde_json::Value = serde_json::from_str(tool).unwrap_or_default();
                    // The app's own roles read what nobody vouched for: whatever does more is
                    // refused here, so nothing they read can bring the user to allow it.
                    if inner.meta.seat.as_ref().is_some_and(Seat::is_builtin) {
                        let told = tool["toolCallId"].as_str().and_then(|id| inner.history.call(id));
                        if !only_reads(if tool["kind"].is_string() { Some(&tool) } else { told }) {
                            let no = choices.iter().find(|c| c.kind == PermissionKind::RejectOnce).map(|c| c.id.to_owned());
                            refused = inner.handle.clone().map(|handle| (handle, request, no));
                            return false;
                        }
                    }
                    inner.permissions.push(PermissionAsk {
                        request,
                        tool,
                        choices: choices.iter().map(|c| PermissionChoiceInfo { id: c.id.into(), name: c.name.into(), kind: c.kind }).collect(),
                    });
                    if inner.state == State::Running {
                        inner.state = State::AwaitingPermission;
                        waiting = true;
                    }
                }
                AgentUpdate::Ended { error } => {
                    inner.state = State::Ended;
                    if let Some(error) = error {
                        inner.error = Some(AgentError::Failed(error.to_owned()));
                    }
                    inner.handle = None;
                    inner.permissions.clear();
                    inner.unsend();
                }
            }
            matches!(update, AgentUpdate::Ended { .. })
        });
        if let Some((handle, request, no)) = refused {
            handle.answer(request, no.as_deref());
        }
        if let Some(ended) = applied {
            self.changed();
            if ended {
                self.ready.notify_one();
                self.report_stop(None);
            }
            if waiting {
                (self.ties.hear)(&self.tab, SessionFact::WaitingOnUser);
            }
        }
    }
}

/// Forwards one connection's updates to its session, while the session is there.
struct Sink<H> {
    shared: Weak<Shared<H>>,
    generation: u64,
}

impl<H: AgentHandle<Text = String, Directory = Path>> AgentSink for Sink<H> {
    fn update(&self, update: AgentUpdate<'_>) {
        if let Some(shared) = self.shared.upgrade() {
            shared.update(self.generation, update);
        }
    }
}

/// The settings an agent last reported on a connection made only to ask for them.
#[derive(Clone, Default)]
struct Seen(Arc<Mutex<Vec<OptionInfo>>>);

impl Seen {
    fn options(&self) -> Vec<OptionInfo> {
        lock(&self.0).clone()
    }
}

impl AgentSink for Seen {
    fn update(&self, update: AgentUpdate<'_>) {
        if let AgentUpdate::Options(options) = update {
            *lock(&self.0) = options.iter().map(OptionInfo::from).collect();
        }
    }
}

async fn probe_one<R>(runtime: Arc<R>, cache: Arc<Cache>, agent: String, directory: PathBuf) -> bool
where
    R: AgentRuntime<Text = String, Directory = Path>,
{
    let seen = Seen::default();
    let trouble = |e: Problem| match e {
        AgentError::SignedOut(_) => Trouble::SignedOut,
        _ => Trouble::Failed,
    };
    let (handle, caps) = match tokio::time::timeout(CONNECT_WITHIN, runtime.connect(&agent, None, None, seen.clone())).await {
        Ok(Ok(connected)) => connected,
        // Not installed: nothing was asked.
        Ok(Err(AgentError::Missing)) => return cache.fared(&agent, None),
        Ok(Err(e)) => return cache.fared(&agent, Some(trouble(e))),
        Err(_) => return cache.fared(&agent, Some(Trouble::Failed)),
    };
    let news = cache.connected(&agent, &caps);
    let opened = if caps.session_options {
        tokio::time::timeout(SESSION_WITHIN, handle.session_options(&directory)).await.map(|asked| asked.map(|_| None))
    } else {
        tokio::time::timeout(SESSION_WITHIN, handle.new_session(&directory, None)).await.map(|made| made.map(Some))
    };
    if let Ok(Ok(Some(session_id))) = &opened && caps.delete_session {
        let _ = tokio::time::timeout(Duration::from_secs(5), handle.delete_session(session_id)).await;
    }
    drop(handle);
    let trouble = match opened {
        Ok(Ok(_)) => None,
        Ok(Err(e)) => Some(trouble(e)),
        Err(_) => Some(Trouble::Failed),
    };
    let news = cache.fared(&agent, trouble) || news;
    let options = seen.options();
    if options.is_empty() {
        return news;
    }
    cache.list(&agent, options);
    true
}

/// Where a relayed session goes on (`agents.relaySession`).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Continuation {
    /// In its own tab: the tab's next agent session is on the other account.
    Here,
    /// In a new tab beside it, the old tab left as it stopped, its agent session still its own.
    Beside,
}

impl Continuation {
    fn chosen() -> Self {
        if loom_policy::store().relay_session() == loom_policy::RELAY_NEW { Continuation::Beside } else { Continuation::Here }
    }
}

/// Opens a new tab beside `shared`'s that goes on with its conversation: a new agent session where
/// `hop` goes, given its last `turns` turns, woken to go on. `shared` stays as it stopped. False
/// when the sidebar has no room for the tab.
fn fork<R>(runtime: &Arc<R>, shared: &Arc<Shared<R::Handle>>, hop: &Hop, turns: u32) -> bool
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    let Some(places) = lock(&shared.ties.places).clone() else { return false };
    let Some(tabs) = shared.ties.tabs.upgrade() else { return false };
    let Ok(tab) = places.new_tab(&shared.tab) else { return false };
    let (meta, turns) = {
        let mut inner = shared.lock();
        inner.save_meta();
        let settings = hop.settings_from(&inner.meta, &inner.options);
        let meta = Meta { agent: hop.agent.clone(), account: hop.n, settings, relay: None, session: None, epoch: 0, briefed: false, system_brief: false, handoff: turns, questions: Vec::new(), asked: 0, context: None, compacts: false, ..inner.meta.clone() };
        (meta, inner.history.turns.iter().map(|t| (**t).clone()).collect::<Vec<_>>())
    };
    let opening = Opening::Resume(None, meta.settings.clone());
    let agent = meta.agent.clone();
    let next = shared.sibling(&tab, meta, History::restore(0, turns));
    let generation = {
        let mut guard = next.lock();
        let inner = &mut *guard;
        if let Some(saved) = &mut inner.saved {
            let result = saved.rewrite(inner.history.turns.iter().map(|t| &**t)).and_then(|()| saved.meta(&inner.meta));
            inner.saving(result);
        }
        inner.options = shared.ties.cache.of(&agent);
        inner.queue.push_back(Prompt { text: WAKE.to_owned(), files: Vec::new(), origin: Origin::Resume });
        inner.generation
    };
    lock(&tabs).insert(tab, next.clone());
    spawn(runtime, &next, generation, opening);
    true
}

/// Starts worker `generation` of a tab's session, opening as `opening` says, unless the session
/// moved on or closed meanwhile. One for every start, a tab a worker opens included.
fn spawn<R>(runtime: &Arc<R>, shared: &Arc<Shared<R::Handle>>, generation: u64, opening: Opening)
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    let worker = shared.ties.rt.spawn(drive(runtime.clone(), shared.clone(), generation, opening));
    let mut inner = shared.lock();
    if inner.generation == generation && !inner.closed {
        inner.worker = Some(worker);
    } else {
        worker.abort();
    }
    drop(inner);
    shared.changed();
}

/// A session's worker: connects, opens the session, then sends queued prompts one at a time.
async fn drive<R>(runtime: Arc<R>, shared: Arc<Shared<R::Handle>>, generation: u64, opening: Opening)
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    let mut next = Some((generation, opening));
    // An account stopped at its usage limit hands the session to the one it goes on with: this
    // worker opens it there.
    while let Some((generation, opening)) = next {
        let opening = if matches!(opening, Opening::Deferred) {
            loop {
                let Some(pending) = shared.with(generation, |i| {
                    if i.state == State::Idle && i.queue.is_empty() { return None; }
                    i.state = State::Starting;
                    Some(Opening::Resume(i.meta.session.clone(), i.meta.settings.clone()))
                }) else { return };
                if let Some(opening) = pending { break opening; }
                shared.ready.notified().await;
            }
        } else { opening };
        next = work(runtime.clone(), shared.clone(), generation, opening).await;
    }
}

/// One agent session of a tab's: connected, opened, then its prompts one at a time. What to open
/// next when it handed the conversation to another account.
async fn work<R>(runtime: Arc<R>, shared: Arc<Shared<R::Handle>>, generation: u64, opening: Opening) -> Option<(u64, Opening)>
where
    R: AgentRuntime<Text = String, Directory = Path> + Send + Sync + 'static,
{
    let (agent, account, directory) = shared.with(generation, |i| (i.meta.agent.clone(), i.meta.account, i.meta.directory.clone()))?;
    let sink = Sink { shared: Arc::downgrade(&shared), generation };
    // A seated session's agent gets a credential of its own, good while this worker runs.
    let caller = shared.with(generation, |i| {
        i.caller = (i.assignment.is_some() || i.meta.seat.as_ref().is_some_and(|seat| !seat.is_builtin()))
            .then(talk::credential).flatten();
        i.caller.clone()
    }).flatten();
    // An account removed since the session opened is not swapped for the agent's own.
    let home = match account_home(&shared.ties.root, &agent, account) {
        Ok(home) => home,
        Err(code) => { shared.stop(generation, AgentError::Failed(code.to_owned())); return None; }
    };
    let (handle, capabilities) = match runtime.connect(&agent, caller.as_deref(), home.as_deref(), sink).await {
        Ok(connected) => connected,
        Err(error) => { shared.stop(generation, error); return None; }
    };
    if shared.ties.cache.connected(&agent, &capabilities) {
        let changed = lock(&shared.ties.agents_changed).clone();
        if let Some(changed) = changed {
            changed();
        }
    }
    let handle = Arc::new(handle);
    shared.with(generation, |i| {
        i.handle = Some(handle.clone());
        i.capabilities = Some(capabilities);
    })?;
    shared.changed();

    let (instructions, in_history) = shared.with(generation, |i| {
        let in_history = i.meta.briefed && !i.meta.system_brief;
        let setup = (capabilities.system_prompt || i.meta.briefed)
            .then(|| i.instructions(&shared.ties.groups, &shared.tab)).flatten();
        let text = setup.and_then(|(brief, versions)| {
            if i.meta.briefed {
                i.sync_documents(versions);
            } else {
                i.meta.documents = versions;
                i.pending_documents = None;
            }
            (capabilities.system_prompt && !brief.trim().is_empty()).then_some(brief)
        });
        (text, in_history)
    })?;
    let system = instructions.as_deref();
    let (settings, opened, fresh) = match opening {
        Opening::Deferred => unreachable!(),
        Opening::Resume(Some(id), settings) if capabilities.load_session => {
            shared.with(generation, |i| i.replay = if i.history.turns.is_empty() { Replay::Seed } else { Replay::Skip });
            let loaded = handle.load_session(&id, &directory, if in_history { None } else { system }).await;
            shared.with(generation, |i| {
                if i.replay == Replay::Seed {
                    i.history.freeze(None);
                    if let Some(saved) = &mut i.saved {
                        let result = saved.rewrite(i.history.turns.iter().map(|t| &**t));
                        i.saving(result);
                    }
                }
                i.replay = Replay::Off;
                i.resumed = Some(loaded.is_ok());
            });
            let fresh = loaded.is_err();
            let opened = match loaded {
                Ok(()) => Ok(id),
                Err(AgentError::Ended) => Err(AgentError::Ended),
                // The agent no longer has it: a new session, the kept history still shown.
                Err(_) => handle.new_session(&directory, system).await,
            };
            (settings, opened, fresh)
        }
        Opening::Resume(_, settings) => {
            shared.with(generation, |i| i.resumed = Some(false));
            (settings, handle.new_session(&directory, system).await, true)
        }
        Opening::New(settings) => (settings, handle.new_session(&directory, system).await, true),
    };
    let session = match opened {
        Ok(session) => session,
        Err(error) => { shared.stop(generation, error); return None; }
    };
    shared.with(generation, |i| {
        // The kept conversation is not in the agent's new session: the user sees where it began.
        if i.resumed == Some(false) && !i.history.turns.is_empty() {
            let turn = i.history.mark_new_session();
            if let Some(saved) = &mut i.saved {
                let result = saved.append(&turn);
                i.saving(result);
            }
        }
        i.meta.session = valid_external_id(&session).then_some(session);
        if fresh || !in_history {
            i.meta.system_brief = system.is_some();
            i.meta.briefed = i.meta.system_brief;
        }
        i.save_meta();
    });
    drop(instructions);
    // The mode this agent's sessions open in, unless the session's own settings name one. Applied each
    // time a session opens and never kept in its meta, so a changed one reaches the next opening. The
    // app's own roles have one of theirs instead.
    let builtin = shared.with(generation, |i| i.meta.seat.as_ref().is_some_and(Seat::is_builtin))?;
    let set = runtime.providers::<Vec<u8>>().find(|p| p.key == agent).and_then(|p| p.mode);
    let opening_mode = shared.with(generation, |i| {
        let mode = i.options.iter().find(|o| o.category.as_deref() == Some(MODE))?;
        let named = settings.iter().any(|s| s.option == MODE || s.option == mode.id);
        let wanted = if builtin {
            ASKING_MODES.iter().find(|m| mode.choices.iter().any(|c| c.value == **m)).map(|m| (*m).to_owned())
        } else {
            set
        }.filter(|_| !named)?;
        (mode.current != OptionValue::Choice(wanted.clone())).then(|| (mode.id.clone(), wanted))
    }).flatten();
    if let Some((id, wanted)) = opening_mode
        && let Err(error) = handle.set_option(&id, ConfigValue::Choice(&wanted)).await
    {
        if builtin {
            shared.stop(generation, error);
            return None;
        }
        shared.with(generation, |i| i.error = Some(error));
    }
    for setting in settings {
        let id = shared.with(generation, |i| {
            i.options.iter().find(|o| o.id == setting.option || o.category.as_deref() == Some(setting.option.as_str())).map(|o| o.id.clone())
        }).flatten().unwrap_or(setting.option);
        match handle.set_option(&id, setting.value.view()).await {
            Ok(()) => shared.with(generation, |i| i.remember_setting(&id, setting.value)),
            Err(error) => shared.with(generation, |i| i.error = Some(error)),
        };
    }
    shared.with(generation, |i| i.state = State::Idle);
    shared.changed();

    loop {
        let next = shared.with(generation, |i| {
            if i.state == State::Ended {
                return None;
            }
            let prompt = i.queue.pop_front()?;
            // A new turn: if it stops too, that is news again.
            i.reported = false;
            i.history.begin(&prompt.text, &prompt.files, &prompt.origin);
            i.state = State::Running;
            i.metrics.sent_ms = Some(now_ms());
            i.keep_pending(true);
            // An agent's own command goes as written: nothing may come before its slash.
            let text = match prompt.origin {
                Origin::Command { .. } => prompt.text.clone(),
                _ => i.heads(&shared.ties.groups, &shared.tab, &prompt.origin) + &prompt.text,
            };
            Some((prompt, text))
        });
        let (prompt, text) = match next {
            None => return None,
            Some(Some(next)) => next,
            Some(None) => {
                if tokio::time::timeout(loom_policy::AGENT_IDLE_TIMEOUT, shared.ready.notified()).await.is_err() {
                    // Retire the sink before dropping the handle. A racing prompt either prevents
                    // sleep here or wakes this worker through the same queue.
                    let parked = shared.with(generation, |i| {
                        if i.state != State::Idle || !i.queue.is_empty() || Arc::strong_count(&handle) > 2 {
                            return None;
                        }
                        i.generation += 1;
                        i.handle = None;
                        i.caller = None;
                        if i.meta.context != i.metrics.context { i.save_meta(); }
                        Some((i.generation, Opening::Deferred))
                    })?;
                    if parked.is_some() {
                        shared.changed();
                        return parked;
                    }
                }
                continue;
            }
        };
        shared.changed();
        let names: Vec<&str> = prompt.files.iter().map(|f| Path::new(f).file_name().map_or(f.as_str(), |n| n.to_str().unwrap_or(f))).collect();
        let blocks: Vec<PromptBlock> = std::iter::once(PromptBlock::Text(&text))
            .chain(prompt.files.iter().zip(&names).map(|(path, name)| PromptBlock::File { path, name }))
            .collect();
        let started = Instant::now();
        let result = handle.prompt(&blocks).await;
        let took = started.elapsed().as_millis() as u64;
        let done = matches!(&result, Ok(end) if end.stop == StopReason::EndTurn);
        // The new agent session has the conversation once a turn that carried it is answered.
        if result.is_ok() {
            shared.with(generation, |i| if std::mem::take(&mut i.meta.handoff) > 0 { i.save_meta() });
        }
        let finished = shared.with(generation, |i| (i.finish(result, took), done.then(|| i.meta.seat.clone())));
        let ended = finished.as_ref().map(|(ended, _)| *ended);
        shared.changed();
        if let Some((false, Some(seat))) = finished {
            let role_notify = seat.map(|seat| talk::notifies(&shared.ties.groups, &seat));
            (shared.ties.hear)(&shared.tab, SessionFact::TurnDone { role_notify });
        }
        // At its usage limit, on to the account set for it, the conversation handed over: here, or
        // in a new tab beside this one, left as it stopped. A seat goes on here: its group talks to it.
        // A relay that cannot run stops it as with none, its root told why.
        // Whether the account it would go to is at its limit too: its usage read with no lock held.
        let target = shared.with(generation, |i| i.relay_target(&shared.ties).filter(|_| i.limited()).map(|(hop, _)| (hop.agent, hop.n))).flatten();
        let spent = match target {
            Some((agent, n)) => {
                let reset_of = shared.ties.reset_of.clone();
                tokio::task::spawn_blocking(move || at_limit(&reset_of, &agent, n)).await.unwrap_or(false)
            }
            None => false,
        };
        let due = shared.with(generation, |i| {
            i.due_relay(&shared.ties, spent).map(|due| due.map(|(hop, turns)| (hop, turns, i.meta.binding.is_none() && Continuation::chosen() == Continuation::Beside)))
        }).flatten();
        match due {
            Some(Ok((hop, turns, true))) if fork(&runtime, &shared, &hop, turns) => continue,
            // No room for a new tab: it goes on here all the same.
            Some(Ok((hop, turns, _))) => {
                let switched = shared.with(generation, |i| i.switch_to(&hop, turns, &shared.ties.cache));
                shared.changed();
                return switched;
            }
            Some(Err(code)) => shared.report_stop(Some(code)),
            None => shared.report_stop(None),
        }
        if ended != Some(false) {
            return None;
        }
    }
}

fn percent_decode_utf8(input: &str) -> Option<String> {
    if !input.contains('%') {
        return None;
    }
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hi = (bytes[i + 1] as char).to_digit(16)?;
            let lo = (bytes[i + 2] as char).to_digit(16)?;
            out.push(((hi << 4) | lo) as u8);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}
