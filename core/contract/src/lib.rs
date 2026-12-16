#![no_std]

pub trait FileProbe<P: ?Sized> {
    fn is_file(&self, path: &P) -> bool;
}

pub struct BundleFile<P, B> {
    pub relative: P,
    pub bytes: B,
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

/// A coding agent CLI the terminal can run. This is the one list of agents: adding one here,
/// plus how its quota is read, is the whole change.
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

    /// Executable names that start the agent from a shell.
    pub const fn launchers(self) -> &'static [&'static str] {
        match self {
            Agent::Claude => &["claude"],
            Agent::Codex => &["codex"],
            Agent::Antigravity => &["agy"],
        }
    }

    pub fn from_key(key: &str) -> Option<Agent> {
        Agent::ALL.into_iter().find(|agent| agent.key() == key)
    }

    /// The agent a shell command line starts: its first word, without a directory or a
    /// `.exe`/`.cmd` suffix, matched case-insensitively against `launchers`.
    pub fn from_command(command: &str) -> Option<Agent> {
        let word = command.split_whitespace().next()?;
        let file = word.rsplit(['/', '\\']).next()?;
        let stem = [".exe", ".cmd"].iter()
            .find_map(|ext| strip_suffix_ignore_case(file, ext))
            .unwrap_or(file);
        Agent::ALL.into_iter()
            .find(|agent| agent.launchers().iter().any(|name| name.eq_ignore_ascii_case(stem)))
    }
}

fn strip_suffix_ignore_case<'a>(s: &'a str, suffix: &str) -> Option<&'a str> {
    let cut = s.len().checked_sub(suffix.len())?;
    (s.is_char_boundary(cut) && s[cut..].eq_ignore_ascii_case(suffix)).then(|| &s[..cut])
}

/// One quota window: how much of it is used and when it resets (Unix seconds).
/// `label` names the window's span (`five_hour`, `seven_day`, or the agent's own word) and
/// `scope` the models it covers, when it covers only some.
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
    fn fetch(&self, agent: Agent) -> Result<Self::Windows, QuotaError>;
    /// True when reading this agent's quota has a cost of its own (it refreshes the quota on the
    /// provider's side), so it is read only when the user asks.
    fn on_request(&self, _agent: Agent) -> bool {
        false
    }
}

/// What a running agent's own session log last recorded about it. `None` is a value the log
/// does not carry (Claude Code records no effort; Antigravity keeps no readable log).
pub struct AgentRun<S> {
    pub model: Option<S>,
    pub effort: Option<S>,
    /// When the log line that says it was written, Unix milliseconds.
    pub at_ms: i64,
}

/// One tool call an agent made, as its own log records it: the tool's `name`, its input as the
/// log wrote it (`detail`), and what came back (`output`, cut to a readable size; `None` while
/// the call runs or when the log has no answer for it).
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct AgentCall<S> {
    pub name: S,
    pub detail: S,
    pub output: Option<S>,
}

/// A prompt in an agent's log, as the agent recorded it, and the tool calls it made before the
/// next prompt.
pub struct AgentTurn<S, Calls> {
    /// Model associated with an actual assistant response to this prompt.
    pub response_model: Option<S>,
    pub prompt: S,
    pub calls: Calls,
}

/// Reads what an agent CLI writes about its own session.
pub trait AgentSessions {
    type Text: AsRef<str>;
    type Directory: ?Sized;
    type Calls: IntoIterator<Item = AgentCall<Self::Text>>;
    type Turns: IntoIterator<Item = AgentTurn<Self::Text, Self::Calls>>;
    /// The newest model and effort in the log of the `agent` session started in `directory`
    /// (any directory when `None`) at or after `since_ms` (Unix milliseconds), or `None` when
    /// no such log is found.
    fn running(&self, agent: Agent, directory: Option<&Self::Directory>, since_ms: i64) -> Option<AgentRun<Self::Text>>;
    /// Every prompt in the same session's log, oldest first, with the tool calls each led to;
    /// `None` when no such log is found or the agent keeps none.
    fn turns(&self, agent: Agent, directory: Option<&Self::Directory>, since_ms: i64) -> Option<Self::Turns>;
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
    /// Anything else, with its message.
    Failed(S),
}

/// What an agent said it can do when it connected.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct AgentCapabilities {
    /// It can load a session it made before (`AgentHandle::load_session`).
    pub load_session: bool,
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

/// Starts agents by key.
pub trait AgentRuntime {
    type Text: AsRef<str>;
    type Directory: ?Sized;
    type Handle: AgentHandle<Text = Self::Text, Directory = Self::Directory>;
    /// Starts the agent `key`'s adapter and connects to it. Every update goes to `sink` until
    /// the process ends.
    fn connect<K: AgentSink>(&self, key: &str, sink: K)
        -> impl core::future::Future<Output = Result<(Self::Handle, AgentCapabilities), AgentError<Self::Text>>> + Send;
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
}

impl<Id> Principal<Id> {
    pub fn allows(&self, access: Access) -> bool {
        match (self, access) {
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
    /// The private network has to allow this first; the text is the page where the user allows it.
    Consent(S),
    /// Anything else, with the tool's own message.
    Failed(S),
}

/// Makes a loopback port reachable over HTTPS from the user's own private network only (never
/// the public internet), without touching what the user set up for other addresses.
pub trait RemoteExposure {
    type Text: AsRef<str>;
    /// Exposes `port` and returns the host name it is reachable at (`pc.example.ts.net`).
    /// Calling it again for the same port keeps what is there.
    fn expose(&self, port: u16) -> Result<Self::Text, ExposeError<Self::Text>>;
    /// Removes only what `expose` set up for `port`.
    fn withdraw(&self, port: u16) -> Result<(), ExposeError<Self::Text>>;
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

/// How a client reached the host.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reach<K> {
    /// Straight to a loopback name, no proxy in between.
    Local,
    /// Through a proxy: the private network's HTTPS address, or a loopback name behind a proxy.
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
    }

    #[test]
    fn every_agent_round_trips_its_key_and_launchers() {
        for agent in Agent::ALL {
            assert_eq!(Agent::from_key(agent.key()), Some(agent));
            for name in agent.launchers() {
                assert_eq!(Agent::from_command(name), Some(agent));
            }
        }
        assert_eq!(Agent::from_key("gemini"), None);
    }

    #[test]
    fn a_launch_command_names_its_agent() {
        assert_eq!(Agent::from_command("agy --resume"), Some(Agent::Antigravity));
        assert_eq!(Agent::from_command(r"C:\tools\Claude.EXE"), Some(Agent::Claude));
        assert_eq!(Agent::from_command("/usr/local/bin/codex.cmd exec"), Some(Agent::Codex));
        assert_eq!(Agent::from_command("claude-notes"), None);
        assert_eq!(Agent::from_command("ls"), None);
        assert_eq!(Agent::from_command("   "), None);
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

/// A local repository that can be read and whose branches can be switched or created.
/// `P` is the folder type; every call after `root` takes the root it returned.
pub trait Repository<P: ?Sized> {
    type Text: AsRef<str>;
    type Root: AsRef<P>;
    type Branches: IntoIterator<Item = Branch<Self::Text>>;
    type Commits: IntoIterator<Item = Commit<Self::Text>>;
    type Files: IntoIterator<Item = FileChange<Self::Text>>;
    type Lines: IntoIterator<Item = DiffLine<Self::Text>>;
    type Hunks: IntoIterator<Item = Hunk<Self::Text, Self::Lines>>;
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
}

/// User settings as typed values. core/policy owns their defaults, limits and file
/// (`settings.json`); a module takes these values from it, never from the file.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Settings {
    pub appearance: AppearanceSettings,
    pub chat: ChatSettings,
    pub usage: UsageSettings,
    pub terminal: TerminalSettings,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct AppearanceSettings {
    /// `appearance.textSize`: the step on the screen's text-size ladder, 0 (small) to 3 (largest); 1 is the default.
    pub text_size: u32,
    pub high_contrast: bool,
    pub reduce_motion: bool,
}

/// Every session's terminal. `columns` and `rows` are the size its PTY runs at, whatever the window's
/// size: a window resize never reaches an agent, so it never redraws its screen for one; the terminal
/// view scrolls instead, and the chat is drawn from the history, not the terminal's width.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct TerminalSettings {
    /// `terminal.columns`.
    pub columns: u32,
    /// `terminal.rows`.
    pub rows: u32,
    /// `terminal.fontSize`: px of the terminal view's text, apart from the app's text-size step.
    pub font_size: u32,
    /// `terminal.lineHeight`: the terminal view's line height in % of `font_size`.
    pub line_height: u32,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct ChatSettings {
    /// `chat.historyLines`: lines the chat history archive keeps per session before it
    /// drops the oldest.
    pub history_lines: u32,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct UsageSettings {
    /// `usage.showUsed`: agent usage shows how much is used (true) or left (false).
    pub show_used: bool,
}

// The chat history protocol: plain messages any transport can carry (the desktop app's
// commands today, a socket for a phone later). Owner: the terminal module, the one writer that
// classifies and freezes turns. A reader keeps the turns it got and sends a `ChatCursor`; it gets
// back only what changed after it.

/// What a chat entry is. Decided once, by the terminal module, from the screen's layout and the
/// submission log; a reader never classifies rows itself.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum ChatEntryKind {
    /// What the user sent, from the submission log only (a chat send or Enter in the terminal).
    User,
    /// What the agent wrote: replies, tables, menus, a full screen.
    Agent,
    /// A tool call (a file read, a command run): a summary that opens to its details.
    Fold,
    /// A muted line of the agent's own (elapsed time, an interruption).
    Note,
    /// The agent's state under its editor: progress, mode, hints.
    Status,
}

/// Where something sent to the agent came from.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize), serde(rename_all = "snake_case"))]
pub enum ChatOrigin {
    /// Typed in the terminal view and sent with Enter.
    Terminal,
    /// Sent from the chat composer.
    Chat,
    /// Sent by the app itself: an agent launch command, a model or effort switch.
    Engine,
}

/// Exactly what was written to the agent for a user entry, and who sent it, so a view can show,
/// tidy or hide each kind without working it out from the screen again.
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatInput<Text> {
    pub origin: ChatOrigin,
    pub text: Text,
}

/// One entry of a turn. `rows` are the terminal rows it was drawn on; a fold shows its first
/// `heading` rows as the summary and the rest as its details. `line` is the session line of its
/// first row. What a fold or note stands for (the files read, the commands run) is not on the
/// screen; the turn's tool calls are read from the agent's own log on request (`AgentCall`).
#[derive(Clone, PartialEq, Eq, Debug)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ChatEntry<Rows, Shape, Text> {
    pub kind: ChatEntryKind,
    /// How it is laid out (prose, a fixed grid, a menu); rendering only.
    pub shape: Shape,
    /// For a user entry: the submission's number, in send order for the session.
    pub turn: Option<u64>,
    pub line: u64,
    pub rows: Rows,
    pub heading: u32,
    /// For a user entry: what was sent and where from.
    pub input: Option<ChatInput<Text>>,
}

/// A frozen turn: a submission and everything the agent wrote for it, classified once and never
/// changed. `id` counts freezes and is never reused. `seq` is the submission's number (None for
/// output from before the first submission).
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
    /// The active control alone can change while the conversation stays in place.
    #[cfg_attr(feature = "serde", serde(default, skip_serializing_if = "Option::is_none"))]
    pub interaction: Option<Tail>,
}
