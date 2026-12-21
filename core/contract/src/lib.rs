#![no_std]

pub trait FileProbe<P: ?Sized> {
    fn is_file(&self, path: &P) -> bool;
}

/// Who may message whom among a loom's seated agents, from its save that passed ([`SeatLoom`]).
/// `Peers` maps each role key to the roles its seats may talk to, each with
/// how many times two worker seats may turn the exchange around before a user writes again.
/// A role always lists itself: seats of one role may talk to each other. `Roles` holds the role
/// keys whose seats notify the user when a turn ends (`notifyDone`). `Models` maps a role key to
/// the models checked for it, as [`RoleModel`]s. `Seats` lists the roles a new chat may take a
/// seat as, the entry's roles in order, by key. `messages` is the folder seats write
/// file messages in, when the loom names one. Owner: `skill_bake`.
#[derive(Clone, PartialEq, Eq, Debug, Default)]
pub struct Wiring<Peers, Roles, Models, Seats, Folder> {
    pub peers: Peers,
    pub notify: Roles,
    pub models: Models,
    pub seats: Seats,
    pub messages: Option<Folder>,
}

/// A model checked for a role: its key, the path the model dialog shows (`agent/model/effort`, or
/// `agent/model` for a model with no effort), and the user's memo on when that role uses it. The
/// memo is a preference to weigh, not a rule; a key no agent offers any more stays as written.
/// Owner: `skill_bake`.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct RoleModel<S> {
    pub key: S,
    #[cfg_attr(feature = "serde", serde(default, skip_serializing_if = "Option::is_none"))]
    pub when: Option<S>,
}

/// The version of the host's message protocol (owner: `web_host`): a client on another one is
/// told to reload, or, for `xhana`, that it is out of date.
pub const HOST_PROTOCOL: u32 = 3;

/// The words at the head of what the host sends a seated agent. Owner: `agent_session`. The
/// default loom's documents quote them, and a test in `skill_bake` holds the two together.
pub mod head {
    /// Opens the first prompt of each agent-side session of a seat, before the command that lists
    /// what its role reads.
    pub const ENTRY_MARK: &str = "**MUST READ BEFORE ACTING:**";
    /// The brief's line with the seat's role key: `Your role: <key>`.
    pub const ROLE: &str = "Your role";
    /// The brief's line with the seat's own address.
    pub const ADDRESS: &str = "Your address";
    /// The brief's last line: `xhana` reaches the app on the loopback address, which an agent's
    /// command sandbox may keep it from.
    pub const OUTSIDE_SANDBOX: &str = "Run xhana outside your sandbox.";
    /// The command a seat reads its role's documents with; a document's id follows it.
    pub const READ: &str = "xhana read";
    /// Heads a seat's next prompt after a save changed documents its role reads:
    /// ``Updated, read again: `xhana read <id>`, …``.
    pub const UPDATED: &str = "Updated, read again";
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
    /// Opens a shell of this size that starts in `directory`, or wherever the implementation
    /// starts by default when it is None or cannot be used.
    fn open(cols: u16, rows: u16, directory: Option<&Self::Directory>) -> Option<(Self, Self::Reader, Self::Writer)>;
    fn resize(&self, cols: u16, rows: u16) -> bool;
}

/// A coding agent the app knows by name: the one list of agents whose quota is read and whose ACP
/// adapter comes with the app. Adding one here, plus its quota and adapter, is the whole change.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Agent {
    Claude,
    Codex,
    Antigravity,
}

impl Agent {
    pub const ALL: [Agent; 3] = [Agent::Claude, Agent::Codex, Agent::Antigravity];

    /// Stable key the UI and saved data use.
    pub const fn key(self) -> &'static str {
        match self {
            Agent::Claude => "claude",
            Agent::Codex => "codex",
            Agent::Antigravity => "antigravity",
        }
    }

    /// Product name; a proper noun, so it is not translated.
    pub const fn name(self) -> &'static str {
        match self {
            Agent::Claude => "Claude",
            Agent::Codex => "Codex",
            Agent::Antigravity => "Antigravity",
        }
    }

    pub fn from_key(key: &str) -> Option<Agent> {
        Agent::ALL.into_iter().find(|agent| agent.key() == key)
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
    /// `runtime` is where the agent's adapter runs, when reading starts one.
    fn fetch(&self, agent: Agent, runtime: Runtime) -> Result<Self::Windows, QuotaError>;
    /// True when reading this agent's quota has a cost of its own (it refreshes the quota on the
    /// provider's side), so it is read only when the user asks.
    fn on_request(&self, _agent: Agent) -> bool {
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
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct AgentCapabilities {
    /// It can load a session it made before (`AgentHandle::load_session`).
    pub load_session: bool,
    /// It can delete a session (`AgentHandle::delete_session`).
    #[cfg_attr(feature = "serde", serde(default))]
    pub delete_session: bool,
    /// It can report session config options without creating a session (`AgentHandle::session_options`).
    #[cfg_attr(feature = "serde", serde(default))]
    pub session_options: bool,
    pub image: bool,
    /// It takes a file's content inside a prompt, not only its path.
    pub embedded_context: bool,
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

/// Where an agent's adapter runs, chosen per agent in the settings (`loom_policy`). How each one
/// starts and reaches the host is a row of `acp_runtime`'s runtime table, its owner.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Runtime {
    /// On this computer, as any other program.
    #[default]
    Native,
    /// In WSL, started from Windows.
    Wsl,
}

impl Runtime {
    pub const ALL: [Runtime; 2] = [Runtime::Native, Runtime::Wsl];
    /// Stable keys the settings keep, in [`Runtime::ALL`]'s order.
    pub const KEYS: &'static [&'static str] = &["native", "wsl"];

    pub const fn key(self) -> &'static str {
        Self::KEYS[self as usize]
    }

    pub fn from_key(key: &str) -> Option<Runtime> {
        Runtime::ALL.into_iter().find(|r| r.key() == key)
    }
}

/// Starts agents by key.
pub trait AgentRuntime {
    type Text: AsRef<str>;
    type Directory: ?Sized;
    type Handle: AgentHandle<Text = Self::Text, Directory = Self::Directory>;
    /// Starts the agent `key`'s adapter where `runtime` says and connects to it. Every update goes
    /// to `sink` until the process ends. `caller`, when given, is what the agent's own commands
    /// present to the host to be known as this session; it reaches them and nothing else.
    fn connect<K: AgentSink>(&self, key: &str, runtime: Runtime, caller: Option<&str>, sink: K)
        -> impl core::future::Future<Output = Result<(Self::Handle, AgentCapabilities), AgentError<Self::Text>>> + Send;
    /// Whether `key` names an agent it can start.
    fn knows(&self, key: &str) -> bool;
    /// Each agent whose adapter can start where `runtime` says it runs, by key.
    fn installed<F: FnMut(&str)>(&self, runtime: impl Fn(&str) -> Runtime, each: F);
    /// Whether this computer can start adapters in `runtime`.
    fn offers(&self, runtime: Runtime) -> bool;
}

/// Where a group's seats sit (owner: `workspace`): a new worker tab under the group's root
/// agent tab, and taking one away. `agent_session` asks; the sidebar's layout answers.
pub trait SeatPlaces: Send + Sync {
    type Text;
    type Folder;
    /// A new worker tab for `role` under `group`, and the folder its workspace works in (None:
    /// it has none). A code from [`XHANA_ERRORS`] when it cannot (`FULL`).
    fn place(&self, group: &str, role: &str) -> Result<SeatPlace<Self::Text, Self::Folder>, &'static str>;
    /// Takes worker tab `tab` away.
    fn remove(&self, tab: &str);
}

/// The folder a branch is worked on in, so a seat can open on its own branch. Owner: `loom_git`.
pub trait BranchWorktrees: Send + Sync {
    type Text;
    type Folder;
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

/// What seats get from their workspace's loom, as its last save that passed the app's checks
/// (owner: `skill_bake`): what each role reads, and how its seats are wired. `agent_session` asks
/// when a seat opens, at `xhana read` and whenever it needs the wiring. Only what is attached to
/// a seat's role is there for it; nothing else is named.
pub trait SeatLoom: Send + Sync {
    type Text;
    /// The documents a seat reads, each by the path `xhana read` takes.
    type Docs;
    /// The loom's [`Wiring`].
    type Wiring;
    /// What seats of role `role` in loom `preset` read, the entry first. `UNAVAILABLE` when the
    /// loom has no save that passed, or no such role.
    fn list(&self, preset: &str, role: &str) -> Result<Self::Docs, &'static str>;
    /// Document `id` as those seats read it. `UNAVAILABLE`, or `UNKNOWN_ID` when it is not theirs.
    fn read(&self, preset: &str, role: &str, id: &str) -> Result<Self::Text, &'static str>;
    /// What those seats read first (`xhana read` alone): the first document of `list`, then the
    /// paths of the rest it does not name. `UNAVAILABLE` as `list`.
    fn opening(&self, preset: &str, role: &str) -> Result<Self::Text, &'static str>;
    /// How seats of loom `preset` are wired; `None` when it has no save that passed.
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
    fn new_session(&self, directory: &Self::Directory)
        -> impl core::future::Future<Output = Result<Self::Text, AgentError<Self::Text>>> + Send;
    /// Opens session `id` made before. Its history replays as updates before this resolves.
    fn load_session(&self, id: &str, directory: &Self::Directory)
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
    Agent { tab: Id },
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
            (Principal::Agent { .. }, access) => access == Access::Agent,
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
}

/// A browser's Web Push subscription, as the browser reported it: the push service URL and its
/// keys (unpadded base64url). Owner: `modules/push`.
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
/// and only to them. Owner: `modules/push`.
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
/// it and reads it once. Owners: `remote_access` (Easy Connect's Nostr key), `push` (VAPID).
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
    /// The words left, or stdin when the only one is `-`. With none it is empty: a command that
    /// takes a message also takes files, and one of the two is enough (the host checks).
    Message,
    /// The words left, into a list; none, none at all.
    Words,
}

/// One argument: how it is written, the key the host reads it under, whether it must be given.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct XhanaArg {
    pub form: ArgForm,
    pub key: &'static str,
    pub required: bool,
}

/// One `xhana` command: the word an agent types, the host command it runs, how its arguments
/// are written and what it does.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct XhanaVerb {
    pub word: &'static str,
    pub command: &'static str,
    pub args: &'static [XhanaArg],
    pub usage: &'static str,
    pub summary: &'static str,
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
        args: &[arg(ArgForm::Words, "ids", false)],
        usage: "xhana read [ID...]",
        summary: "The skills and documents your role uses: their list, or the ones the IDs name, one after another.",
    },
    XhanaVerb {
        word: "peers",
        command: "agent_peers",
        args: &[],
        usage: "xhana peers",
        summary: "Your address and role, and the seats you may talk to: address, role, state, queued letters, context use from 50%.",
    },
    XhanaVerb {
        word: "request",
        command: "agent_request",
        args: &[arg(ArgForm::Word, "to", true), arg(ArgForm::Many("--file"), "files", false), arg(ArgForm::Message, "text", false)],
        usage: "xhana request <address> [--file PATH]... [MESSAGE | -]",
        summary: "Asks a seat something; its answer comes later as a new message to you.",
    },
    XhanaVerb {
        word: "respond",
        command: "agent_respond",
        args: &[arg(ArgForm::Word, "to", true), arg(ArgForm::Many("--file"), "files", false), arg(ArgForm::Message, "text", false)],
        usage: "xhana respond <address> [--file PATH]... [MESSAGE | -]",
        summary: "Answers a seat; it arrives as a new message to it.",
    },
    XhanaVerb {
        word: "peek",
        command: "agent_peek",
        args: &[arg(ArgForm::Word, "of", true), arg(ArgForm::Count("-n"), "lines", false)],
        usage: "xhana peek <address> [-n LINES]",
        summary: "A seat's state and the last lines of its conversation (10 unless given, at most 100).",
    },
    XhanaVerb {
        word: "open",
        command: "agent_open",
        args: &[
            arg(ArgForm::Word, "role", true),
            arg(ArgForm::Flag("--model"), "model", true),
            arg(ArgForm::Flag("--branch"), "branch", false),
        ],
        usage: "xhana open <role> --model AGENT/MODEL[/EFFORT] [--branch NAME]",
        summary: "Starts a new seat of a role in your group on the model the key names (the agent, its model, and the effort when there is one); prints its address. With --branch it works in a worktree of that branch beside the repository (made if missing, from HEAD for a new branch).",
    },
    XhanaVerb {
        word: "close",
        command: "agent_close_seat",
        args: &[arg(ArgForm::Word, "address", true)],
        usage: "xhana close <address>",
        summary: "Ends a seat in your group that is not its root.",
    },
    XhanaVerb {
        word: "compact",
        command: "agent_compact",
        args: &[arg(ArgForm::Word, "address", true)],
        usage: "xhana compact <address>",
        summary: "Has a seat's agent compact its context, after what it is doing now. The group's root only.",
    },
    XhanaVerb {
        word: "resume",
        command: "agent_resume_seat",
        args: &[arg(ArgForm::Word, "address", true), arg(ArgForm::Count("--in"), "minutes", false)],
        usage: "xhana resume <address> [--in MINUTES]",
        summary: "Wakes a stopped seat to go on where it left off, at its usage reset or MINUTES from now. The group's root only."
    },
    XhanaVerb {
        word: "askuser",
        command: "agent_ask_user",
        args: &[arg(ArgForm::Message, "text", true)],
        usage: "xhana askuser [JSON | -]",
        summary: "Puts questions to the user: a JSON object with `title`? and `steps` (up to 8), each `kind`, `question` and `direction`?. A `choice` step has `suggestions`? (up to 8, each `label`, `detail`?). A `model` step has `role` and your recommended key as `pick`?; the user picks the model that role opens on, and its answer is one model key. Does not wait; their answer comes later as a new message to you.",
    },
];

/// What an `xhana` command's refusal says, by its code: `{peer}` is the seat it is about, `{root}`
/// the group's root seat. The CLI
/// exits with the code's place in this list plus 2 (1 is reserved for its own usage errors, and for
/// a refusal not listed here, such as a failed write). The host's `UNKNOWN` (a command it does not
/// have) reads as `OUTDATED`.
pub const XHANA_ERRORS: &[(&str, &str)] = &[
    ("ARGS", "Missing or malformed arguments."),
    ("NO_SEAT", "This shell is not an agent session's: xhana works only from an agent DliteLoom started in a seat."),
    ("UNKNOWN_ADDRESS", "No seat in your group has that address. Run `xhana peers`."),
    ("UNWIRED", "Your role is not wired to that seat's role."),
    ("LIMIT", "You reached the exchange limit with {peer}. Report what you have so far to {root}, your group's root (`xhana request {root} ...`); report to the user only if you cannot."),
    ("FULL", "No more seats fit in this group."),
    ("ROOT", "The group's root seat is the user's; it cannot be opened or closed here."),
    ("SELF", "A seat cannot close itself."),
    ("BUSY", "Too much is waiting there. Try again after some of it is answered."),
    ("DENIED", "This shell may not do that."),
    ("ENDED", "That seat's agent has ended."),
    ("UNREACHABLE", "DliteLoom에 연결하지 못했습니다. 샌드박스 안이라면 xhana를 샌드박스 밖에서 다시 실행하세요. 그래도 안 되면 사용자에게 앱 재시작을 요구하거나 도움을 주세요."),
    ("OUTDATED", "This xhana does not match the running DliteLoom. Restart the agent."),
    ("ROOT_ONLY", "Only the group's root seat may do this."),
    ("UNSUPPORTED", "That seat's agent does not offer this."),
    ("NO_RESET", "That seat reported no reset time. Give `--in MINUTES`."),
    ("NO_TASK", "That seat has not started any work to go on with."),
    ("NO_REPO", "Your group's workspace has no folder for a branch worktree."),
    ("NO_GIT", "Git could not be run there."),
    ("FOLDER", "There is no folder for that seat to work in. Ask the user for help."),
    ("GIT", "Git refused: {detail}"),
    ("UNAVAILABLE", "Not available now. Ask the user for help."),
    ("UNKNOWN_ID", "Your role has no such skill or document: {detail}. Run `xhana read` for the list."),
];

#[cfg(test)]
mod tests {
    use super::Agent;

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
        let agent: Principal<u8> = Principal::Agent { tab: 1 };
        assert!(agent.allows(Access::Agent));
        assert!([Access::Public, Access::Device(Scope::View), Access::Local].into_iter().all(|a| !agent.allows(a)));
        assert!(!manage.allows(Access::Agent) && !Principal::<u8>::Anonymous.allows(Access::Agent));
    }

    #[test]
    fn every_agent_round_trips_its_key() {
        for agent in Agent::ALL {
            assert_eq!(Agent::from_key(agent.key()), Some(agent));
        }
        assert_eq!(Agent::from_key("gemini"), None);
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
    /// Short name: `main`, or `origin/main` for a remote-tracking branch.
    pub name: S,
    pub remote: bool,
    pub upstream: Option<S>,
    pub current: bool,
}

pub struct Commit<S> {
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
}

/// A local repository that can be read, whose branches can be switched or created, and whose
/// index can be staged, unstaged and committed.
/// `P` is the folder type; every call after `root` takes the root it returned.
pub trait Repository<P: ?Sized> {
    type Text: AsRef<str>;
    type Root: AsRef<P>;
    type Branches: IntoIterator<Item = Branch<Self::Text>>;
    type Commits: IntoIterator<Item = Commit<Self::Text>>;
    type Files: IntoIterator<Item = FileChange<Self::Text>>;
    type Lines: IntoIterator<Item = DiffLine<Self::Text>>;
    type Hunks: IntoIterator<Item = Hunk<Self::Text, Self::Lines>>;
    type Worktrees: IntoIterator<Item = Worktree<Self::Text, Self::Root>>;
    fn root(&self, folder: &P) -> Result<Self::Root, GitError<Self::Text>>;
    fn head(&self, root: &P) -> Result<Head<Self::Text>, GitError<Self::Text>>;
    fn branches(&self, root: &P) -> Result<Self::Branches, GitError<Self::Text>>;
    /// Commits reachable from HEAD and not from `base`, newest first, at most `limit`.
    fn commits(&self, root: &P, base: &str, limit: usize) -> Result<Self::Commits, GitError<Self::Text>>;
    fn files(&self, root: &P, layer: Layer<&str>) -> Result<Self::Files, GitError<Self::Text>>;
    /// Hunks of one file in a layer, at most `max_lines` diff lines; `untracked` reads a file
    /// git does not track as all added.
    fn hunks(&self, root: &P, layer: Layer<&str>, path: &str, from: Option<&str>, untracked: bool, max_lines: usize)
        -> Result<(Self::Hunks, bool), GitError<Self::Text>>;
    fn switch(&self, root: &P, branch: &str) -> Result<(), GitError<Self::Text>>;
    /// Creates `name` at `start` and switches to it.
    fn create(&self, root: &P, name: &str, start: &str) -> Result<(), GitError<Self::Text>>;
    /// Stages the working-tree changes of `paths` (repository-relative, taken literally),
    /// untracked files and deletions included; no paths stages every change.
    fn stage(&self, root: &P, paths: &[&str]) -> Result<(), GitError<Self::Text>>;
    /// Takes `paths` back out of the index; no paths unstages everything.
    fn unstage(&self, root: &P, paths: &[&str]) -> Result<(), GitError<Self::Text>>;
    /// Commits the index with `message`; git refuses an empty index or message.
    fn commit(&self, root: &P, message: &str) -> Result<(), GitError<Self::Text>>;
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
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct AppearanceSettings {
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
    /// `chat.foldThought`: collapse agent thoughts instead of showing them inline.
    pub fold_thought: bool,
    /// `chat.foldRead`: group and collapse read tool calls.
    pub fold_read: bool,
    /// `chat.foldSearch`: group and collapse search tool calls.
    pub fold_search: bool,
    /// `chat.foldEdit`: group and collapse edit tool calls.
    pub fold_edit: bool,
    /// `chat.foldExecute`: group and collapse execute tool calls.
    pub fold_execute: bool,
    /// `chat.foldOther`: group and collapse other tool calls (delete, move, fetch, etc.).
    pub fold_other: bool,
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
