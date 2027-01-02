//! User settings: the one list of keys with their defaults and limits, how `settings.json`
//! is read and written, and the live store that modules subscribe to.
//!
//! Adding a setting: a row in [`KEYS`] (and, when modules read it typed, a field in
//! `loom_contract::Settings` and a line in [`typed`]), then a row in the screen's table
//! (`SPECS` and a place in `GROUPS`, `ui/shared/settingsCatalog.ts`). A per-agent setting
//! ([`Kind::PerAgent`]) and a text ([`Kind::Text`]) are not in `Settings`: modules ask the store for them.

use loom_contract::{AppSettings, AppearanceSettings, ChatSettings, GitSettings, LinkSettings, NoticeGrade, NoticeKind, NotificationSettings, Settings, TerminalSettings, UsageSettings};
mod acp;
pub use acp::{ACP_TEMPLATE, AcpFile, acp_schema};
use serde::Serialize;
use serde_json::{Map, Value};
use std::sync::Mutex;

/// ACP model IDs excluded from the picker, keyed by provider.
pub fn excluded_models(agent: &str) -> &'static [String] {
    static MODELS: std::sync::LazyLock<std::collections::BTreeMap<String, Vec<String>>> =
        std::sync::LazyLock::new(|| {
            serde_json::from_str(include_str!("../excluded-models.json")).expect("invalid excluded-models.json")
        });
    MODELS.get(agent).map_or(&[], Vec::as_slice)
}

/// Format version written to settings.json. Bump it together with a step in `migrate`.
pub const VERSION: u64 = 1;

/// Keep an unused ACP connection warm for five minutes.
pub const AGENT_IDLE_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(300);

/// How long direct input on any connected UI counts as recent for this host.
pub const USER_ACTIVE_WINDOW: std::time::Duration = std::time::Duration::from_secs(60);

/// The language the user works in: picks which shipped preset a new user starts from (default `ko`), and is told to agents the app itself asks.
pub const LANGUAGE: &str = "language";
/// Start in the tray when the user signs in to the computer (default true).
pub const APP_AUTOSTART: &str = "app.autostart";
/// What a desktop that is behind updates to when the user syncs it: `latest`, the latest published
/// release, or `highest`, the release of the highest version any of the user's desktops runs.
pub const APP_SYNC_TO: &str = "app.syncTo";
/// The words of [`APP_SYNC_TO`].
pub const SYNC_LATEST: &str = "latest";
pub const SYNC_HIGHEST: &str = "highest";
/// Lines an agent session's chat history keeps (default 20000).
pub const CHAT_HISTORY_LINES: &str = "chat.historyLines";
/// Show input token count under each agent response (default true).
pub const CHAT_SHOW_INPUT_TOKENS: &str = "chat.showInputTokens";
/// Show output token count under each agent response (default true).
pub const CHAT_SHOW_OUTPUT_TOKENS: &str = "chat.showOutputTokens";
/// Show prompt cache hit rate under each agent response (default true).
pub const CHAT_SHOW_CACHE_HIT: &str = "chat.showCacheHit";
/// Show completion timestamp under every agent response (default false; last response always shown).
pub const CHAT_SHOW_TIMESTAMP: &str = "chat.showTimestamp";
/// Collapse agent thoughts instead of showing them inline (default true).
pub const CHAT_FOLD_THOUGHT: &str = "chat.foldThought";
/// Group and collapse read tool calls (default true).
pub const CHAT_FOLD_READ: &str = "chat.foldRead";
/// Group and collapse search tool calls (default true).
pub const CHAT_FOLD_SEARCH: &str = "chat.foldSearch";
/// Group and collapse edit tool calls (default true).
pub const CHAT_FOLD_EDIT: &str = "chat.foldEdit";
/// Group and collapse execute tool calls (default true).
pub const CHAT_FOLD_EXECUTE: &str = "chat.foldExecute";
/// Group and collapse other tool calls (default true).
pub const CHAT_FOLD_OTHER: &str = "chat.foldOther";
pub const CHAT_PEERS_AFTER_IDLE: &str = "chat.peersAfterIdle";
/// Agent usage shows used (true) or remaining (false, the default).
pub const USAGE_SHOW_USED: &str = "usage.showUsed";
/// Automatically poll agent quota on a schedule (default true).
pub const USAGE_AUTO_POLL: &str = "usage.autoPoll";
/// Minutes between automatic quota refreshes while the user is active (default 2).
pub const USAGE_ACTIVE_POLL_MINUTES: &str = "usage.activePollMinutes";
/// Minutes between automatic quota refreshes while the user is inactive (default 20).
pub const USAGE_IDLE_POLL_MINUTES: &str = "usage.idlePollMinutes";
/// The mode each agent's sessions open in, by agent key: a value of the agent's own `mode`
/// option (its permission mode). Missing or empty: the mode the agent starts in by itself.
pub const AGENTS_PERMISSION_MODE: &str = "agents.permissionMode";
/// The user's answer, by agent key, to adding the rule that lets `xhana` run without asking to the
/// agent's own rules file: `declined` stops the offer. Missing or empty: it may be offered.
pub const AGENTS_XHANA_RULE: &str = "agents.xhanaRule";
/// The account each agent's new sessions sign in with, by agent key: its number (`1` for
/// `claude:1`). Missing, empty or not a number: the agent's own.
pub const AGENTS_ACCOUNT: &str = "agents.account";
/// What the user has `on` or `off` on this computer: an agent by its key, or one of its models
/// (`claude/opus`). Missing or empty: an agent as its adapter has it, a model on. What is off is left
/// out of the model picker, and an agent's usage out of the status bar and `xhana quota` too; a
/// session or a preset that names it goes on.
pub const AGENTS_SHOWN: &str = "agents.shown";
/// When the app last ran each agent's install line to its end, by agent key: Unix milliseconds.
/// Missing or empty: not through the app.
pub const AGENTS_UPDATED: &str = "agents.updated";
/// Relay on this computer: a session stopped at its usage limit goes on with another account, and
/// `xhana relay` sets which. Off: neither happens.
pub const AGENTS_RELAY: &str = "agents.relay";
/// Where each agent's new sessions relay to at their usage limit, by agent key: an account key of
/// any agent (`claude`, `codex:1`), the model to run on there after it when one is picked
/// (`codex:1/gpt-5/high`). Missing or empty: none. `agent_session` reads the word.
pub const AGENTS_RELAY_TARGET: &str = "agents.relayTarget";
/// Where a relayed session goes on: `same` (its own tab) or `new` (a new tab beside it, the old
/// one left as it stopped).
pub const AGENTS_RELAY_SESSION: &str = "agents.relaySession";
/// The words of [`AGENTS_RELAY_SESSION`].
pub const RELAY_SAME: &str = "same";
pub const RELAY_NEW: &str = "new";
/// How many of its last turns a session handed to another account gets, unless `xhana relay
/// --turn` says otherwise.
pub const AGENTS_RELAY_TURNS: &str = "agents.relayTurns";
/// The shell a new terminal tab opens: a program's name or its path. Empty: the one this computer picks
/// (`local_shell`).
pub const TERMINAL_SHELL: &str = "terminal.shell";
/// Rows every terminal runs at, whatever the window's height.
pub const TERMINAL_ROWS: &str = "terminal.rows";
/// Px of the terminal view's text (default 14); the app's text-size step leaves it alone.
pub const TERMINAL_FONT_SIZE: &str = "terminal.fontSize";
/// The terminal view's line height in % of its font size (default 160). Box drawing and tables
/// join up only when it matches the font's own glyph height, which differs by device.
pub const TERMINAL_LINE_HEIGHT: &str = "terminal.lineHeight";

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Kind {
    /// A whole number kept within `min..=max`.
    Count { min: u32, max: u32, default: u32 },
    Toggle { default: bool },
    /// One of a fixed list of words.
    Choice { choices: &'static [&'static str], default: &'static str },
    /// One line of at most `max` bytes, spaces around it left out; empty by default.
    Text { max: usize },
    /// A word per agent key: an object `{ "<agent>": "<word>" }`. The file's entries go over the
    /// defaults one by one, and an edit changes only the entries it names. A word is one of
    /// `choices`, or any of at most [`WORD_MAX`] bytes when `choices` is empty; empty clears what
    /// the default sets.
    PerAgent {
        choices: &'static [&'static str],
        #[serde(serialize_with = "as_object")]
        default: &'static [(&'static str, &'static str)],
    },
}

/// The longest word a [`Kind::PerAgent`] entry holds.
pub const WORD_MAX: usize = 128;

fn as_object<S: serde::Serializer>(pairs: &&'static [(&'static str, &'static str)], to: S) -> Result<S::Ok, S::Error> {
    to.collect_map(pairs.iter().copied())
}

/// One setting. `key` is dotted: `chat.historyLines` is `{"chat":{"historyLines":…}}` in the file.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Key {
    pub key: &'static str,
    #[serde(flatten)]
    pub kind: Kind,
}

/// Color theme: `"dark"` (default) or `"light"`.
pub const THEME: &str = "appearance.theme";
/// Step on the text-size ladder: 0 small, 1 default, 2 large, 3 largest (the screen names them).
pub const TEXT_SIZE: &str = "appearance.textSize";
pub const HIGH_CONTRAST: &str = "appearance.highContrast";
pub const REDUCE_MOTION: &str = "appearance.reduceMotion";
/// User file/folder icon rule overrides serialized as compact JSON (`{"*.css.ts":"css","src/":"folder-src"}`).
pub const FILE_ICONS: &str = "appearance.fileIcons";
/// Where a clicked web address opens: the system browser (true) or the preview pane (false, default).
pub const LINKS_WEB_IN_BROWSER: &str = "links.webInBrowser";
/// Fetch from the remote on a schedule while a Git screen is shown, and the minutes between two.
pub const GIT_AUTO_FETCH: &str = "git.autoFetch";
pub const GIT_AUTO_FETCH_MINUTES: &str = "git.autoFetchMinutes";
pub const NOTIFICATIONS_QUOTA_RESET: &str = "notifications.quotaReset";
pub const NOTIFICATIONS_TASK_COMPLETE: &str = "notifications.taskComplete";
pub const NOTIFICATIONS_WAITING_ON_USER: &str = "notifications.waitingOnUser";
pub const NOTIFICATIONS_QUIET_HOURS: &str = "notifications.quietHours";
pub const NOTIFICATIONS_QUIET_START: &str = "notifications.quietStart";
pub const NOTIFICATIONS_QUIET_END: &str = "notifications.quietEnd";
pub const NOTIFICATIONS_AGENT_IGNORES_QUIET: &str = "notifications.agentIgnoresQuiet";

const FOLD_CHOICES: &[&str] = &["show", "fold", "hide"];
const CHAT_FOLD_KEYS: &[&str] = &[
    CHAT_FOLD_THOUGHT,
    CHAT_FOLD_READ,
    CHAT_FOLD_SEARCH,
    CHAT_FOLD_EDIT,
    CHAT_FOLD_EXECUTE,
    CHAT_FOLD_OTHER,
];

pub const KEYS: &[Key] = &[
    Key { key: LANGUAGE, kind: Kind::Choice { choices: &["ko", "en"], default: "ko" } },
    Key { key: APP_AUTOSTART, kind: Kind::Toggle { default: true } },
    Key { key: APP_SYNC_TO, kind: Kind::Choice { choices: &[SYNC_LATEST, SYNC_HIGHEST], default: SYNC_LATEST } },
    Key { key: THEME, kind: Kind::Choice { choices: &["dark", "light"], default: "dark" } },
    Key { key: TEXT_SIZE, kind: Kind::Count { min: 0, max: 3, default: 1 } },
    Key { key: HIGH_CONTRAST, kind: Kind::Toggle { default: false } },
    Key { key: REDUCE_MOTION, kind: Kind::Toggle { default: false } },
    Key { key: FILE_ICONS, kind: Kind::Text { max: 16_384 } },
    Key { key: CHAT_HISTORY_LINES, kind: Kind::Count { min: 500, max: 100_000, default: 20_000 } },
    Key { key: CHAT_SHOW_INPUT_TOKENS, kind: Kind::Toggle { default: true } },
    Key { key: CHAT_SHOW_OUTPUT_TOKENS, kind: Kind::Toggle { default: true } },
    Key { key: CHAT_SHOW_CACHE_HIT, kind: Kind::Toggle { default: true } },
    Key { key: CHAT_SHOW_TIMESTAMP, kind: Kind::Toggle { default: false } },
    Key { key: CHAT_FOLD_THOUGHT, kind: Kind::Choice { choices: FOLD_CHOICES, default: "fold" } },
    Key { key: CHAT_FOLD_READ, kind: Kind::Choice { choices: FOLD_CHOICES, default: "fold" } },
    Key { key: CHAT_FOLD_SEARCH, kind: Kind::Choice { choices: FOLD_CHOICES, default: "fold" } },
    Key { key: CHAT_FOLD_EDIT, kind: Kind::Choice { choices: FOLD_CHOICES, default: "fold" } },
    Key { key: CHAT_FOLD_EXECUTE, kind: Kind::Choice { choices: FOLD_CHOICES, default: "fold" } },
    Key { key: CHAT_FOLD_OTHER, kind: Kind::Choice { choices: FOLD_CHOICES, default: "fold" } },
    Key { key: CHAT_PEERS_AFTER_IDLE, kind: Kind::Toggle { default: true } },
    Key { key: LINKS_WEB_IN_BROWSER, kind: Kind::Toggle { default: false } },
    Key { key: GIT_AUTO_FETCH, kind: Kind::Toggle { default: true } },
    Key { key: GIT_AUTO_FETCH_MINUTES, kind: Kind::Count { min: 1, max: 120, default: 3 } },
    Key { key: USAGE_SHOW_USED, kind: Kind::Toggle { default: false } },
    Key { key: USAGE_AUTO_POLL, kind: Kind::Toggle { default: true } },
    Key { key: USAGE_ACTIVE_POLL_MINUTES, kind: Kind::Count { min: 2, max: 60, default: 2 } },
    Key { key: USAGE_IDLE_POLL_MINUTES, kind: Kind::Count { min: 2, max: 240, default: 20 } },
    // Antigravity opens in `default`, which asks before every edit outside its trusted folders.
    Key { key: AGENTS_PERMISSION_MODE, kind: Kind::PerAgent { choices: &[], default: &[("antigravity", "auto")] } },
    Key { key: AGENTS_XHANA_RULE, kind: Kind::PerAgent { choices: &["declined"], default: &[] } },
    Key { key: AGENTS_ACCOUNT, kind: Kind::PerAgent { choices: &[], default: &[] } },
    Key { key: AGENTS_SHOWN, kind: Kind::PerAgent { choices: &["on", "off"], default: &[] } },
    Key { key: AGENTS_UPDATED, kind: Kind::PerAgent { choices: &[], default: &[] } },
    Key { key: AGENTS_RELAY, kind: Kind::Toggle { default: false } },
    Key { key: AGENTS_RELAY_TARGET, kind: Kind::PerAgent { choices: &[], default: &[] } },
    Key { key: AGENTS_RELAY_SESSION, kind: Kind::Choice { choices: &[RELAY_SAME, RELAY_NEW], default: RELAY_SAME } },
    Key { key: AGENTS_RELAY_TURNS, kind: Kind::Count { min: 1, max: 100, default: 5 } },
    Key { key: TERMINAL_SHELL, kind: Kind::Text { max: 1024 } },
    Key { key: TERMINAL_ROWS, kind: Kind::Count { min: 12, max: 120, default: 70 } },
    Key { key: TERMINAL_FONT_SIZE, kind: Kind::Count { min: 10, max: 32, default: 14 } },
    Key { key: TERMINAL_LINE_HEIGHT, kind: Kind::Count { min: 100, max: 250, default: 160 } },
    Key { key: NOTIFICATIONS_QUOTA_RESET, kind: Kind::Toggle { default: true } },
    Key { key: NOTIFICATIONS_TASK_COMPLETE, kind: Kind::Toggle { default: false } },
    // On: a pipeline stopped for a person is the one signal of it, and it goes once per wait.
    Key { key: NOTIFICATIONS_WAITING_ON_USER, kind: Kind::Toggle { default: true } },
    Key { key: NOTIFICATIONS_QUIET_HOURS, kind: Kind::Toggle { default: false } },
    Key { key: NOTIFICATIONS_QUIET_START, kind: Kind::Count { min: 0, max: 1439, default: 1320 } },
    Key { key: NOTIFICATIONS_QUIET_END, kind: Kind::Count { min: 0, max: 1439, default: 480 } },
    Key { key: NOTIFICATIONS_AGENT_IGNORES_QUIET, kind: Kind::Toggle { default: false } },
];

/// True when `minute` (from midnight on the host's clock) falls inside the user's quiet hours.
pub fn is_quiet(settings: NotificationSettings, minute: u32) -> bool {
    if !settings.quiet_hours || settings.quiet_start == settings.quiet_end {
        return false;
    }
    if settings.quiet_start < settings.quiet_end {
        minute >= settings.quiet_start && minute < settings.quiet_end
    } else {
        minute >= settings.quiet_start || minute < settings.quiet_end
    }
}

/// Whether a notification goes out now, by who wanted it: what the user asked for always goes; an
/// agent's goes unless it is quiet hours and the user keeps agents to them; what the system sends on
/// its own goes when its kind's toggle is on, outside quiet hours, and, for a finished turn, only to
/// a user who is not at a screen (`user_active`). `minute` is from midnight on the host's clock.
pub fn admits(settings: NotificationSettings, kind: NoticeKind, grade: NoticeGrade, minute: u32, user_active: bool) -> bool {
    let quiet = is_quiet(settings, minute);
    match grade {
        NoticeGrade::Asked => true,
        NoticeGrade::Agent => !quiet || settings.agent_ignores_quiet,
        NoticeGrade::Ambient => {
            let on = match kind {
                NoticeKind::QuotaReset => settings.quota_reset,
                NoticeKind::TaskComplete => settings.task_complete && !user_active,
                NoticeKind::Waiting => settings.waiting_on_user,
                NoticeKind::Test | NoticeKind::Agent => true,
            };
            on && !quiet
        }
    }
}

fn find(key: &str) -> Option<&'static Key> {
    KEYS.iter().find(|k| k.key == key)
}

fn default_value(key: &Key) -> Value {
    match key.kind {
        Kind::Count { default, .. } => default.into(),
        Kind::Toggle { default } => default.into(),
        Kind::Choice { default, .. } => default.into(),
        Kind::Text { .. } => "".into(),
        Kind::PerAgent { default, .. } => default.iter().map(|&(agent, word)| (agent.to_owned(), Value::from(word))).collect::<Map<_, _>>().into(),
    }
}

/// The value kept for `key`, or None when it has the wrong type. Counts outside the limits
/// are pulled to the nearest limit.
fn check(key: &Key, value: &Value) -> Option<Value> {
    match key.kind {
        Kind::Count { min, max, .. } => {
            let n = value.as_i64().or_else(|| value.as_f64().filter(|f| f.is_finite()).map(|f| f.round() as i64))?;
            Some(n.clamp(min as i64, max as i64).into())
        }
        Kind::Toggle { .. } => value.as_bool().map(Value::from),
        Kind::Choice { choices, .. } => value.as_str().filter(|w| choices.contains(w)).map(Value::from),
        Kind::Text { max } => value.as_str().map(str::trim).filter(|t| t.len() <= max && !t.contains(char::is_control)).map(Value::from),
        Kind::PerAgent { choices, .. } => {
            let entries = value.as_object()?;
            let fits = |w: &str| w.is_empty() || if choices.is_empty() { w.len() <= WORD_MAX } else { choices.contains(&w) };
            let word = |v: &Value| v.as_str().filter(|w| fits(w)).map(Value::from);
            entries.iter().map(|(agent, v)| Some((agent.clone(), word(v)?))).collect::<Option<Map<_, _>>>().map(Value::from)
        }
    }
}

/// `key`'s value in `document`: checked, a missing or mistyped one its default; a per-agent
/// one the file's entries over the defaults.
fn resolve(key: &Key, document: &Value) -> Value {
    let found = document.pointer(&pointer(key.key)).and_then(|v| check(key, v));
    match (key.kind, found) {
        (Kind::PerAgent { .. }, Some(Value::Object(entries))) => {
            let mut merged = default_value(key);
            merged.as_object_mut().unwrap().extend(entries);
            merged
        }
        (_, Some(value)) => value,
        (_, None) => default_value(key),
    }
}

fn pointer(key: &str) -> String {
    key.split('.').fold(String::new(), |path, part| path + "/" + part)
}

/// Puts `value` at the dotted `key`, making objects on the way (a non-object in the way is replaced).
fn place(document: &mut Value, key: &str, value: Value) {
    let mut node = document;
    for part in key.split('.') {
        if !node.is_object() {
            *node = Value::Object(Map::new());
        }
        node = node.as_object_mut().unwrap().entry(part).or_insert(Value::Null);
    }
    *node = value;
}

/// Brings an older file's layout up to [`VERSION`]. A newer file is read as it is: keys this
/// build doesn't know stay in the file untouched.
fn migrate(document: &mut Value) {
    if !document.is_object() {
        *document = Value::Object(Map::new());
    }
    let version = document.get("version").and_then(Value::as_u64).unwrap_or(0);
    // Version 0 (no field) has the same layout as 1.
    if version < VERSION {
        document["version"] = VERSION.into();
    }
    // Legacy boolean chat.fold* values upgrade to `"fold"` (true) or `"show"` (false).
    for key in CHAT_FOLD_KEYS {
        if let Some(folded) = document.pointer(&pointer(key)).and_then(Value::as_bool) {
            place(document, key, Value::from(if folded { "fold" } else { "show" }));
        }
    }
}

/// Every known key's checked value; a missing or mistyped one is its default.
fn values(document: &Value) -> Map<String, Value> {
    KEYS.iter().map(|key| (key.key.to_owned(), resolve(key, document))).collect()
}

fn count(values: &Map<String, Value>, key: &str) -> u32 {
    values.get(key).and_then(Value::as_u64).unwrap_or(0) as u32
}

fn toggle(values: &Map<String, Value>, key: &str) -> bool {
    values.get(key).and_then(Value::as_bool).unwrap_or(false)
}

/// The checked word of a [`Kind::Choice`] key, as the one in its list.
fn choice(values: &Map<String, Value>, key: &str) -> &'static str {
    let Some(Key { kind: Kind::Choice { choices, default }, .. }) = find(key) else { return "" };
    let word = values.get(key).and_then(Value::as_str);
    choices.iter().copied().find(|c| Some(*c) == word).unwrap_or(default)
}

/// The typed settings of checked values.
fn typed(values: &Map<String, Value>) -> Settings {
    Settings {
        language: choice(values, LANGUAGE),
        app: AppSettings { autostart: toggle(values, APP_AUTOSTART) },
        appearance: AppearanceSettings {
            theme: choice(values, THEME),
            text_size: count(values, TEXT_SIZE),
            high_contrast: toggle(values, HIGH_CONTRAST),
            reduce_motion: toggle(values, REDUCE_MOTION),
        },
        chat: ChatSettings {
            history_lines: count(values, CHAT_HISTORY_LINES),
            show_input_tokens: toggle(values, CHAT_SHOW_INPUT_TOKENS),
            show_output_tokens: toggle(values, CHAT_SHOW_OUTPUT_TOKENS),
            show_cache_hit: toggle(values, CHAT_SHOW_CACHE_HIT),
            show_timestamp: toggle(values, CHAT_SHOW_TIMESTAMP),
            fold_thought: choice(values, CHAT_FOLD_THOUGHT),
            fold_read: choice(values, CHAT_FOLD_READ),
            fold_search: choice(values, CHAT_FOLD_SEARCH),
            fold_edit: choice(values, CHAT_FOLD_EDIT),
            fold_execute: choice(values, CHAT_FOLD_EXECUTE),
            fold_other: choice(values, CHAT_FOLD_OTHER),
            peers_after_idle: toggle(values, CHAT_PEERS_AFTER_IDLE),
        },
        usage: UsageSettings {
            show_used: toggle(values, USAGE_SHOW_USED),
            auto_poll: toggle(values, USAGE_AUTO_POLL),
            active_poll_minutes: count(values, USAGE_ACTIVE_POLL_MINUTES),
            idle_poll_minutes: count(values, USAGE_IDLE_POLL_MINUTES),
        },
        terminal: TerminalSettings {
            rows: count(values, TERMINAL_ROWS),
            font_size: count(values, TERMINAL_FONT_SIZE),
            line_height: count(values, TERMINAL_LINE_HEIGHT),
        },
        links: LinkSettings { web_in_browser: toggle(values, LINKS_WEB_IN_BROWSER) },
        git: GitSettings {
            auto_fetch: toggle(values, GIT_AUTO_FETCH),
            auto_fetch_minutes: count(values, GIT_AUTO_FETCH_MINUTES),
        },
        notifications: NotificationSettings {
            quota_reset: toggle(values, NOTIFICATIONS_QUOTA_RESET),
            task_complete: toggle(values, NOTIFICATIONS_TASK_COMPLETE),
            waiting_on_user: toggle(values, NOTIFICATIONS_WAITING_ON_USER),
            quiet_hours: toggle(values, NOTIFICATIONS_QUIET_HOURS),
            quiet_start: count(values, NOTIFICATIONS_QUIET_START),
            quiet_end: count(values, NOTIFICATIONS_QUIET_END),
            agent_ignores_quiet: toggle(values, NOTIFICATIONS_AGENT_IGNORES_QUIET),
        },
    }
}

/// Settings from a settings.json document (missing keys, wrong types and unknown keys are fine).
pub fn read(document: &Value) -> Settings {
    let mut document = document.clone();
    migrate(&mut document);
    typed(&values(&document))
}

pub fn defaults() -> Settings {
    read(&Value::Null)
}

/// What the settings screen shows: every key's value (flat, dotted keys), the key list with
/// limits, and why the file wasn't used if it wasn't.
#[derive(Clone, Debug, Serialize)]
pub struct View {
    pub acp_problem: Option<&'static str>,
    pub values: Map<String, Value>,
    pub keys: &'static [Key],
    /// `FORMAT` (the file isn't JSON; saving replaces it) or `READ`; defaults are in use.
    pub problem: Option<&'static str>,
}

type Listener = Box<dyn Fn(&Settings) + Send + Sync>;

struct State {
    /// The file as read, unknown keys included, so a save keeps them.
    document: Value,
    settings: Settings,
    problem: Option<&'static str>,
}

/// The app's one live settings store. Modules fetch from it themselves (policy subscription,
/// 6-2): `loom_policy::store().current().chat.history_lines`, or [`Store::subscribe`] to hear
/// changes. Until the app has loaded settings.json it holds the defaults.
pub fn store() -> &'static Store {
    static STORE: std::sync::OnceLock<Store> = std::sync::OnceLock::new();
    STORE.get_or_init(Store::default)
}

/// Live settings. The app loads it once from settings.json and saves edits through it;
/// modules read [`Store::current`] or [`Store::subscribe`] and never open the file.
pub struct Store {
    acp: Mutex<acp::Config>,
    state: Mutex<State>,
    listeners: Mutex<Vec<Listener>>,
}

impl Default for Store {
    fn default() -> Self {
        let mut document = Value::Null;
        migrate(&mut document);
        Store {
            acp: Mutex::default(),
            state: Mutex::new(State { settings: read(&document), document, problem: None }),
            listeners: Mutex::new(Vec::new()),
        }
    }
}

impl Store {
    /// Takes the file's content (`Value::Null` when there is no file yet). Notifies subscribers.
    pub fn load(&self, file: Result<Value, &'static str>) {
        let (mut document, problem) = match file {
            Ok(document) => (document, None),
            Err(problem) => (Value::Null, Some(problem)),
        };
        migrate(&mut document);
        let settings = read(&document);
        *self.state.lock().unwrap() = State { document, settings, problem };
        self.notify(settings);
    }

    pub fn current(&self) -> Settings {
        self.state.lock().unwrap().settings
    }

    /// The shell a new terminal tab opens ([`TERMINAL_SHELL`]); empty: the one this computer picks.
    pub fn terminal_shell(&self) -> String {
        let shell = resolve(find(TERMINAL_SHELL).unwrap(), &self.state.lock().unwrap().document);
        shell.as_str().unwrap_or_default().to_owned()
    }

    /// The word the per-agent setting `key` holds for `agent`; None when it holds none or an empty one.
    fn word(&self, key: &str, agent: &str) -> Option<String> {
        let state = self.state.lock().unwrap();
        let words = resolve(find(key).unwrap(), &state.document);
        words.get(agent).and_then(Value::as_str).map(str::trim).filter(|w| !w.is_empty()).map(str::to_owned)
    }

    /// The mode `agent`'s sessions open in ([`AGENTS_PERMISSION_MODE`]); None: the agent's own.
    pub fn permission_mode(&self, agent: &str) -> Option<String> {
        self.word(AGENTS_PERMISSION_MODE, agent)
    }

    /// The account number `agent`'s new sessions sign in with: the settings' `agents.account`.
    pub fn account(&self, agent: &str) -> u8 {
        self.word(AGENTS_ACCOUNT, agent).and_then(|n| n.parse().ok()).unwrap_or(0)
    }

    /// Whether the user has `agent` on or off ([`AGENTS_SHOWN`]); None: neither.
    pub fn on(&self, agent: &str) -> Option<bool> {
        self.word(AGENTS_SHOWN, agent).map(|w| w == "on")
    }

    /// When the app last ran `agent`'s install line to its end ([`AGENTS_UPDATED`]), in Unix milliseconds.
    pub fn updated(&self, agent: &str) -> Option<i64> {
        self.word(AGENTS_UPDATED, agent).and_then(|at| at.parse().ok())
    }

    /// Whether relay is on here ([`AGENTS_RELAY`]).
    pub fn relay(&self) -> bool {
        let state = self.state.lock().unwrap();
        toggle(&values(&state.document), AGENTS_RELAY)
    }

    /// Where `agent`'s new sessions relay to at their usage limit: the settings'
    /// `agents.relayTarget`, as written. None when it names none.
    pub fn relay_target(&self, agent: &str) -> Option<String> {
        self.word(AGENTS_RELAY_TARGET, agent)
    }

    /// How many last turns a handed-over conversation gets ([`AGENTS_RELAY_TURNS`]).
    pub fn relay_turns(&self) -> u32 {
        let state = self.state.lock().unwrap();
        count(&values(&state.document), AGENTS_RELAY_TURNS)
    }

    /// Where a relayed session goes on ([`AGENTS_RELAY_SESSION`]): `same` or `new`.
    pub fn relay_session(&self) -> &'static str {
        let state = self.state.lock().unwrap();
        choice(&values(&state.document), AGENTS_RELAY_SESSION)
    }

    pub fn view(&self) -> View {
        let state = self.state.lock().unwrap();
        let acp = self.acp.lock().unwrap();
        View { values: values(&state.document), keys: KEYS, problem: state.problem, acp_problem: acp.problem }
    }

    /// Calls `listener` now with the current settings and again after every load or save.
    /// A listener must not subscribe from inside its call.
    pub fn subscribe(&self, listener: impl Fn(&Settings) + Send + Sync + 'static) {
        let mut listeners = self.listeners.lock().unwrap();
        listener(&self.current());
        listeners.push(Box::new(listener));
    }

    /// Applies `changes` (dotted key → value), hands the whole new document to `persist`, and
    /// only when that succeeds makes it current and notifies subscribers. An unknown key is
    /// refused with `KEY`, a wrong type with `VALUE`; counts are kept within their limits.
    pub fn edit<E: From<&'static str>>(
        &self,
        changes: Map<String, Value>,
        persist: impl FnOnce(&Value) -> Result<(), E>,
    ) -> Result<View, E> {
        let settings = {
            let mut state = self.state.lock().unwrap();
            let mut document = state.document.clone();
            for (key, value) in &changes {
                let known = find(key).ok_or("KEY")?;
                let mut value = check(known, value).ok_or("VALUE")?;
                if let (Kind::PerAgent { .. }, Some(Value::Object(kept))) = (known.kind, document.pointer(&pointer(key)).and_then(|v| check(known, v))) {
                    let mut entries = kept;
                    entries.extend(value.as_object().cloned().unwrap_or_default());
                    value = entries.into();
                }
                place(&mut document, key, value);
            }
            persist(&document)?;
            state.settings = read(&document);
            state.document = document;
            state.problem = None;
            state.settings
        };
        self.notify(settings);
        Ok(self.view())
    }

    fn notify(&self, settings: Settings) {
        for listener in self.listeners.lock().unwrap().iter() {
            listener(&settings);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn changes(value: Value) -> Map<String, Value> {
        value.as_object().unwrap().clone()
    }

    #[test]
    fn defaults_when_missing_or_mistyped() {
        assert_eq!(defaults().chat.history_lines, 20_000);
        assert!(!defaults().usage.show_used);
        assert!(defaults().usage.auto_poll);
        assert_eq!(defaults().terminal, TerminalSettings { rows: 70, font_size: 14, line_height: 160 });
        assert_eq!(read(&json!({"terminal":{"rows":40}})).terminal.rows, 40);
        let settings = read(&json!({"chat": {"historyLines": "lots"}, "usage": {"showUsed": 1}}));
        assert_eq!(settings, defaults());
        assert_eq!(read(&json!([1, 2])), defaults());
        assert_eq!(read(&json!({"chat": 3})), defaults());
    }

    #[test]
    fn the_language_is_one_of_its_choices() {
        assert_eq!(defaults().language, "ko");
        assert_eq!(read(&json!({"language": "en"})).language, "en");
        assert_eq!(read(&json!({"language": "xx"})).language, "ko");
        let store = Store::default();
        assert!(store.edit(changes(json!({"language": "xx"})), |_| Ok::<_, &str>(())).is_err());
        store.edit(changes(json!({"language": "en"})), |_| Ok::<_, &str>(())).unwrap();
        assert_eq!(store.current().language, "en");
    }

    #[test]
    fn appearance_settings_are_independent() {
        let settings = read(&json!({"appearance":{"theme":"light","textSize":2,"highContrast":true}}));
        assert_eq!(settings.appearance.theme, "light");
        assert_eq!(settings.appearance.text_size, 2);
        assert!(settings.appearance.high_contrast && !settings.appearance.reduce_motion);
        assert_eq!(defaults().appearance.theme, "dark");
        assert_eq!(read(&json!({"appearance":{"theme":"neon"}})).appearance.theme, "dark");
        assert_eq!(defaults().appearance.text_size, 1);
        assert_eq!(read(&json!({"appearance":{"textSize":9}})).appearance.text_size, 3);
    }


    #[test]
    fn counts_stay_within_limits() {
        assert_eq!(read(&json!({"chat": {"historyLines": 12}})).chat.history_lines, 500);
        assert_eq!(read(&json!({"chat": {"historyLines": -4}})).chat.history_lines, 500);
        assert_eq!(read(&json!({"chat": {"historyLines": 9e9}})).chat.history_lines, 100_000);
        assert_eq!(read(&json!({"chat": {"historyLines": 7000.4}})).chat.history_lines, 7_000);
    }

    #[test]
    fn edit_keeps_unknown_keys_and_writes_nested() {
        let store = Store::default();
        store.load(Ok(json!({"version": 1, "chat": {"historyLines": 800, "later": true}, "theme": "x"})));
        let mut written = Value::Null;
        let view = store
            .edit(changes(json!({"chat.historyLines": 9000, "usage.showUsed": true})), |doc| {
                written = doc.clone();
                Ok::<_, &str>(())
            })
            .unwrap();
        assert_eq!(written, json!({"version": 1, "chat": {"historyLines": 9000, "later": true}, "theme": "x", "usage": {"showUsed": true}}));
        assert_eq!(view.values["chat.historyLines"], 9000);
        assert_eq!(store.current().chat.history_lines, 9000);
        assert!(store.current().usage.show_used);
    }

    #[test]
    fn edit_refuses_unknown_key_and_wrong_type() {
        let store = Store::default();
        let ok = |_: &Value| Ok::<_, &str>(());
        assert_eq!(store.edit(changes(json!({"chat.nope": 1})), ok).unwrap_err(), "KEY");
        assert_eq!(store.edit(changes(json!({"usage.showUsed": "yes"})), ok).unwrap_err(), "VALUE");
        assert_eq!(store.current(), defaults());
    }

    #[test]
    fn failed_save_changes_nothing() {
        let store = Store::default();
        let result = store.edit(changes(json!({"chat.historyLines": 900})), |_| Err("WRITE"));
        assert_eq!(result.unwrap_err(), "WRITE");
        assert_eq!(store.current(), defaults());
    }

    #[test]
    fn subscribers_hear_now_and_after_each_change() {
        let store = Store::default();
        let seen = Arc::new(AtomicU32::new(0));
        let sink = seen.clone();
        store.subscribe(move |s| sink.store(s.chat.history_lines, Ordering::SeqCst));
        assert_eq!(seen.load(Ordering::SeqCst), 20_000);
        store.edit(changes(json!({"chat.historyLines": 1234})), |_| Ok::<_, &str>(())).unwrap();
        assert_eq!(seen.load(Ordering::SeqCst), 1_234);
        store.load(Ok(json!({"chat": {"historyLines": 600}})));
        assert_eq!(seen.load(Ordering::SeqCst), 600);
    }


    #[test]
    fn broken_file_reports_and_uses_defaults() {
        let store = Store::default();
        store.load(Err("FORMAT"));
        assert_eq!(store.view().problem, Some("FORMAT"));
        assert_eq!(store.current(), defaults());
        store.edit(changes(json!({"usage.showUsed": true})), |_| Ok::<_, &str>(())).unwrap();
        assert_eq!(store.view().problem, None);
    }

    #[test]
    fn per_agent_entries_go_over_defaults_and_edits_merge() {
        let store = Store::default();
        assert_eq!(store.permission_mode("antigravity").as_deref(), Some("auto"));
        assert_eq!(store.permission_mode("claude"), None);
        store.load(Ok(json!({"agents": {"permissionMode": {"codex": "agent-full-access"}}})));
        assert_eq!(store.permission_mode("antigravity").as_deref(), Some("auto"));
        assert_eq!(store.permission_mode("codex").as_deref(), Some("agent-full-access"));
        let mut written = Value::Null;
        let view = store.edit(changes(json!({AGENTS_PERMISSION_MODE: {"antigravity": ""}})), |doc| { written = doc.clone(); Ok::<_, &str>(()) }).unwrap();
        assert_eq!(written["agents"]["permissionMode"], json!({"codex": "agent-full-access", "antigravity": ""}));
        assert_eq!(view.values[AGENTS_PERMISSION_MODE], json!({"antigravity": "", "codex": "agent-full-access"}));
        assert_eq!(store.permission_mode("antigravity"), None);
        let ok = |_: &Value| Ok::<_, &str>(());
        assert_eq!(store.edit(changes(json!({AGENTS_PERMISSION_MODE: {"claude": 3}})), ok).unwrap_err(), "VALUE");
        assert_eq!(store.edit(changes(json!({AGENTS_PERMISSION_MODE: "auto"})), ok).unwrap_err(), "VALUE");
    }

    #[test]
    fn a_text_is_one_trimmed_line() {
        let store = Store::default();
        let ok = |_: &Value| Ok::<_, &str>(());
        assert_eq!(store.terminal_shell(), "");
        store.edit(changes(json!({TERMINAL_SHELL: r" C:\Program Files\Git\bin\bash.exe "})), ok).unwrap();
        assert_eq!(store.terminal_shell(), r"C:\Program Files\Git\bin\bash.exe");
        for refused in [json!(3), json!("a\nb"), json!("x".repeat(1025))] {
            assert_eq!(store.edit(changes(json!({TERMINAL_SHELL: refused})), ok).unwrap_err(), "VALUE");
        }
        store.edit(changes(json!({TERMINAL_SHELL: ""})), ok).unwrap();
        assert_eq!(store.terminal_shell(), "");
    }

    #[test]
    fn legacy_boolean_fold_settings_migrate_to_choices() {
        let store = Store::default();
        store.load(Ok(json!({
            "version": 1,
            "chat": { "foldThought": false, "foldRead": true, "foldEdit": "hide" }
        })));
        let chat = store.current().chat;
        assert_eq!(chat.fold_thought, "show");
        assert_eq!(chat.fold_read, "fold");
        assert_eq!(chat.fold_edit, "hide");
        assert_eq!(chat.fold_search, "fold");
        store.edit(changes(json!({CHAT_FOLD_THOUGHT: "hide"})), |_| Ok::<_, &str>(())).unwrap();
        assert_eq!(store.current().chat.fold_thought, "hide");
        assert_eq!(store.edit(changes(json!({CHAT_FOLD_THOUGHT: true})), |_| Ok::<_, &str>(())).unwrap_err(), "VALUE");
    }

    #[test]
    fn quiet_hours_are_minutes_on_the_host_clock_and_may_cross_midnight() {
        let night = NotificationSettings { quiet_hours: true, ..defaults().notifications };
        assert!(is_quiet(night, 23 * 60) && is_quiet(night, 7 * 60 + 59));
        assert!(!is_quiet(night, 8 * 60) && !is_quiet(night, 21 * 60 + 59));
        let day = NotificationSettings { quiet_start: 9 * 60, quiet_end: 17 * 60, ..night };
        assert!(is_quiet(day, 12 * 60) && !is_quiet(day, 17 * 60));
        assert!(!is_quiet(NotificationSettings { quiet_hours: false, ..day }, 12 * 60));
    }

    #[test]
    fn quiet_hours_hold_what_the_system_sends_on_its_own_and_what_was_asked_goes_through() {
        use loom_contract::{NoticeGrade::{Ambient, Asked}, NoticeKind::{Agent, QuotaReset, TaskComplete, Test, Waiting}};
        let night = NotificationSettings { quiet_hours: true, task_complete: true, ..defaults().notifications };
        let (midnight, noon) = (0, 12 * 60);
        assert!(admits(night, Waiting, Ambient, noon, false) && !admits(night, Waiting, Ambient, midnight, false));
        assert!(admits(night, QuotaReset, Asked, midnight, false) && admits(night, Test, Asked, midnight, true));
        assert!(!admits(night, Agent, NoticeGrade::Agent, midnight, false));
        assert!(admits(NotificationSettings { agent_ignores_quiet: true, ..night }, Agent, NoticeGrade::Agent, midnight, false));
        // A kind switched off stops only what the system sends on its own.
        let off = NotificationSettings { quota_reset: false, ..night };
        assert!(!admits(off, QuotaReset, Ambient, noon, false) && admits(off, QuotaReset, Asked, noon, false));
        // A finished turn waits for a user away from every screen.
        assert!(!admits(night, TaskComplete, Ambient, noon, true) && admits(night, TaskComplete, Ambient, noon, false));
    }

    #[test]
    fn newer_version_is_kept() {
        let store = Store::default();
        store.load(Ok(json!({"version": 7})));
        let mut written = Value::Null;
        store.edit(changes(json!({"usage.showUsed": true})), |doc| { written = doc.clone(); Ok::<_, &str>(()) }).unwrap();
        assert_eq!(written["version"], 7);
    }
}
