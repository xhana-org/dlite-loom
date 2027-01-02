#![no_std]

/// What the user set of one agent in use (`acp.json`); None keeps the app's own. Owner: agent_session.
pub struct AgentSetup<'a, S, Env> {
    pub key: &'a str,
    /// False turns it off and keeps the rest. An agent with no setup is off too.
    pub enabled: bool,
    pub name: Option<&'a str>,
    pub command: Option<&'a str>,
    /// None keeps the base arguments. An empty slice removes them.
    pub args: Option<&'a [S]>,
    pub env: Env,
    /// The mode its sessions open in, a value of its own `mode` option. Empty: the one it starts in by itself.
    pub mode: Option<&'a str>,
}

/// Owner: file_watch. Paths are relative to the watched directory. None requests a rescan.
pub enum WatchScope { Directory, Tree }

pub trait FileWatch<P: ?Sized> {
    type Guard;
    type Error;
    fn watch(&self, dir: &P, scope: WatchScope, emit: impl Fn(Option<&P>) + Send + 'static)
        -> Result<Self::Guard, Self::Error>;
}

/// Whether `id` may name a preset's node within its section, and so a plugin, whose folder a node goes
/// by: lowercase letters, digits and `-`, starting with a letter, up to 64. Owner: `skill_bake`.
pub fn is_node_id(id: &str) -> bool {
    id.len() <= 64 && id.starts_with(|c: char| c.is_ascii_lowercase()) && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// How far something reaches. Owner: `workspace`; plugins say by it how many copies of a data file there are.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "lowercase"))]
pub enum Span {
    Session,
    Workspace,
    All,
}

/// What the path of a plugin's document starts with, its name after it; the plugin is written to by the same.
pub const PLUGINS: &str = "plugins.";

/// How a script ended: its exit code when it had one, and what it printed when it was given input.
pub struct ScriptEnd<S> {
    pub code: Option<i32>,
    pub out: S,
    pub err: S,
}

/// A place in a text: the line from 0 and the column in UTF-16 units from 0. Owner: code_nav.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Point {
    pub line: u32,
    pub column: u32,
}

/// What a symbol tag marks, by the capture in a language's `tags.scm` (`definition.*`, `reference.*`, and
/// `reference.implementation`). Owner: code_nav.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum TagRole {
    Definition,
    Reference,
    Implementation,
}

/// One symbol in a file: its role, the rest of its capture's name (`function`, `call`, …), its name, where the
/// name stands, and the last line (from 0) of what it marks: the whole declaration or implementation, the name's
/// own line for a reference.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Tag<T> {
    pub role: TagRole,
    pub kind: T,
    pub name: T,
    pub at: Point,
    pub end: u32,
}

/// What a file says about symbols: its tags, and what it imports as written (a path, a module, a namespace).
pub struct FileSymbols<Tags, Imports> {
    pub tags: Tags,
    pub imports: Imports,
}

/// A file's symbols by its language's adapter, every rule of it data the adapter holds. Owner: code_nav; a language
/// no adapter reads symbols of is simply absent.
pub trait CodeSyntax<P: ?Sized> {
    type Text;
    type Tags: IntoIterator<Item = Tag<Self::Text>>;
    type Imports: IntoIterator<Item = Self::Text>;
    type Names: IntoIterator<Item = Self::Text>;
    /// Whether symbols can be read from files at `path`, decided without loading a grammar.
    fn navigable(&self, path: &P) -> bool;
    /// The language family of files at `path`: files of one family can name each other's symbols (TypeScript and
    /// JavaScript). As its adapter gives it; a language of no family is one of its own.
    fn family(&self, path: &P) -> Option<Self::Text>;
    /// None when the file's language has no grammar that loads, or its text does not parse.
    fn symbols(&self, path: &P, text: &str) -> Option<FileSymbols<Self::Tags, Self::Imports>>;
    /// Where the local definition of the name at `at` is, by the language's scopes; None when it has none there.
    fn local_definition(&self, path: &P, text: &str, at: Point) -> Option<Point>;
    /// File names without extension that stand for their folder when it is imported; `*` for every file in it.
    fn index_names(&self, path: &P) -> Self::Names;
    /// Changes whenever the adapters do: symbols read under another generation are stale.
    fn generation(&self) -> u64;
}

/// The source files of a folder tree, as its ignore files leave them. Owner: code_nav.
pub trait SourceFiles<P: ?Sized> {
    type Text;
    type Paths: IntoIterator<Item = Self::Text>;
    /// Files under `root`, relative, with `/` between names.
    fn list(&self, root: &P) -> Self::Paths;
    /// A text file's content; None when it is missing, binary or too large.
    fn read(&self, path: &P) -> Option<Self::Text>;
}

/// Runs a plugin's script. Owner: plugins.
pub trait ScriptLaunch<P: ?Sized> {
    type Text;
    /// Dropping it ends the script and everything the script started.
    type Guard;
    /// Starts the command line `run` in the plugin's `folder` with `env` added to the app's own. With `input`, that is
    /// its stdin and what it prints is kept. `ended` hears once that it is over, also when the guard ended it.
    fn launch(&self, folder: &P, run: &str, env: &[(Self::Text, Self::Text)], input: Option<&str>, ended: impl FnOnce(ScriptEnd<Self::Text>) + Send + 'static)
        -> Result<Self::Guard, &'static str>;
}

/// What a plugin gets from a seat, as its script reads it: a request, or the answer to one of its own.
#[cfg_attr(feature = "serde", derive(serde::Serialize), serde(rename_all = "camelCase"))]
pub struct PluginLetter<S, F> {
    /// Where an answer goes, given back as it is; none when this is an answer.
    pub reply_to: Option<S>,
    pub text: S,
    pub files: F,
}

/// Takes seats' letters to plugins. Owner: `agent_session`, which knows who may write to whom.
pub trait PluginDesk: Send + Sync {
    type Text;
    type Files;
    /// `PLUGIN_OFF` when nothing of the plugin's is there to take it, `BUSY` when too much waits.
    fn deliver(&self, plugin: &str, letter: PluginLetter<Self::Text, Self::Files>) -> Result<(), &'static str>;
    /// The session (its tab) a plugin's script writes to first.
    fn owner(&self, plugin: &str) -> Option<Self::Text>;
}

/// The preset key of the roles the app itself ships ([`SeatPresets`]). No user preset has it. Owner: `skill_bake`.
pub const BUILTIN: &str = "builtin";

/// The saved location of a role's workers. Owner: skill_bake.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ExecutionTarget<S> {
    pub runtime: S,
    pub workspace: S,
}

#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct RuntimeIdentity<S> {
    pub id: S,
    pub platform: S,
}

impl<S: AsRef<str>> RuntimeIdentity<S> {
    /// Whether it is written as every host writes its own. The other computer says it, and agents read it.
    pub fn is_plain(&self) -> bool {
        let (id, platform) = (self.id.as_ref(), self.platform.as_ref());
        id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit())
            && (1..=16).contains(&platform.len()) && platform.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
    }
}

#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct SessionRef<S> {
    pub runtime: RuntimeIdentity<S>,
    pub tab: S,
}

#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Membership<S> {
    pub owner: RuntimeIdentity<S>,
    pub group: S,
    pub seat: S,
    pub role: S,
    pub address: S,
}

/// A group seat and its execution generation. Owner: agent_group.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Seat<S> {
    pub preset: S,
    pub role: S,
    pub group: S,
    pub address: S,
    pub binding: u64,
    pub execution: SessionRef<S>,
}

impl<S: AsRef<str>> Seat<S> {
    pub fn is_root(&self, tab: &str) -> bool { self.group.as_ref() == tab }
    pub fn is_builtin(&self) -> bool { self.preset.as_ref() == BUILTIN }
}

#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Deserialize))]
pub struct Seating<S> {
    pub preset: S,
    pub role: S,
    pub group: S,
}

/// One end of a letter, resolved by the owner. The short address is only for display.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Correspondent<S> {
    Seat { tab: S, binding: u64 },
    Plugin(S),
}

/// The sender comes first. A response reverses both endpoints of its request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LetterRoute<S> {
    pub from: Correspondent<S>,
    pub to: Correspondent<S>,
}

/// One group's exchange budget for a pair of correspondents.
pub struct TurnLimit<S> {
    pub group: S,
    pub pair: [S; 2],
    pub limit: u8,
    pub each: bool,
}

/// Only the group owner resolves a seat to a role and its documents.
pub trait GroupSeats: Send + Sync {
    type Text;
    type Reply;
    fn expect(&self, route: &LetterRoute<Self::Text>, reply: Self::Reply) -> Result<Self::Text, &'static str>;
    fn answer(&self, ticket: &str, route: &LetterRoute<Self::Text>, said: Result<Self::Text, Self::Text>) -> bool;
    fn cancel_wait(&self, ticket: &str);
    fn cancel_waits_for(&self, tab: &str, binding: u64);
    fn begin_turn(&self, limit: &TurnLimit<Self::Text>) -> Result<u64, &'static str>;
    fn end_turn(&self, limit: &TurnLimit<Self::Text>, reservation: u64, sent: bool);
    fn reset_turns(&self, group: &str);
    type Members: IntoIterator<Item = (Self::Text, Seat<Self::Text>)>;
    type Links;
    fn links(&self, preset: &str, role: &str) -> Self::Links;
    type Docs;
    type Wiring;
    fn identity(&self) -> &RuntimeIdentity<Self::Text>;
    fn place(&self, tab: &str, seating: Option<Seating<Self::Text>>, execution: Option<SessionRef<Self::Text>>) -> Result<Option<Seat<Self::Text>>, &'static str>;
    fn assign(&self, tab: &str, seating: Option<Seating<Self::Text>>) -> Result<Option<Seat<Self::Text>>, &'static str> {
        self.place(tab, seating, None)
    }
    fn seat(&self, tab: &str) -> Option<Seat<Self::Text>>;
    fn members(&self, group: &str) -> Self::Members;
    fn remote_seats(&self) -> Self::Members;
    fn list(&self, tab: &str) -> Result<Self::Docs, &'static str>;
    fn read(&self, tab: &str, binding: u64, ids: &[Self::Text]) -> Result<Self::Text, (&'static str, Option<Self::Text>)>;
    type Versions;
    fn brief(&self, tab: &str, binding: u64) -> Option<(Self::Text, Self::Versions)>;
    fn wiring(&self, preset: &str) -> Option<Self::Wiring>;
}

/// Owner: git.
pub trait WorktreeFiles<P: ?Sized> {
    type Text;
    type Paths: IntoIterator<Item = Self::Text>;
    /// Empty input selects initially dirty paths.
    fn candidates(&self, root: &P, paths: &[Self::Text]) -> Result<Self::Paths, GitError<Self::Text>>;
    /// What git ignores among `paths` and the folders above them, a folder ending in `/`.
    /// Empty input selects the ignored folders there are now.
    fn ignored(&self, root: &P, paths: &[Self::Text]) -> Result<Self::Paths, GitError<Self::Text>>;
    fn image(&self, root: &P, path: &str, index: bool, limit: usize)
        -> Result<FileImage<Self::Text>, GitError<Self::Text>>;
}

#[derive(Clone, PartialEq, Eq)]
pub enum FileImage<T> {
    Missing,
    Text(T),
    Omitted,
}

/// Who may message whom among a preset's seated agents, from its save that passed ([`SeatPresets`]).
/// `Peers` maps each role key to the roles its seats may talk to, each with
/// how many times two worker seats may turn the exchange around before a user writes again.
/// A role always lists itself: seats of one role may talk to each other. `Roles` holds the role
/// keys whose seats notify the user when a turn ends (`notifyDone`). `Models` maps a role key to
/// the keys of the models checked for it (`agent/model/effort`, or `agent/model` for a model with no
/// effort), in the user's order; a key no agent offers any more stays as written. `Seats` lists the roles a new chat may take a
/// seat as, the entry's roles in order, by key. `messages` is the folder seats write
/// file messages in, when the preset names one. Owner: `skill_bake`.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Wiring<Peers, Roles, Models, Seats, Folder, Executions> {
    pub executions: Executions,
    pub peers: Peers,
    pub notify: Roles,
    pub models: Models,
    pub seats: Seats,
    pub messages: Option<Folder>,
}

/// The words at the head of what the host sends a seated agent. Owner: `agent_session`. The
/// brief itself is [`BRIEF`].
pub mod head {
    /// The command a seat reads its role's documents with; a document's id follows it.
    pub const READ: &str = "xhana read";
    /// Ends the head of a seat's next prompt after documents its role reads changed: `<id>, … changed.`
    pub const UPDATED: &str = "changed.";
    /// A letter's head is one line before its body: `[xhana <kind>] <label>: <name>`.
    pub const LETTER: &str = "xhana";
    /// The kind of the host's letter that a worker seat stopped.
    pub const NOTICE: &str = "notice";
    /// A request's label for the seat that asked: answers go there.
    pub const REPLY_TO: &str = "Reply to";
    /// The label for the seat a response or a notice comes from.
    pub const FROM: &str = "From";
    /// An answer's label for the questionnaire it answers.
    pub const QUESTION: &str = "Question";
    /// Heads a group root's prompt from the user after it sat an hour or more without answering,
    /// before what `xhana peers` would show it: `Over an hour since your last answer; xhana peers now:`.
    pub const PEERS_AFTER_IDLE: &str = "Over an hour since your last answer; xhana peers now";
    /// Heads the first prompt of a new agent session that goes on with a conversation another
    /// session had (its account was switched, in the same tab or a new one), before that
    /// conversation's last turns (`Last 5 of 20 turns:`).
    pub const HANDOFF: &str = "The following was in progress in another session and stopped there, usually at its usage limit. Trace the context of the work from it; where information is missing, work out the nature of the project and carry the work through to a complete result.";
}

/// Turnarounds two worker seats get when the graph sets none, and the most it may set.
pub const ROUND_TRIPS: u8 = 5;
pub const MAX_ROUND_TRIPS: u8 = 100;

/// Structured target of an ACP tool call, resolved once by `agent_session` from known OS roots.
/// Emits stable keys + parameters only; UI owns copy. `S` is a path or id, `L` a list of ids.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(tag = "scope", rename_all = "snake_case"))]
pub enum ToolTarget<S, L> {
    /// Documents of the seat's role, read with `xhana read <id>...`, in the order read.
    Doc { ids: L },
    /// An inter-agent message file in the message folder.
    Message { rel: S },
    /// Any other file or folder inside the session's workspace.
    WorkspacePath { rel: S },
}

pub trait Shell: Sized {
    type Reader;
    type Writer;
    /// How the implementation names a folder (a path on a desktop).
    type Directory: ?Sized;
    /// Opens `shell`, as the user names it (empty: the one the implementation picks by itself), at this
    /// size. It starts in `directory`, or wherever the implementation starts by default when it is None
    /// or cannot be used, with `env` added to its environment. Fails with `shell` when there is no such
    /// shell, `start` when it did not start.
    fn open(shell: &str, cols: u16, rows: u16, directory: Option<&Self::Directory>, env: &[(&str, &str)]) -> Result<(Self, Self::Reader, Self::Writer), &'static str>;
    fn resize(&self, cols: u16, rows: u16) -> bool;
    /// Short display name of the opened shell (e.g. "pwsh", "bash", "zsh").
    fn name(&self) -> &str {
        ""
    }
    /// Whether the program reading the terminal now hides what is typed, as a password prompt does:
    /// echo off with line input on (a line editor turns both off). None when the implementation cannot tell.
    fn hides_input(&self) -> Option<bool> {
        None
    }
}

/// An agent the app can start, as this computer has it now: its row in the runtime's table, what the
/// user's settings say of it, and the accounts kept here. Made afresh at each read, never kept, so
/// there is no copy to bring up to date. Owner: `agent_session`; every list of agents is this one.
#[derive(Clone, PartialEq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize))]
pub struct Provider<S, Numbers> {
    /// Stable key the settings, model keys and saved data use.
    pub key: S,
    /// Product name; a proper noun, so it is not translated.
    pub name: S,
    /// The app has nothing of its own on it: the user added it and can take it away.
    pub custom: bool,
    /// The line that installs it, whether that line updates one installed, and when the app last ran
    /// it to its end (Unix milliseconds).
    pub install: Option<&'static str>,
    pub updates: bool,
    pub updated: Option<i64>,
    /// Whether the user has it in use. What is off is offered nowhere and asked nothing; a session or a
    /// preset that names it goes on.
    pub on: bool,
    /// The mode its sessions open in (its permission mode). None: the one it starts in by itself.
    pub mode: Option<S>,
    /// Whether the adapter is installed on this host.
    pub installed: bool,
    /// The command line that signs in to an account of it. None: it has its own sign-in only.
    pub login: Option<S>,
    /// Its accounts by number, its own (0) first ([`Account`]).
    pub accounts: Numbers,
}

/// One sign-in of an agent: `n` 0 is the agent's own (its CLI's default folder, the environment as
/// it is), any other a folder of the app's own the agent is pointed at. Model keys and presets never
/// name one: an account is this computer's, picked when a seat opens. Its key is the agent's key
/// for 0, `<agent>:<n>` otherwise (`claude`, `claude:1`). Folders: `storage_io`; which agents can
/// have more than one, and how they are pointed at a folder: `acp_runtime`'s adapter table.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
pub struct Account<S> {
    pub agent: S,
    pub n: u8,
}

impl<'a> Account<&'a str> {
    /// `claude` or `claude:1`; a 0 written out (`claude:0`) is the agent's own too. Whether there is
    /// such an agent or account is not read here.
    pub fn from_key(key: &'a str) -> Option<Self> {
        let (agent, n) = match key.split_once(':') {
            None => (key, 0),
            Some((agent, n)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) => (agent, n.parse().ok()?),
            Some(_) => return None,
        };
        (!agent.is_empty()).then_some(Account { agent, n })
    }
}

impl<S: AsRef<str>> core::fmt::Display for Account<S> {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self.n {
            0 => f.write_str(self.agent.as_ref()),
            n => write!(f, "{}:{n}", self.agent.as_ref()),
        }
    }
}

/// One quota window: how much of it is used and when it resets (Unix seconds).
/// `label` names the window's span (`five_hour`, `seven_day`, or the agent's own word) and
/// `scope` the models it covers, when it covers only some.
#[derive(Clone, PartialEq, Debug)]
pub struct QuotaWindow<L> {
    pub label: L,
    pub scope: Option<L>,
    pub used_pct: f32,
    pub resets_at: Option<i64>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum QuotaError {
    /// No local sign-in for the agent.
    SignedOut,
    /// The local token is past its expiry; the agent itself refreshes it.
    Expired,
    /// The service refused the token or the request.
    Rejected,
    /// The call failed or the answer had no quota.
    Failed,
}

pub trait QuotaSource {
    type Label: AsRef<str>;
    type Windows: IntoIterator<Item = QuotaWindow<Self::Label>>;
    /// No window: the account has no quota to tell of (an API key's).
    fn fetch(&self, account: Account<&str>) -> Result<Self::Windows, QuotaError>;
    /// True when reading this agent's quota has a cost of its own (it refreshes the quota on the
    /// provider's side), so it is read only when the user asks.
    fn on_request(&self, _agent: &str) -> bool {
        false
    }
}

// The agent runtime: a coding agent run over the Agent Client Protocol (ACP). Owner: the
// agent_session module. A runtime carries what the agent says and does what it is asked; which
// session to open, what to send and how to answer are the module's. What only a view renders (a
// tool call's content, a plan, a non-text block) passes as the protocol's own JSON, unread here.

/// Why an agent call failed.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum AgentError<S> {
    /// No adapter for the agent: an unknown key, or its program is not installed.
    Missing,
    /// The agent needs the user to sign in first; its own message.
    SignedOut(S),
    /// The agent refused the request (a model it does not know, a value it does not offer); its own message.
    Refused(S),
    /// The agent's process is gone.
    Ended,
    /// Usage quota exhausted until `resets_at` (Unix seconds, when reported).
    RateLimited { resets_at: Option<i64>, window: Option<S> },
    /// Anything else, with its message.
    Failed(S),
}

/// What an agent said it can do when it connected.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(default))]
pub struct AgentCapabilities {
    /// Accepts additional system instructions when opening a session.
    pub system_prompt: bool,
    /// It can load a session it made before (`AgentHandle::load_session`).
    pub load_session: bool,
    /// It can delete a session (`AgentHandle::delete_session`).
    pub delete_session: bool,
    /// It can report session config options without creating a session (`AgentHandle::session_options`).
    pub session_options: bool,
    pub image: bool,
    /// It takes a file's content inside a prompt, not only its path.
    pub embedded_context: bool,
    /// It reports the usage of its account.
    pub quota: bool,
}

/// One block of a prompt.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PromptBlock<'a> {
    Text(&'a str),
    /// Base64 `data` of MIME type `mime`.
    Image { mime: &'a str, data: &'a str },
    /// A file by its absolute path, for the agent to read itself.
    File { path: &'a str, name: &'a str },
}

/// Why a turn ended.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum StopReason {
    EndTurn,
    MaxTokens,
    MaxTurnRequests,
    Refusal,
    Cancelled,
}

/// Tokens one turn used. `None`: the agent does not say.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct TurnUsage {
    pub total: u64,
    pub input: u64,
    pub output: u64,
    pub thought: Option<u64>,
    pub cached_read: Option<u64>,
    pub cached_write: Option<u64>,
}

/// How a prompt ended; `usage` when the agent reports it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct TurnEnd {
    pub stop: StopReason,
    pub usage: Option<TurnUsage>,
}

/// Who a streamed message piece is from. `User` comes only in a loaded session's replay.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Speaker {
    User,
    Agent,
    Thought,
}

/// A message piece: text, or another content block as the protocol's JSON.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Content<'a> {
    Text(&'a str),
    Other(&'a str),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ToolStatus {
    Pending,
    Running,
    Done,
    Failed,
}

/// A config option's value: one of its choices, or on/off.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ConfigValue<'a> {
    Choice(&'a str),
    Flag(bool),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct ConfigChoice<'a> {
    pub value: &'a str,
    pub name: &'a str,
    pub description: Option<&'a str>,
}

/// A session setting the agent offers. Its `id` differs between agents (one's `effort` is another's
/// `reasoning_effort`); `category` says what it is: `model`, `thought_level`, `mode`, `speed`,
/// `model_config`, or the agent's own word.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct ConfigOption<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub description: Option<&'a str>,
    pub category: Option<&'a str>,
    pub current: ConfigValue<'a>,
    /// Empty for an on/off option.
    pub choices: &'a [ConfigChoice<'a>],
}

/// A command the agent runs when a prompt starts with `/name` (its own commands and the user's skills).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct AgentCommand<'a> {
    pub name: &'a str,
    pub description: &'a str,
    /// What to type after the name, when it takes input.
    pub hint: Option<&'a str>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum PermissionKind {
    AllowOnce,
    AllowAlways,
    RejectOnce,
    RejectAlways,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct PermissionChoice<'a> {
    pub id: &'a str,
    pub name: &'a str,
    pub kind: PermissionKind,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Cost<'a> {
    pub amount: f64,
    pub currency: &'a str,
}

/// What an agent tells as it goes, in the order it tells it.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum AgentUpdate<'a> {
    /// A piece of a message; pieces of one message share `message` when the agent names it.
    Chunk { speaker: Speaker, message: Option<&'a str>, content: Content<'a> },
    /// A tool call began (`started`) or changed. `fields` is the protocol's tool call fields as JSON
    /// (title, kind, content, locations, raw input and output); a change carries only what changed.
    Tool { id: &'a str, started: bool, status: Option<ToolStatus>, fields: &'a str },
    /// The agent's whole plan, replacing the one before: the protocol's plan entries as JSON.
    Plan(&'a str),
    /// The context window holds `used` of `size` tokens; `cost` is the session's so far.
    Usage { used: u64, size: u64, cost: Option<Cost<'a>> },
    /// Every setting the session has now, with its current value.
    Options(&'a [ConfigOption<'a>]),
    Commands(&'a [AgentCommand<'a>]),
    Title(&'a str),
    /// The agent waits for an answer before it runs `tool` (the protocol's tool call JSON); answer
    /// it with `AgentHandle::answer`.
    Permission { request: u64, tool: &'a str, choices: &'a [PermissionChoice<'a>] },
    /// The agent's process ended, with its error if it failed. Nothing comes after it.
    Ended { error: Option<&'a str> },
}

/// Hears one connected agent's updates, in order. It must return quickly: the agent's messages
/// wait while it runs.
pub trait AgentSink: Send + Sync + 'static {
    fn update(&self, update: AgentUpdate<'_>);
}

/// Starts agents by key.
pub trait AgentRuntime {
    type Text: AsRef<str>;
    type Directory: ?Sized;
    type Handle: AgentHandle<Text = Self::Text, Directory = Self::Directory>;
    /// Starts the agent `key`'s adapter and connects to it. Every update goes
    /// to `sink` until the process ends. `caller`, when given, is what the agent's own commands
    /// present to the host to be known as this session; it reaches them and nothing else. `home`,
    /// when given, is the folder of the account the agent signs in with (none: its own); an agent
    /// that cannot be pointed at one is `Missing` then.
    fn connect<K: AgentSink>(&self, key: &str, caller: Option<&str>, home: Option<&Self::Directory>, sink: K)
        -> impl core::future::Future<Output = Result<(Self::Handle, AgentCapabilities), AgentError<Self::Text>>> + Send;
    /// Whether `key` names an agent it can start.
    fn knows(&self, key: &str) -> bool;
    /// Registered agents with empty accounts and no update timestamp.
    fn providers<N: Default>(&self) -> impl Iterator<Item = Provider<Self::Text, N>>;
    /// Supplies the shell variable for the account in `home`. False if accounts are unsupported.
    fn account_env<F: FnMut(&str, &str)>(&self, key: &str, home: &Self::Directory, each: F) -> bool;
}

/// Where the tabs `agent_session` opens sit (owner: `workspace`): a new worker tab under a group's
/// root agent tab, a new agent tab, and taking one away. `agent_session` asks; the
/// sidebar's layout answers.
pub trait TabPlaces: Send + Sync {
    type Text;
    type Folder;
    /// A new worker tab under `group`, and the folder its workspace works in (None:
    /// it has none). A code from [`XHANA_ERRORS`] when it cannot (`FULL`).
    fn place(&self, group: &str) -> Result<SeatPlace<Self::Text, Self::Folder>, &'static str>;
    /// An ordinary top-level session in an explicitly selected workspace on this runtime.
    fn execution(&self, workspace: &str, tab: &str) -> Result<SeatPlace<Self::Text, Self::Folder>, &'static str>;
    /// A new agent tab in the workspace `near` is in, as the sidebar's + adds one. `FULL` when it cannot.
    fn new_tab(&self, near: &str) -> Result<Self::Text, &'static str>;
    /// Takes worker tab `tab` away.
    fn remove(&self, tab: &str);
}

/// The folder a branch is worked on in, so a seat can open on its own branch, and the branch a
/// folder has checked out. Owner: `loom_git`.
pub trait BranchWorktrees: Send + Sync {
    type Text;
    type Folder;
    /// The branch checked out where `folder` is; None outside a repository or on a detached HEAD.
    fn branch_of(&self, folder: &Self::Folder) -> Option<Self::Text>;
    /// The worktree of the repository holding `folder` that has `branch` checked out: the one it
    /// is checked out in, else a new one beside the main worktree, from HEAD when the branch is new.
    fn worktree_for(&self, folder: &Self::Folder, branch: &str) -> Result<Self::Folder, GitError<Self::Text>>;
}

/// A placed seat: its tab, and the folder it works in.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct SeatPlace<T, F> {
    pub tab: T,
    pub folder: Option<F>,
}

/// Owner: skill_bake. All fields belong to one seat-visible preset snapshot.
pub struct RoleDocuments<T, V> {
    pub entry: Option<T>,
    pub role: T,
    pub versions: V,
}

/// What seats get from their workspace's preset, as its last save that passed the app's checks
/// (owner: `skill_bake`): what each role reads, and how its seats are wired. `agent_session` asks
/// when a seat opens, at `xhana read` and whenever it needs the wiring. Only what is attached to
/// a seat's role is there for it; nothing else is named.
pub trait SeatPresets: Send + Sync {
    type Text;
    /// The documents a seat reads, each by the path `xhana read` takes.
    type Docs;
    /// The preset's [`Wiring`].
    type Wiring;
    /// What the seat of role `role` in the preset of key `preset` on `tab` reads, the entry first. `UNAVAILABLE` when
    /// the preset has no save that passed, or no such role.
    fn list(&self, preset: &str, role: &str, tab: &str) -> Result<Self::Docs, &'static str>;
    /// Document `id` as the seat on `tab`, one of those, reads it. `UNAVAILABLE`, or `UNKNOWN_ID`
    /// when it is not theirs.
    fn read(&self, preset: &str, role: &str, tab: &str, id: &str) -> Result<Self::Text, &'static str>;
    type Versions;
    /// The initial instructions and readable document versions from one accepted bake.
    fn documents(&self, preset: &str, role: &str, tab: &str) -> Result<RoleDocuments<Self::Text, Self::Versions>, &'static str>;
    /// How seats of the preset of key `preset` are wired; `None` when it has no save that passed.
    fn wiring(&self, preset: &str) -> Option<Self::Wiring>;
}


/// What happened in an agent session, for whoever wires in to hear it (owner: `agent_session`).
/// A fact, not a command: the hearer decides what it means to it. Low-frequency (6-8); the
/// per-publish wake is a separate signal.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SessionFact {
    /// It stopped on a usage limit that resets at `resets_at` (Unix seconds).
    Limited { resets_at: i64 },
    /// A turn ended as the agent meant it to (`EndTurn`). `role_notify`: whether its seat's role
    /// has `notifyDone` (None: it has no seat).
    TurnDone { role_notify: Option<bool> },
    /// It began waiting on the user: a permission request or a question came up. Once per wait.
    WaitingOnUser,
}

/// One connected agent and its one session. Dropping it ends the agent's process.
pub trait AgentHandle: Send + Sync + 'static {
    type Text: AsRef<str>;
    type Directory: ?Sized;
    /// Opens a new session working in `directory` (absolute) and returns its id.
    /// Optional system instructions are appended only when advertised by the agent.
    fn new_session(&self, directory: &Self::Directory, system_prompt: Option<&str>)
        -> impl core::future::Future<Output = Result<Self::Text, AgentError<Self::Text>>> + Send;
    /// Opens session `id` made before. Its history replays as updates before this resolves.
    fn load_session(&self, id: &str, directory: &Self::Directory, system_prompt: Option<&str>)
        -> impl core::future::Future<Output = Result<(), AgentError<Self::Text>>> + Send;
    /// Deletes session `id` on the agent side (only when `AgentCapabilities::delete_session`).
    fn delete_session(&self, id: &str)
        -> impl core::future::Future<Output = Result<(), AgentError<Self::Text>>> + Send;
    /// Queries initial session options for `directory` without opening a session (only when `AgentCapabilities::session_options`).
    fn session_options(&self, directory: &Self::Directory)
        -> impl core::future::Future<Output = Result<(), AgentError<Self::Text>>> + Send;
    /// Sends a prompt to the open session; resolves when the agent's turn ends.
    fn prompt(&self, blocks: &[PromptBlock<'_>])
        -> impl core::future::Future<Output = Result<TurnEnd, AgentError<Self::Text>>> + Send;
    /// Stops the running turn (its prompt ends `Cancelled`) and declines every unanswered permission request.
    fn cancel(&self);
    /// Changes a setting; the session's settings after it come as an `Options` update.
    fn set_option(&self, id: &str, value: ConfigValue<'_>)
        -> impl core::future::Future<Output = Result<(), AgentError<Self::Text>>> + Send;
    /// Answers permission `request` with a choice's id, or declines it (`None`).
    fn answer(&self, request: u64, choice: Option<&str>);
}

// Remote access: who may call the host and how a loopback server is reached from the user's
// own devices. Owner: the remote_access module (devices and their scopes, the exposure state).

/// View reads. Manage also drives sessions and edits shared data.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum Scope {
    View,
    Manage,
}

/// Who a request comes from. `Local` is the desktop app on this computer, proven by a secret it
/// got over its own IPC; it is never granted for coming in over loopback alone.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Principal<Id> {
    /// Not signed in: may only pair.
    Anonymous,
    Device { id: Id, scope: Scope },
    Local,
    /// An agent session's own commands (`xhana`), proven by what its session handed its process:
    /// `tab` is the session. May only use [`Access::Agent`] commands.
    Agent { tab: Id, binding: u64 },
    /// A plugin's script, proven by what the app handed its process. It writes to seats with the same commands.
    Plugin { name: Id },
}

/// What a command or event needs from its caller.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Access {
    /// Anyone, signed in or not (pairing, versions).
    Public,
    /// A paired device with at least this scope, or the desktop app.
    Device(Scope),
    /// The desktop app only: remote access, devices, security settings.
    Local,
    /// An agent session talking to its peers (`xhana`).
    Agent,
}

impl<Id> Principal<Id> {
    pub fn allows(&self, access: Access) -> bool {
        match (self, access) {
            (Principal::Agent { .. } | Principal::Plugin { .. }, access) => access == Access::Agent,
            (_, Access::Public) | (Principal::Local, _) => true,
            (Principal::Device { scope, .. }, Access::Device(need)) => *scope >= need,
            _ => false,
        }
    }
}

/// Why a loopback port could not be made reachable from the user's devices.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum ExposeError<S> {
    /// The tool that does it is not installed.
    Missing,
    /// It is installed but not signed in or not running.
    Stopped,
    /// The private network has no HTTPS certificates for this computer.
    NoHttps,
    /// The HTTPS address already serves something else; the user's setup is left as it is.
    Taken,
    /// The address is open to the public internet; remote access refuses to run there.
    Public,
    /// The address no longer serves the port (the user turned it off, say). It is set up again only
    /// when remote access is turned on again.
    Gone,
    /// The private network has to allow this first; the text is the page where the user allows it.
    Consent(S),
    /// Anything else, with the tool's own message.
    Failed(S),
}

/// Makes a loopback port reachable over HTTPS from the user's own private network only (never
/// the public internet), without touching what the user set up for other addresses.
pub trait RemoteExposure {
    type Text: AsRef<str>;
    /// Exposes `port` and returns the host name it is reachable at, as a `Host` header names it:
    /// lowercase, no trailing dot (`pc.example.ts.net`). Calling it again for the same port keeps
    /// what is there.
    fn expose(&self, port: u16) -> Result<Self::Text, ExposeError<Self::Text>>;
    /// Removes only what `expose` set up for `port`.
    fn withdraw(&self, port: u16) -> Result<(), ExposeError<Self::Text>>;
    /// Reads and changes nothing: the host name while `port` is served as `expose` set it up.
    fn served(&self, port: u16) -> Result<Self::Text, ExposeError<Self::Text>>;
    /// The tool that exposes, as the user runs it in a terminal of their own.
    fn tool(&self) -> Self::Text;
}

/// What a notification is about: the code a device words it by (an agent's carries its own words).
/// Owner: `notice`.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum NoticeKind {
    Test,
    QuotaReset,
    TaskComplete,
    /// An agent began waiting on the user's answer.
    Waiting,
    /// An agent's own message (`xhana notify`).
    Agent,
}

/// Who wanted a notification, which decides what lets it through (`loom_policy::admits`): the
/// system on its own (`Ambient`: the kind's toggle and quiet hours hold), the user by asking for
/// it (`Asked`: it always goes), or an agent (`Agent`). Owner: `notice`.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum NoticeGrade {
    Ambient,
    Asked,
    Agent,
}

/// A browser's Web Push subscription, as the browser reported it: the push service URL and its
/// keys (unpadded base64url). Owner: `notice`.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct PushTarget<S> {
    pub endpoint: S,
    pub p256dh: S,
    pub auth: S,
}

/// How one push went.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PushSent {
    Delivered,
    /// The push service says the subscription is gone (unsubscribed or expired); drop it.
    Gone,
    /// The push service refused the signature (401, 403): the subscription was made for another
    /// VAPID key, or the token itself was refused (a clock far off). Only the owner knows which.
    Rejected,
    /// Never sent: the endpoint or its address is not one pushes may go to.
    Refused,
    /// Sent but not accepted, or the service could not be reached.
    Failed,
}

/// Sends Web Push messages (RFC 8291 encryption, RFC 8292 VAPID) to the browsers' push services,
/// and only to them. Owner: `notice`.
pub trait PushTransport {
    /// A new VAPID signing key (a P-256 private scalar).
    fn new_key(&self) -> Option<[u8; 32]>;
    /// The key's public half, as browsers subscribe with it (an uncompressed point).
    fn public_key(&self, key: &[u8; 32]) -> Option<[u8; 65]>;
    /// Whether `target` names a push service this transport sends to and keys it can encrypt for.
    fn accepts(&self, target: PushTarget<&str>) -> bool;
    /// Encrypts `payload` for `target` and sends it, signed with `key`. `subject` is the
    /// contact the push service may use (a URL), `ttl_s` how long the service may hold it.
    fn send(&self, key: &[u8; 32], subject: &str, target: PushTarget<&str>, payload: &[u8], ttl_s: u32)
        -> impl core::future::Future<Output = PushSent> + Send;
}

/// How well this computer guards its signing keys: in the operating system's own key store, or
/// in a file only this user may read (when the system has no store, as on a Linux without Secret
/// Service).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize), serde(rename_all = "lowercase"))]
pub enum KeyProtection {
    Os,
    File,
}

/// Keeps this computer's 32-byte signing keys by name, out of the app's plain data files. The
/// algorithms stay the protocols' own; only where the key rests changes. Each key's owner names
/// it and reads it once. Owners: `remote_access` (Easy Connect's Nostr key), `notice` (VAPID),
/// `known_desktops` (a link key and a sign-in key for each desktop this one reaches).
pub trait KeyStore {
    /// The key kept under `name`; `None` when none is kept yet.
    fn get(&self, name: &str) -> Result<Option<[u8; 32]>, &'static str>;
    fn set(&self, name: &str, key: &[u8; 32]) -> Result<(), &'static str>;
    /// Where keys live, once a key was first used in this run; `None` before that (the store is
    /// not touched until a key is needed).
    fn protection(&self) -> Option<KeyProtection>;
}

/// How a client reached the host.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reach<K> {
    /// Straight to a loopback name, no proxy in between.
    Local,
    /// To the private network's HTTPS address, through its proxy.
    Remote,
    /// A direct peer link (Easy Connect); `K` is the device key that signed its offer.
    Peer(K),
}

/// One client's message link: text messages both ways, ended with a close code the client
/// acts on. A WebSocket and a WebRTC data channel are both links.
pub trait Link: Send + 'static {
    type Text: AsRef<str> + Send;
    /// The next message; `None` once the client is gone.
    fn recv(&mut self) -> impl core::future::Future<Output = Option<Self::Text>> + Send;
    /// False once the client is gone.
    fn send(&mut self, text: &str) -> impl core::future::Future<Output = bool> + Send;
    fn close(&mut self, code: u16, reason: &'static str) -> impl core::future::Future<Output = ()> + Send;
}

// `xhana`: the commands an agent runs in its own shell to reach the agents it is wired to. The
// table is the one place they are named; the CLI parses by it and the host serves by it.
// Owner: `agent_session`, which carries them out.

/// How an argument of an `xhana` command is written.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ArgForm {
    /// The next word, in order.
    Word,
    /// `--flag VALUE` (or `-f VALUE`), at most once.
    Flag(&'static str),
    /// `--flag VALUE`, as many times as given, into a list.
    Many(&'static str),
    /// `--flag N`, a whole number.
    Count(&'static str),
    /// `--flag` alone, at most once: `true` when given, left out when not.
    Switch(&'static str),
    /// `--flag VALUE VALUE …`: the words up to the command's next flag, none or more, into a list.
    List(&'static str),
    /// The words left, or stdin when the only one is `-`. With none it is empty: a command that
    /// takes a message also takes files, and one of the two is enough (the host checks).
    Message,
    /// The words left, into a list; none, none at all.
    Words,
    /// `--flag VALUE` opens one more entry of a list, `VALUE` under the inner key; every argument
    /// after it in the table is that entry's, given after its flag and before the next one.
    Group(&'static str, &'static str),
    /// Not written: the folder `xhana` runs in, which is the agent's.
    Cwd,
}

/// One argument: how it is written, the key the host reads it under, whether it must be given.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct XhanaArg {
    pub form: ArgForm,
    pub key: &'static str,
    pub required: bool,
}

/// A group call can include one delivery to the executing runtime. The caller
/// waits for both hops plus the requested reply interval, which starts after delivery.
pub const XHANA_RPC_SECS: u64 = 30;
pub const XHANA_MAX_WAIT_SECS: u64 = 86_400;
pub const fn xhana_group_timeout_secs(wait: u64) -> Option<u64> {
    if wait > XHANA_MAX_WAIT_SECS { return None; }
    Some(2 * XHANA_RPC_SECS + wait)
}

/// One `xhana` command: the word an agent types, the host command it runs and how its arguments
/// are written. What it is for and how to use it is the preset's to say, in the documents a role reads.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct XhanaVerb {
    pub word: &'static str,
    pub command: &'static str,
    pub args: &'static [XhanaArg],
}

/// The environment a seat's adapter gets and its `xhana` reads: the session it acts as, the host to call
/// and the `xhana` program itself. None holds TOKEN, KEY or SECRET: agents' shells drop such names.
pub const XHANA_SESSION: &str = "XHANA_SESSION";
/// The host's loopback port: the desktop and the remote proxy use it, the next ones are tried when
/// it is taken, and an `xhana` whose `XHANA_HOST` did not arrive tries it.
pub const HOST_PORT: u16 = 47831;
pub const XHANA_HOST: &str = "XHANA_HOST";
pub const XHANA_BIN: &str = "XHANA_BIN";

const fn arg(form: ArgForm, key: &'static str, required: bool) -> XhanaArg {
    XhanaArg { form, key, required }
}

pub const XHANA: &[XhanaVerb] = &[
    XhanaVerb {
        word: "read",
        command: "agent_read",
        args: &[arg(ArgForm::Words, "ids", true)],
    },
    XhanaVerb {
        word: "peers",
        command: "agent_peers",
        args: &[],
    },
    XhanaVerb {
        word: "request",
        command: "agent_request",
        // A plugin's script names no one: it writes to the session that owns the plugin.
        args: &[arg(ArgForm::Word, "to", false), arg(ArgForm::Count("--wait"), "wait", false), arg(ArgForm::Many("--file"), "files", false), arg(ArgForm::Message, "text", false)],
    },
    XhanaVerb {
        word: "receive",
        command: "agent_receive",
        args: &[],
    },
    XhanaVerb {
        word: "respond",
        command: "agent_respond",
        args: &[arg(ArgForm::Word, "to", true), arg(ArgForm::Many("--file"), "files", false), arg(ArgForm::Message, "text", false)],
    },
    XhanaVerb {
        word: "peek",
        command: "agent_peek",
        args: &[arg(ArgForm::Word, "of", true), arg(ArgForm::Count("-n"), "lines", false)],
    },
    XhanaVerb {
        word: "create",
        command: "agent_create_seat",
        args: &[
            arg(ArgForm::Word, "role", true),
            arg(ArgForm::Flag("--model"), "model", true),
            arg(ArgForm::Flag("--branch"), "branch", false),
        ],
    },
    XhanaVerb {
        word: "close",
        command: "agent_close_seat",
        args: &[arg(ArgForm::Word, "address", true)],
    },
    XhanaVerb {
        word: "delete",
        command: "agent_delete_seat",
        args: &[arg(ArgForm::Word, "address", true)],
    },
    XhanaVerb {
        word: "compact",
        command: "agent_compact",
        args: &[arg(ArgForm::Word, "address", true)],
    },
    XhanaVerb {
        word: "resume",
        command: "agent_resume_seat",
        args: &[arg(ArgForm::Word, "address", true), arg(ArgForm::Count("--in"), "minutes", false)],
    },
    XhanaVerb {
        word: "relay",
        command: "agent_relay_seat",
        args: &[arg(ArgForm::Word, "address", true), arg(ArgForm::Word, "target", true), arg(ArgForm::Count("--turn"), "turns", false)],
    },
    XhanaVerb {
        word: "quota",
        command: "agent_quota",
        args: &[],
    },
    XhanaVerb {
        word: "notify",
        command: "agent_notify",
        args: &[arg(ArgForm::Count("--in"), "minutes", false), arg(ArgForm::Message, "text", true)],
    },
    XhanaVerb {
        word: "askuser",
        command: "agent_ask_user",
        args: &[
            arg(ArgForm::Group("--question", "question"), "steps", true),
            arg(ArgForm::Group("--model", "model"), "steps", false),
            arg(ArgForm::List("--suggest"), "suggest", false),
            arg(ArgForm::Flag("--why"), "why", false),
        ],
    },
    XhanaVerb {
        word: "code",
        command: "agent_code",
        args: &[
            arg(ArgForm::Word, "query", true),
            arg(ArgForm::Word, "target", true),
            arg(ArgForm::Word, "context", false),
            arg(ArgForm::Count("-n"), "limit", false),
            arg(ArgForm::Switch("--all"), "all", false),
            arg(ArgForm::Cwd, "root", true),
        ],
    },
    XhanaVerb {
        word: "place-plugin",
        command: "agent_place_plugin",
        args: &[
            arg(ArgForm::Word, "plugin", true),
            arg(ArgForm::Word, "place", true),
            arg(ArgForm::Flag("--scope"), "scope", false),
            arg(ArgForm::Flag("--role"), "role", false),
            arg(ArgForm::Many("--agent"), "agent", false),
        ],
    },
    XhanaVerb {
        word: "unplace-plugin",
        command: "agent_unplace_plugin",
        args: &[
            arg(ArgForm::Word, "plugin", true),
            arg(ArgForm::Flag("--scope"), "scope", false),
            arg(ArgForm::Flag("--role"), "role", false),
            arg(ArgForm::Many("--agent"), "agent", false),
        ],
    },
];

// `BRIEF`, `XHANA_ERRORS` and `XHANA_UNLISTED`, from `brief-and-refusals.toml`: what DliteLoom itself
// tells an agent. In `XHANA_ERRORS`, `{peer}` is the seat a refusal is about, `{root}` the group's
// root seat and `{detail}` the host's own words; the CLI exits with a code's place plus 2 (1 for an
// unlisted one). A command it does not know is `NO_COMMAND`, `{detail}` the word it was given; none
// is `ARGS`. The host's `UNKNOWN` (a command it does not have) reads as `OUTDATED`.
include!(concat!(env!("OUT_DIR"), "/brief_and_refusals.rs"));

#[cfg(test)]
mod tests {

    #[test]
    fn scopes_include_the_ones_below_and_local_reaches_everything() {
        use super::{Access, Principal, Scope};
        let view: Principal<u8> = Principal::Device { id: 1, scope: Scope::View };
        assert!(view.allows(Access::Device(Scope::View)));
        assert!(!view.allows(Access::Device(Scope::Manage)));
        let manage: Principal<u8> = Principal::Device { id: 1, scope: Scope::Manage };
        assert!(!manage.allows(Access::Local));
        assert!(Principal::<u8>::Local.allows(Access::Local));
        assert!(Principal::<u8>::Anonymous.allows(Access::Public));
        assert!(!Principal::<u8>::Anonymous.allows(Access::Device(Scope::View)));
        // An agent reaches its own commands and nothing else, not even the public ones.
        let agent: Principal<u8> = Principal::Agent { tab: 1, binding: 1 };
        assert!(agent.allows(Access::Agent));
        assert!([Access::Public, Access::Device(Scope::View), Access::Local].into_iter().all(|a| !agent.allows(a)));
        assert!(!manage.allows(Access::Agent) && !Principal::<u8>::Anonymous.allows(Access::Agent));
    }

    #[test]
    fn an_account_round_trips_its_key_and_0_is_the_agents_own() {
        use super::Account;
        extern crate std;
        use std::string::ToString;
        let own = Account { agent: "claude", n: 0 };
        assert_eq!(own.to_string(), "claude");
        assert_eq!(Account::from_key("claude"), Some(own));
        assert_eq!(Account::from_key("claude:0"), Some(own));
        let second = Account { agent: "codex", n: 2 };
        assert_eq!(second.to_string(), "codex:2");
        assert_eq!(Account::from_key("codex:2"), Some(second));
        for bad in ["", "claude:", "claude:x", "claude:-1", "claude:300", ":1"] {
            assert_eq!(Account::from_key(bad), None, "{bad}");
        }
    }
}

/// One diff layer of a repository: a commit against its first parent, the index against
/// HEAD, or the working tree (tracked changes and untracked files) against the index.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Layer<S> {
    Commit(S),
    Staged,
    Unstaged,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Change {
    Added,
    Modified,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
    Unmerged,
    Untracked,
}

/// A changed file in a layer. `from` is the old path of a rename or copy. Line counts are
/// absent for binary files and for untracked files, whose content is read only on request.
pub struct FileChange<S> {
    pub path: S,
    pub from: Option<S>,
    pub change: Change,
    pub added: Option<u32>,
    pub removed: Option<u32>,
    pub binary: bool,
    /// Files in it, for a large untracked folder given as one; its `path` ends in `/`.
    pub inside: Option<u32>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum LineKind {
    Context,
    Added,
    Removed,
    /// The line above has no trailing newline.
    NoNewline,
}

pub struct DiffLine<S> {
    pub kind: LineKind,
    pub text: S,
    pub old: Option<u32>,
    pub new: Option<u32>,
}

pub struct Hunk<S, L> {
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    /// The function or section name the diff tool shows after the range, if any.
    pub section: S,
    pub lines: L,
}

/// Where HEAD points. `branch` is None when detached, `oid` None before the first commit.
pub struct Head<S> {
    pub branch: Option<S>,
    pub oid: Option<S>,
    pub upstream: Option<S>,
    pub ahead: u32,
    pub behind: u32,
}

pub struct Branch<S> {
    pub oid: S,
    /// Short name: `main`, or `origin/main` for a remote-tracking branch.
    pub name: S,
    pub remote: bool,
    pub upstream: Option<S>,
    pub current: bool,
}

pub struct Commit<S, Parents> {
    pub parents: Parents,
    pub oid: S,
    pub short: S,
    pub subject: S,
    pub author: S,
    /// Author time, Unix seconds.
    pub time: i64,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum GitError<S> {
    /// No git executable to run.
    Missing,
    /// Git refused the request; the text is git's own message.
    Refused(S),
    /// Git could not be run or its answer could not be read.
    Failed,
    /// A remote did not answer in time.
    TimedOut,
}

/// A local repository that can be read, whose branches can be switched or created, and whose
/// index can be staged, unstaged and committed.
/// `P` is the folder type; every call after `root` takes the root it returned.
pub trait Repository<P: ?Sized> {
    type Text: AsRef<str>;
    type Root: AsRef<P>;
    type Branches: IntoIterator<Item = Branch<Self::Text>>;
    type Parents: IntoIterator<Item = Self::Text>;
    type Commits: IntoIterator<Item = Commit<Self::Text, Self::Parents>>;
    type Files: IntoIterator<Item = FileChange<Self::Text>>;
    type Lines: IntoIterator<Item = DiffLine<Self::Text>>;
    type Hunks: IntoIterator<Item = Hunk<Self::Text, Self::Lines>>;
    type Worktrees: IntoIterator<Item = Worktree<Self::Text, Self::Root>>;
    fn root(&self, folder: &P) -> Result<Self::Root, GitError<Self::Text>>;
    fn head(&self, root: &P) -> Result<Head<Self::Text>, GitError<Self::Text>>;
    fn branches(&self, root: &P) -> Result<Self::Branches, GitError<Self::Text>>;
    fn resolve_commit(&self, root: &P, revision: &str) -> Result<Self::Text, GitError<Self::Text>>;
    /// A child-before-parent walk from a fixed commit, excluding the base and its ancestors.
    fn history(&self, root: &P, head: &str, base: Option<&str>, offset: usize, limit: usize) -> Result<Self::Commits, GitError<Self::Text>>;
    fn files(&self, root: &P, layer: Layer<&str>) -> Result<Self::Files, GitError<Self::Text>>;
    /// What is directly in an untracked `folder` (ending in `/`), folders first and each given as one; no line counts.
    fn folder(&self, root: &P, folder: &str) -> Result<Self::Files, GitError<Self::Text>>;
    /// Hunks of one file in a layer, at most `max_lines` diff lines; `untracked` reads a file
    /// git does not track as all added.
    fn hunks(&self, root: &P, layer: Layer<&str>, path: &str, from: Option<&str>, untracked: bool, max_lines: usize)
        -> Result<(Self::Hunks, bool), GitError<Self::Text>>;
    fn switch(&self, root: &P, branch: &str) -> Result<(), GitError<Self::Text>>;
    /// Detaches HEAD onto `commit`; git refuses when local changes would be lost.
    fn checkout(&self, root: &P, commit: &str) -> Result<(), GitError<Self::Text>>;
    /// Creates `name` at `start` and switches to it.
    fn create(&self, root: &P, name: &str, start: &str) -> Result<(), GitError<Self::Text>>;
    /// Stages the working-tree changes of `paths` (repository-relative, taken literally),
    /// untracked files and deletions included; no paths stages every change.
    fn stage(&self, root: &P, paths: &[&str]) -> Result<(), GitError<Self::Text>>;
    /// Takes `paths` back out of the index; no paths unstages everything.
    fn unstage(&self, root: &P, paths: &[&str]) -> Result<(), GitError<Self::Text>>;
    /// Discards unstaged working-tree changes and untracked files for `paths`; no paths discards every unstaged change.
    fn discard(&self, root: &P, paths: &[&str]) -> Result<(), GitError<Self::Text>>;
    /// Has git ignore the untracked `path` (repository-relative, a folder ending in `/`) from now on.
    fn ignore(&self, root: &P, path: &str) -> Result<(), GitError<Self::Text>>;
    /// Commits the index with `message`; git refuses an empty index or message.
    fn commit(&self, root: &P, message: &str) -> Result<(), GitError<Self::Text>>;
    /// Brings the remote-tracking branches up to date with the current branch's remote, without
    /// asking anyone to sign in; local branches and files stay. Nothing happens without a remote.
    fn fetch(&self, root: &P) -> Result<(), GitError<Self::Text>>;
    /// The repository's worktrees, the main one first.
    fn worktrees(&self, root: &P) -> Result<Self::Worktrees, GitError<Self::Text>>;
    /// Adds a worktree at `folder` with `branch` checked out; `create` makes `branch` at HEAD
    /// first. Git refuses a folder that exists or a branch checked out elsewhere.
    fn add_worktree(&self, root: &P, folder: &P, branch: &str, create: bool) -> Result<(), GitError<Self::Text>>;
    /// Removes the linked worktree at `folder`; git refuses one with changes or untracked files.
    fn remove_worktree(&self, root: &P, folder: &P) -> Result<(), GitError<Self::Text>>;
}

/// One worktree of a repository: its folder and the branch checked out there (None: detached).
pub struct Worktree<S, F> {
    pub folder: F,
    pub branch: Option<S>,
}

/// User settings as typed values. core/policy owns their defaults, limits and file
/// (`settings.json`); a module takes these values from it, never from the file.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Settings {
    /// `language`: the code of the language the user works in (`ko`, `en`). The app opens the
    /// shipped preset written in it; nothing else reads it.
    pub language: &'static str,
    pub appearance: AppearanceSettings,
    pub chat: ChatSettings,
    pub usage: UsageSettings,
    pub terminal: TerminalSettings,
    pub notifications: NotificationSettings,
    pub links: LinkSettings,
    pub git: GitSettings,
    pub app: AppSettings,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct AppSettings {
    /// `app.autostart`: start in the tray when the user signs in to the computer.
    pub autostart: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct GitSettings {
    /// `git.autoFetch`: fetch on a schedule while a Git screen is shown.
    pub auto_fetch: bool,
    /// `git.autoFetchMinutes`: minutes since a repository's last fetch before the next.
    pub auto_fetch_minutes: u32,
}

/// Links clicked in a chat or a terminal.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct LinkSettings {
    /// `links.webInBrowser`: a click on a web address opens the system browser (Ctrl+click: the
    /// preview pane); off, the other way round.
    pub web_in_browser: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct NotificationSettings {
    /// `notifications.quotaReset`: notify when a quota window resets.
    pub quota_reset: bool,
    /// `notifications.taskComplete`: notify when an agent finishes a turn.
    pub task_complete: bool,
    /// `notifications.waitingOnUser`: notify when an agent starts waiting on the user's answer.
    pub waiting_on_user: bool,
    /// `notifications.quietHours`: suppress notifications during quiet hours.
    pub quiet_hours: bool,
    /// `notifications.quietStart`: quiet hours start, minutes from midnight (0..=1439) on the host's clock.
    pub quiet_start: u32,
    /// `notifications.quietEnd`: quiet hours end, minutes from midnight (0..=1439) on the host's clock.
    pub quiet_end: u32,
    /// `notifications.agentIgnoresQuiet`: what an agent sends with `xhana notify` goes in quiet hours too.
    pub agent_ignores_quiet: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct AppearanceSettings {
    /// `appearance.theme`: `"dark"` (default) or `"light"`.
    pub theme: &'static str,
    /// `appearance.textSize`: the step on the screen's text-size ladder, 0 (small) to 3 (largest); 1 is the default.
    pub text_size: u32,
    pub high_contrast: bool,
    pub reduce_motion: bool,
}

/// Every terminal tab's view. Its PTY is as many columns wide as the view holds and `rows` high,
/// whatever the window's height: the view scrolls instead.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct TerminalSettings {
    /// `terminal.rows`.
    pub rows: u32,
    /// `terminal.fontSize`: px of the terminal view's text, apart from the app's text-size step.
    pub font_size: u32,
    /// `terminal.lineHeight`: the terminal view's line height in % of `font_size`.
    pub line_height: u32,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct ChatSettings {
    /// `chat.historyLines`: lines an agent session's chat history keeps before it drops the
    /// oldest turns.
    pub history_lines: u32,
    /// `chat.showInputTokens`: show input token count under each agent response.
    pub show_input_tokens: bool,
    /// `chat.showOutputTokens`: show output token count under each agent response.
    pub show_output_tokens: bool,
    /// `chat.showCacheHit`: show prompt cache hit rate under each agent response.
    pub show_cache_hit: bool,
    /// `chat.showTimestamp`: show completion time under every agent response (the last response's
    /// time is always shown).
    pub show_timestamp: bool,
    /// `chat.foldThought`: how agent thoughts are shown (`"show"`, `"fold"`, `"hide"`).
    pub fold_thought: &'static str,
    /// `chat.foldRead`: how read tool calls are shown (`"show"`, `"fold"`, `"hide"`).
    pub fold_read: &'static str,
    /// `chat.foldSearch`: how search tool calls are shown (`"show"`, `"fold"`, `"hide"`).
    pub fold_search: &'static str,
    /// `chat.foldEdit`: how edit tool calls are shown (`"show"`, `"fold"`, `"hide"`).
    pub fold_edit: &'static str,
    /// `chat.foldExecute`: how execute tool calls are shown (`"show"`, `"fold"`, `"hide"`).
    pub fold_execute: &'static str,
    /// `chat.foldOther`: how other tool calls are shown (`"show"`, `"fold"`, `"hide"`).
    pub fold_other: &'static str,
    /// `chat.peersAfterIdle`: the user's prompt to a group root that has not answered for an hour
    /// carries what `xhana peers` shows it.
    pub peers_after_idle: bool,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct UsageSettings {
    /// `usage.showUsed`: agent usage shows how much is used (true) or left (false).
    pub show_used: bool,
    /// `usage.autoPoll`: automatically refresh agent quota on a schedule.
    pub auto_poll: bool,
    /// `usage.activePollMinutes`: minutes between automatic quota refreshes while the user is active.
    pub active_poll_minutes: u32,
    /// `usage.idlePollMinutes`: minutes between automatic quota refreshes while the user is inactive.
    pub idle_poll_minutes: u32,
}

// The chat history protocol: frozen turns any transport can carry, and a reader's cursor. Owner:
// the agent_session module, the one writer of a session's turns. A reader keeps the turns it got
// and sends a `ChatCursor`; it gets back only what changed after it.

/// A frozen turn: a prompt and everything the agent did for it, never changed once frozen. `id`
/// counts freezes and is never reused. `seq` is the prompt's number (None for a turn no prompt
/// opened).
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatTurn<Entries> {
    pub id: u64,
    pub seq: Option<u64>,
    pub entries: Entries,
}

/// What a reader holds: the history's epoch, its newest frozen turn and the tail it last saw.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatCursor {
    pub epoch: u64,
    pub turn: Option<u64>,
    pub tail: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum ChatTextKind {
    Message,
    Thought,
}

/// UTF-8 extent of the last entry held at the accompanying live turn and cursor sequence.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatTextCursor {
    pub index: usize,
    pub kind: ChatTextKind,
    pub bytes: usize,
}

/// An interactive reader holds the live turn identified by `live`. A `before` request
/// reads only earlier frozen turns and does not advance the live cursor.
#[derive(Clone, Copy, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatWindow {
    pub text: Option<ChatTextCursor>,
    pub live: Option<u64>,
    pub before: Option<u64>,
}

/// Frozen history since a cursor. When a new conversation changes `epoch`, the reader
/// drops all its turns first.
/// Then it drops those older than `first` (the cap let them go) and appends `turns`.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatHistory<Turns> {
    pub epoch: u64,
    pub first: u64,
    pub turns: Turns,
}

/// One read: the history the reader lacks, and the live tail (everything not frozen yet) when it
/// changed since the reader's `tail`. `seq` is the tail's number to send back next time.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatUpdate<Turns, Tail> {
    pub history: ChatHistory<Turns>,
    pub seq: u64,
    pub tail: Option<Tail>,
}

/// What a user's report is about. Owner: `user_report`.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "lowercase"))]
pub enum ReportKind {
    Bug,
    Idea,
}

/// A picture sent with a report: its file name, its media type and its bytes. Owner: `user_report`.
pub struct ReportImage<'a> {
    pub name: &'a str,
    pub mime: &'a str,
    pub bytes: &'a [u8],
}

/// One report as it leaves the app: what the user wrote, the version they run, where it was
/// written (only when they let it go) and the pictures. Owner: `user_report`.
pub struct Report<'a> {
    pub kind: ReportKind,
    pub text: &'a str,
    pub version: &'a str,
    pub device: Option<&'a str>,
    pub images: &'a [ReportImage<'a>],
}

/// How sending one report went.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ReportSent {
    Delivered,
    /// The receiver takes no more from here for now.
    Limited,
    /// The receiver refused the report itself (too large, malformed).
    Refused,
    /// Not accepted, or the receiver could not be reached.
    Failed,
}

/// Carries a report to the people who make the app. Owner: `user_report`.
pub trait ReportRelay {
    fn send(&self, report: Report<'_>) -> impl core::future::Future<Output = ReportSent> + Send;
}
