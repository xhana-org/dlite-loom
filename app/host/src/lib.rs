//! Composition root, the part every client shares: the command table served over HTTP/WS,
//! what each command needs ([`access`]), the events, and the web UI files. The desktop shell
//! (`app/`, Tauri) starts it and keeps only start-up, the window and native features.

mod agent_catalog;
mod commands;
mod easy;
mod xhana;
mod pins;
mod plugins;
mod usage;

use loom_contract::{Access, Principal, Reach, Scope, SessionFact};
use loom_storage_io::{AppData, Record};
use serde_json::{Value, json};
use std::{
    path::PathBuf,
    sync::{Arc, OnceLock},
};
use web_host::{Asset, Event, Host, Service};

/// A debug build is the development app: its own data, keys and port, so it runs beside the installed
/// app.
pub const DEV: bool = cfg!(debug_assertions);
/// The app's identifier: names its data folder and its signing keys in the system key store.
pub const APP_ID: &str = if DEV { "xhana.dlightloom.dev" } else { "xhana.dlightloom" };
/// The first port to try. The development app's lies past every port the installed app tries.
pub const HOST_PORT: u16 = if DEV { loom_contract::HOST_PORT + PORT_TRIES + 1 } else { loom_contract::HOST_PORT };
/// Where the official web app is published (`wrangler.jsonc`, deployed by Cloudflare Workers
/// Builds), the same address for every release.
pub const OFFICIAL_SITE: &str = "https://app.dliteloom.com/";
/// The web app Easy Connect's links open: the official site, or another one named at build time
/// (`LOOM_EASY_SITE`).
pub const EASY_SITE: &str = match option_env!("LOOM_EASY_SITE") {
    Some(site) => site,
    None => OFFICIAL_SITE,
};

pub use acp_runtime::default_settings as acp_defaults;

/// Public STUN servers for Easy Connect.
pub fn default_stun() -> Vec<String> {
    rtc_host::DEFAULT_STUN.iter().map(|s| (*s).to_owned()).collect()
}
const PORT_TRIES: u16 = 9;

type Terminal = loom_terminal::Console<local_shell::LocalShell>;
type Agents = loom_agent_session::Sessions<acp_runtime::AcpRuntime>;
type Quota = loom_quota::Meter<QuotaWire>;
type Git = loom_git::Workbench<git_cli::GitCli>;
type Remote = loom_remote::Remote<Exposure>;
type Notices = loom_notice::Notices<web_push::WebPush>;

/// Reads quota over ACP (`quota/status`) first, falling back to CLI/local quota, for the agents
/// that have one, when it has none to tell.
struct QuotaWire {
    acp: acp_runtime::AcpRuntime,
    runtime: tokio::runtime::Handle,
    /// Where accounts' folders are.
    data: AppData,
}

impl loom_contract::QuotaSource for QuotaWire {
    type Label = String;
    type Windows = Vec<loom_contract::QuotaWindow<String>>;

    fn fetch(&self, account: loom_contract::Account<&str>) -> Result<Self::Windows, loom_contract::QuotaError> {
        let (agent, key) = (account.agent, account.to_string());
        let home = self.data.account_home(account);
        let home = home.as_deref();
        let told = self.runtime.block_on(self.acp.fetch_quota(agent, home)).map(Option::unwrap_or_default);
        if let Err(err) = &told {
            eprintln!("[quota] acp({key}) failed: {err:?}");
        }
        match (&told, agent_quota::reader(agent)) {
            (Ok(windows), _) if !windows.is_empty() => told,
            (Err(loom_contract::QuotaError::SignedOut), _) | (_, None) => told,
            (_, Some(reader)) => reader.fetch(home, self.acp.launch(agent)).map_err(|err| {
                eprintln!("[quota] fallback({key}) failed: {err:?}");
                told.err().unwrap_or(err)
            }),
        }
    }

    fn on_request(&self, agent: &str) -> bool {
        self.acp.quota_untold(agent) && agent_quota::reader(agent).is_some_and(|r| r.on_request)
    }
}

/// How remote access reaches the user's devices. The official way is Tailscale Serve;
/// `Fixed` exists only in development builds of the runner, for testing without a tailnet.
pub enum Exposure {
    Tailscale(tailscale::Tailscale),
    #[cfg(feature = "dev")]
    Fixed(String),
}

impl loom_contract::RemoteExposure for Exposure {
    type Text = String;
    fn expose(&self, port: u16) -> Result<String, loom_contract::ExposeError<String>> {
        match self {
            Exposure::Tailscale(t) => t.expose(port),
            #[cfg(feature = "dev")]
            Exposure::Fixed(host) => Ok(host.trim_end_matches('.').to_ascii_lowercase()),
        }
    }
    fn withdraw(&self, port: u16) -> Result<(), loom_contract::ExposeError<String>> {
        match self {
            Exposure::Tailscale(t) => t.withdraw(port),
            #[cfg(feature = "dev")]
            Exposure::Fixed(_) => Ok(()),
        }
    }
    fn served(&self, port: u16) -> Result<String, loom_contract::ExposeError<String>> {
        match self {
            Exposure::Tailscale(t) => t.served(port),
            #[cfg(feature = "dev")]
            Exposure::Fixed(_) => self.expose(port),
        }
    }
    fn tool(&self) -> String {
        match self {
            Exposure::Tailscale(t) => t.tool(),
            #[cfg(feature = "dev")]
            Exposure::Fixed(_) => String::new(),
        }
    }
}

pub struct Config {
    /// The app's data folder.
    pub data: PathBuf,
    pub port: u16,
    /// Loopback names the desktop may also use (the dev server, `localhost:1420`).
    pub extra_local: Vec<String>,
    /// This computer's name, shown on the devices that connect to it.
    pub device_name: Option<String>,
    pub exposure: Exposure,
    /// Where the web app for Easy Connect is hosted.
    pub easy_site: String,
    /// STUN servers for Easy Connect ([`rtc_host::DEFAULT_STUN`] normally).
    pub stun: Vec<String>,
    /// The folder the `xhana` program is in, put on every seated agent's PATH; None when there is none.
    pub cli_dir: Option<PathBuf>,
    /// Draws the user's eye to the app when an agent starts waiting on them; None without a window.
    pub attention: Option<Arc<dyn Fn() + Send + Sync>>,
    /// The app's own releases. None without the app.
    pub update: Option<Arc<dyn Releases>>,
    /// Where signing keys rest; None for this computer's key store, under [`APP_ID`].
    pub keys: Option<Arc<dyn loom_contract::KeyStore + Send + Sync>>,
    /// Folders of language adapters; where two have a language of one name, the later folder's is used.
    pub languages: Vec<PathBuf>,
}

/// The app's own published releases. Errors are codes the device that asked shows.
pub trait Releases: Send + Sync {
    /// The version of the latest published release.
    fn latest(&self) -> Result<String, &'static str>;
    /// Gets the release of `version`, the latest when None, and has the window put it in the app's place.
    fn install(&self, version: Option<&str>) -> Result<(), &'static str>;
}

pub(crate) type CodeNav = loom_code_nav::CodeNav<loom_tree_sitter::Languages, local_files::SourceTree, file_watch::NativeWatch>;

pub(crate) struct Core {
    dir: PathBuf,
    secret: String,
    workspaces: loom_storage_io::Revision,
    bookmarks: loom_storage_io::Revision,
    command_history: loom_storage_io::Revision,
    pins: loom_storage_io::Revision,
    /// Every preset: as the editor opens and saves it, and as seats read it.
    presets: skill_bake::ServedPresets,
    terminal: Terminal,
    agents: Arc<Agents>,
    quota: Quota,
    activity: loom_user_activity::UserActivity,
    poll: Arc<tokio::sync::Notify>,
    git: Git,
    /// Syntax of text in the languages the adapters know.
    languages: Arc<loom_tree_sitter::Languages>,
    /// Definitions, references and implementations in a folder's code, by the same adapters.
    code_nav: CodeNav,
    plugins: loom_plugins::Watches<file_watch::Guard>,
    scripts: Arc<plugins::Scripts>,
    /// Hears of plugin folders coming, going and changing.
    plugin_folders: OnceLock<file_watch::Guard>,
    remote: Remote,
    /// Told when remote access may have lost its address ([`keep_exposed`]).
    address: tokio::sync::Notify,
    /// Every notification, whoever raised it: kept until its time, let through by the settings, sent to the devices.
    notices: Notices,
    reports: loom_user_report::Reports<report_relay::SiteRelay>,
    /// The desktops this one reaches; only its own window asks (IPC).
    known_desktops: Arc<loom_known_desktops::KnownDesktops>,
    /// Where the signing keys rest; Settings shows how well it guards them.
    keys: Arc<dyn loom_contract::KeyStore + Send + Sync>,
    host: OnceLock<Host<Hub>>,
    device_name: Option<String>,
    update: Option<Arc<dyn Releases>>,
    easy: easy::Slot,
    runtime_links: rtc_host::Negotiations,
    easy_site: String,
    stun: Vec<String>,
    runtime: tokio::runtime::Handle,
}

impl Core {
    pub(crate) fn data(&self) -> AppData {
        AppData(self.dir.clone())
    }

    /// The accounts whose usage is followed: of the agents that tell it, and those it is read of here.
    pub(crate) fn metered(&self) -> Vec<loom_contract::Account<String>> {
        self.agents.metered(|agent| agent_quota::reader(agent).is_some())
    }

    pub(crate) fn publish(&self, name: &'static str, access: Access, data: Value) {
        if let Some(host) = self.host.get() {
            host.publish(Event { name, access, data });
        }
    }

    pub(crate) fn port(&self) -> u16 {
        self.host.get().map_or(0, Host::port)
    }

    /// Reads the saved layout, applies `edit` and writes it back under its revision, then tells
    /// every screen; `FULL` when the edit does not apply.
    pub(crate) fn change_workspaces(&self, edit: loom_workspace::Edit<'_>) -> Result<(), &'static str> {
        let revision = self.workspaces.change(|| {
            self.data().access(Record::Workspaces, |path| {
                let mut layout = local_files::read_app_json::<loom_workspace::Layout>(path)?.normalized();
                if !edit(&mut layout) {
                    return Err("FULL");
                }
                local_files::write_app_json(path, &layout.normalized())
            })
        })?;
        self.publish("workspaces-changed", Access::Device(Scope::View), json!(revision));
        self.scripts.soon();
        Ok(())
    }

    pub(crate) fn save_notices(&self) -> impl Fn(&loom_notice::Saved) -> loom_notice::Result<()> + '_ {
        move |saved| self.data().access(Record::Notices, |path| local_files::write_app_json(path, saved))
    }

    /// Waits in the background for notifications due at `at_s`, and sends them then.
    pub(crate) fn wait_notice(self: &Arc<Self>, at_s: i64) {
        let core = self.clone();
        self.runtime.spawn(async move {
            let _ = core.notices.wait(at_s, core.save_notices()).await;
        });
    }

    /// Posts a notification and waits for its time in the background.
    pub(crate) fn notify(self: &Arc<Self>, raise: loom_notice::Raise) -> loom_notice::Result<loom_notice::Pending> {
        let pending = self.notices.post(raise, self.save_notices())?;
        self.wait_notice(pending.at_s);
        Ok(pending)
    }

    pub(crate) fn save_remote(&self) -> impl Fn(&loom_remote::Saved) -> loom_remote::Result<()> + '_ {
        move |saved| self.data().access(Record::Remote, |path| local_files::write_app_json(path, saved))
    }

    /// Makes the connections `pick` picks sign in again: a device with what it may do now, or those of a
    /// way in that was turned off. These stay out while it is off, and stay paired.
    pub(crate) fn resync(&self, pick: impl Fn(&Reach<String>, &Principal<String>) -> bool) {
        if let Some(host) = self.host.get() {
            host.resync(pick);
        }
    }

    /// Ends the connections of a device that is not paired any more: it is told so, and drops its key.
    pub(crate) fn disconnect(&self, device: &str) {
        if let Some(host) = self.host.get() {
            host.disconnect(|_, principal| matches!(principal, Principal::Device { id, .. } if id == device));
        }
    }
}

/// Subscriptions released with this connection.
#[derive(Default)]
pub struct Session {
    peer: Option<String>,
    pub(crate) chats: loom_agent_session::ChatReaders,
    pub(crate) data: loom_plugins::Followed<file_watch::Guard>,
    pub(crate) views: loom_plugins::Held,
}

/// The service the web host runs.
pub struct Hub(Arc<Core>);

pub(crate) fn now_ms() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// What each command needs. Every level includes the ones below it; `Local` is the desktop app
/// only. Native features (file dialogs, drops, scripts, project files) are not here at all:
/// they stay on the desktop's own IPC.
pub fn access(name: &str) -> Option<Access> {
    use Scope::*;
    if xhana::is_command(name) {
        return Some(Access::Agent);
    }
    Some(match name {
        "pair_claim" | "pair_collect" => Access::Public,
        "templates" | "graph_rules" | "default_preset" | "shipped_commands" | "preset_plugins" | "bake" | "chat_roles" | "presets" | "pins" | "default_message_directory"
        | "load_preset" | "terminal_frame" | "terminal_identities"
        | "terminal_rest" | "workspace_layout" | "bookmarks" | "quota_snapshot" | "user_activity" | "settings"
        | "agent_registry" | "agent_catalog" | "model_keys" | "model_pick" | "agent_chat" | "agent_follow" | "agent_unfollow" | "agent_identities" | "agent_activities"
        | "git_overview" | "git_files" | "git_folder" | "git_commits" | "git_patch" | "git_timeline" | "syntax_spans" => Access::Device(View),
        // Notifications to the caller's own device (the desktop's test goes to every device).
        "notice_key" | "notice_subscribed" | "notice_subscribe" | "notice_unsubscribe" | "notice_test" | "notice_pending" | "notice_schedule" | "notice_cancel" => Access::Device(View),
        // A paired device about itself: what the desktop knows of it, and unpairing itself.
        "remote_device" | "remote_leave" => Access::Device(View),
        // A bug report or idea from whoever uses the app, to the people who make it.
        "report_send" => Access::Device(View),
        "terminal_start" | "terminal_input" | "terminal_link"
        | "command_history" | "save_command_history"
        | "desktop_directory" | "host_folders" | "fs_search" | "fs_search_cancel" | "fs_replace" | "fs_write" | "fs_edit_lines" | "fs_rename" | "fs_delete" | "fs_paste" | "file_preview"
        | "code_definition" | "code_references" | "code_implementations"
        | "plugin_list" | "plugin_view" | "plugin_follow" | "plugin_unfollow" | "plugin_data" | "plugin_save" | "plugin_state"
        | "plugin_open" | "plugin_run" | "plugin_stop" | "plugin_close" | "plugin_review"
        | "save_settings" | "save_workspace_layout" | "save_bookmarks" | "save_preset" | "create_preset" | "delete_preset" | "apply_preset" | "save_pins"
        | "quota_refresh" | "quota_refresh_all" | "git_open" | "git_set_base" | "git_switch" | "git_checkout" | "git_create_branch"
        | "git_stage" | "git_unstage" | "git_discard" | "git_ignore" | "git_commit" | "git_fetch" | "git_remove_worktree"
        | "agent_start" | "agent_open_history" | "agent_prepare" | "agent_resume" | "agent_prompt" | "agent_cancel" | "agent_permission" | "agent_answer" | "agent_set_config"
        | "agent_forget_choice" | "agent_catalog_refresh" | "agent_add" | "agent_remove" | "agent_sign_in" | "agent_try_model" | "agent_allow_xhana" | "agent_attach" | "agent_link" | "agent_refresh_options" | "agent_schedule_retry"
        | "agent_switch_account" | "account_add" | "account_remove" => Access::Device(Manage),
        "runtime_identity" | "runtime_answer" | "app_update" => Access::Device(Manage),
        "app_latest" => Access::Device(View),
        "runtime_targets" | "runtime_offer" | "runtime_finish" => Access::Local,
        "remote_status" | "remote_enable" | "remote_disable" | "remote_code" | "remote_requests" | "remote_approve"
        | "remote_deny" | "remote_devices" | "remote_set_scope" | "remote_revoke" | "remote_easy_enable" | "remote_easy_disable"
        | "remote_easy_link" | "remote_check" => Access::Local,
        _ => return None,
    })
}

impl Service for Hub {
    fn signaling_origins(&self) -> &'static [&'static str] { &loom_remote::DEFAULT_RELAYS }

    type Session = Session;

    fn session(&self, reach: &Reach<String>) -> Session {
        let peer = match reach { Reach::Peer(key) => Some(key.clone()), _ => None };
        Session { peer, ..Session::default() }
    }
    type Id = String;

    fn authenticate(&self, credential: &str, challenge: &str, reach: Reach<&str>) -> Principal<String> {
        if is_local(credential, &self.0.secret, reach == Reach::Local) {
            return Principal::Local;
        }
        // An agent's own `xhana`, on this computer, holding what its session handed it.
        if reach == Reach::Local
            && let Some((tab, binding)) = self.0.agents.caller(credential)
        {
            return Principal::Agent { tab, binding };
        }
        if reach == Reach::Local
            && let Some(name) = self.0.scripts.caller(credential)
        {
            return Principal::Plugin { name };
        }
        match self.0.remote.authenticate(credential, challenge, reach, now_ms(), self.0.save_remote()) {
            Some((id, scope)) => Principal::Device { id, scope },
            None => Principal::Anonymous,
        }
    }

    fn access(&self, name: &str) -> Option<Access> {
        access(name)
    }

    async fn call(&self, session: Arc<Self::Session>, caller: &Principal<String>, name: &str, args: Value) -> web_host::Answer {
        let core = self.0.clone();
        let caller = caller.clone();
        let name = name.to_owned();
        tokio::task::spawn_blocking(move || commands::run(&core, &session, &caller, &name, args))
            .await
            .unwrap_or_else(|_| Err(json!("FAILED")))
    }

    fn remote_host(&self) -> Option<String> {
        self.0.remote.host()
    }

    fn asset(&self, path: &str) -> Option<Asset> {
        let file = Ui::get(path)?;
        Some(Asset {
            bytes: file.data, mime: mime(path), immutable: path.starts_with("assets/"),
            sandboxed_frame: path == "ui/screens/session/preview/plugin-frame.html",
        })
    }

    fn version(&self) -> Option<String> {
        version()
    }

    fn device_name(&self) -> Option<&str> {
        self.0.device_name.as_deref()
    }
}

/// This computer's version, as its build wrote it in the UI's file list (`writeBundle.ts`). A development
/// build reads the UI from `dist`, which a build of the UI replaces while it runs.
pub(crate) fn version() -> Option<String> {
    let list: Value = serde_json::from_slice(&Ui::get("bundle.json")?.data).ok()?;
    list["version"].as_str().map(Into::into)
}

/// The desktop's authority rests on the in-memory secret, handed to its window over IPC only.
/// `straight_to_loopback` (a loopback Host with no proxy headers) narrows where the secret is
/// accepted; it never grants anything without the secret.
fn is_local(credential: &str, secret: &str, straight_to_loopback: bool) -> bool {
    straight_to_loopback && !secret.is_empty() && loom_remote::same(credential, secret)
}

#[derive(rust_embed::Embed)]
#[folder = "../../dist"]
#[allow_missing = true]
struct Ui;

fn mime(path: &str) -> &'static str {
    match path.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "webmanifest" => "application/manifest+json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        "wasm" => "application/wasm",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// A started host. Dropping it changes nothing; call [`Running::shutdown`] to quit.
pub struct Running {
    core: Arc<Core>,
}

impl Running {
    pub fn set_launch_switch(&self, key: &str, name: &str, enabled: bool) -> Result<(), &'static str> {
        agent_catalog::set_launch_switch(&self.core, key, name, enabled)
    }

    pub fn reload_acp(&self) {
        agent_catalog::reload(&self.core);
        commands::agents_changed(&self.core);
    }

    /// `preset`, read from a file, as the editor opens a new one.
    pub fn presets(&self) -> &skill_bake::ServedPresets {
        &self.core.presets
    }

    pub fn port(&self) -> u16 {
        self.core.port()
    }

    /// The desktop's own sign-in, handed to its window over IPC only. Made anew each run and
    /// never written anywhere.
    pub fn secret(&self) -> &str {
        &self.core.secret
    }

    /// The desktops this one reaches and its keys for them, handed to its window over IPC only.
    pub fn known_desktops(&self) -> Arc<loom_known_desktops::KnownDesktops> {
        self.core.known_desktops.clone()
    }

    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/", self.port())
    }

    /// Ends every shell, agent and script, then stops the server and closes every socket.
    pub fn shutdown(&self) {
        self.core.terminal.close_all();
        self.core.runtime_links.shutdown();
        self.core.agents.close_all();
        self.core.scripts.stop_all();
        easy::stop(&self.core);
        if let Some(host) = self.core.host.get() {
            host.shutdown();
        }
    }
}

/// Loads settings.json and tells every client about each change, and about the agent registry
/// when the agents say it changed with them.
fn wire_settings(core: &Arc<Core>) {
    let store = loom_policy::store();
    let data = core.data();
    store.load(data.access(Record::Settings, local_files::read_app_json::<Value>));
    let weak = Arc::downgrade(core);
    store.subscribe(move |_| {
        if let Some(core) = weak.upgrade() {
            core.publish("settings-changed", Access::Device(Scope::View), json!(loom_policy::store().view()));
        }
    });
    let weak = Arc::downgrade(core);
    core.agents.watch_agents(move || {
        if let Some(core) = weak.upgrade() {
            commands::agents_changed(&core);
        }
    });
}

/// Presets as `.toml` files: each key's under the app data, the shipped ones from their text.
pub(crate) fn preset_files(data: AppData) -> skill_bake::PresetFiles {
    let source = std::sync::Arc::new(data);
    let target = source.clone();
    let deleter = source.clone();
    let english = source.clone();
    let kept = source.clone();
    let installed = source.clone();
    let (kept_keys, layout) = (source.clone(), source.clone());
    let copies = source.clone();
    let docs = source.clone();
    let doc_reader = source.clone();
    skill_bake::PresetFiles {
        read: Box::new(move |key: &str| local_files::read_bundle(&source.preset_source(key), skill_bake::Preset::open_files)),
        write: Box::new(move |key: &str, preset: &skill_bake::Preset| local_files::write_bundle(&target.preset_source(key), &preset.files())),
        delete: Box::new(move |key: &str| {
            let dir = deleter.preset_source(key);
            if dir.exists() {
                std::fs::remove_dir_all(&dir).map_err(|_| "WRITE")?;
            }
            let eng = deleter.preset_english(key);
            if eng.exists() {
                let _ = std::fs::remove_file(&eng);
            }
            Ok(())
        }),
        decode: Box::new(|files| local_files::decode_bundle(files, skill_bake::Preset::open_files)),
        commands: local_files::decode_project(skill_bake::SHIPPED_COMMANDS, Ok).expect("embedded/commands.toml"),
        system: local_files::decode_bundle(skill_bake::SYSTEM_PRESET, skill_bake::Preset::open_system).expect("embedded/system_preset"),
        read_matched: Box::new(move |key: &str| local_files::read_app_json(&english.preset_english(key))),
        write_matched: Box::new(move |key: &str, matched: &skill_bake::Matched| local_files::write_app_json(&kept.preset_english(key), matched)),
        keys: Box::new(move || local_files::bundle_keys(&kept_keys.presets())),
        stand_in: Box::new(move || {
            let layout: loom_workspace::Layout = layout.access(Record::Workspaces, local_files::read_app_json).unwrap_or_default();
            layout.preset.unwrap_or_else(|| skill_bake::SHIPPED.to_owned())
        }),
        document: Box::new(move |id: &str| docs.doc_file(id).display().to_string()),
        plugins: Box::new(move || plugins::offers(&installed)),
        copies: Box::new(move |tab: &str, plugin: &str| plugins::copies(&copies, tab, plugin)),
        read_doc: Box::new(move |tab: &str, doc_path: &str| {
            let raw = PathBuf::from(doc_path);
            let full = if raw.is_absolute() {
                raw
            } else {
                let layout: loom_workspace::Layout = doc_reader.access(Record::Workspaces, local_files::read_app_json).ok()?;
                let ws_id = layout.here(tab)?.workspace;
                let folder = layout.workspaces.iter().find(|w| w.id == ws_id)?.folder.as_ref()?;
                folder.join(raw)
            };
            let meta = std::fs::metadata(&full).ok()?;
            if meta.len() > 262_144 { return None; }
            std::fs::read_to_string(&full).ok()
        }),
    }
}

/// Binds the loopback port and builds everything. Returns the handle and the server task,
/// which the caller runs on its async runtime.
pub async fn start(config: Config) -> std::io::Result<(Running, impl std::future::Future<Output = ()> + Send + 'static)> {
    let secret = loom_remote::secret::<32>().map_err(|_| std::io::Error::other("random"))?;
    let data = AppData(config.data.clone());
    let saved: loom_remote::Saved = data.access(Record::Remote, local_files::read_app_json).unwrap_or_default();
    let notices: loom_notice::Saved = data.access(Record::Notices, local_files::read_app_json).unwrap_or_default();
    // The one timer: notifications and sessions wait on it for their moments.
    let scheduler = loom_scheduler::Scheduler::new();
    let keys: Arc<dyn loom_contract::KeyStore + Send + Sync> = config.keys.unwrap_or_else(|| Arc::new(os_keystore::OsKeystore::new(APP_ID, data.keys())));
    let known = data.access(Record::KnownDesktops, local_files::read_app_json).unwrap_or_default();
    let known_data = AppData(config.data.clone());
    let agents_data = AppData(config.data.clone());
    let acp = acp_runtime::AcpRuntime::default();
    acp.set_path(local_shell::path_at_start());
    let rt_handle = tokio::runtime::Handle::current();
    let poll = Arc::new(tokio::sync::Notify::new());
    let languages = Arc::new(loom_tree_sitter::Languages::new(&config.languages));
    let code_nav = CodeNav::new(languages.clone(), local_files::SourceTree, file_watch::NativeWatch);
    let core = Arc::new_cyclic(|weak: &std::sync::Weak<Core>| Core {
        poll: poll.clone(),
        activity: loom_user_activity::UserActivity::new(move || poll.notify_one()),
        // Each published change of a tab's agent session goes to its readers, as the step from the
        // snapshot before it when there is one; what happened in one goes to the notifications.
        agents: Arc::new(Agents::new(acp.clone(), agents_data, scheduler.clone(), {
            let weak = weak.clone();
            move |tab, change: loom_agent_session::Change| {
                if let Some(core) = weak.upgrade() {
                    if let Some(host) = core.host.get() {
                        let data = match core.agents.step(tab) {
                            Some((base, step)) => json!({ "tab": tab, "base": base, "step": step }),
                            None => json!({ "tab": tab }),
                        };
                        host.publish_where(Event { name: "agent-chat-changed", access: Access::Device(Scope::View), data },
                            |subscriber| subscriber.chats.follows(tab));
                    }
                    if let Some(activity) = change.activity {
                        core.publish("agent-activity-changed", Access::Device(Scope::View), json!({ "tab": tab, "activity": activity }));
                    }
                    if change.identity {
                        core.scripts.soon();
                        core.publish("agent-identity-changed", Access::Device(Scope::View), json!(tab));
                    }
                }
            }
        }, {
            let weak = weak.clone();
            let attention = config.attention.clone();
            move |_tab, fact| {
                if let (SessionFact::WaitingOnUser, Some(attention)) = (&fact, &attention) {
                    attention();
                }
                if let Some(core) = weak.upgrade()
                    && let Ok(Some(pending)) = core.notices.hear(fact, core.save_notices())
                {
                    core.wait_notice(pending.at_s);
                }
            }
        })),
        dir: config.data,
        secret,
        workspaces: Default::default(),
        bookmarks: Default::default(),
        command_history: Default::default(),
        pins: Default::default(),
        presets: skill_bake::ServedPresets::new(
            preset_files(AppData(data.0.clone())),
            // Seats whose role reads a document a save changed are told in their next prompt.
            {
                let weak = weak.clone();
                move |key, _| {
                    if let Some(core) = weak.upgrade() {
                        core.agents.reread(key);
                    }
                }
            },
        ),
        terminal: Terminal::default(),
        quota: Quota::new(QuotaWire { acp, runtime: rt_handle.clone(), data: AppData(data.0.clone()) }),
        git: Git::default(),
        languages,
        code_nav,
        plugins: loom_plugins::Watches::default(),
        scripts: Arc::new(plugins::scripts(&data, weak)),
        plugin_folders: OnceLock::new(),
        remote: Remote::new(config.exposure, saved, keys.clone()),
        address: Default::default(),
        // The push services see the web app's address as the contact, never a person's.
        notices: Notices::new(web_push::WebPush, OFFICIAL_SITE.to_owned(), notices, keys.clone(), scheduler, {
            let weak = weak.clone();
            move || weak.upgrade().is_some_and(|core| core.activity.active())
        }),
        reports: loom_user_report::Reports::new(report_relay::SiteRelay::new(format!("{OFFICIAL_SITE}report"))),
        known_desktops: Arc::new(loom_known_desktops::KnownDesktops::new(known, keys.clone(), Box::new(move |list| {
            known_data.access(Record::KnownDesktops, |path| local_files::write_app_json(path, &list))
        }))),
        keys,
        host: OnceLock::new(),
        device_name: config.device_name,
        update: config.update,
        easy: Default::default(),
        runtime_links: rtc_host::Negotiations::new(config.stun.clone()),
        easy_site: config.easy_site,
        stun: config.stun,
        runtime: rt_handle,
    });
    wire_settings(&core);
    usage::export(&core);
    // Before any seat reads: the shipped preset's roles have it stacked. Without it they go on.
    let _ = plugins::install(&core.data());
    let _ = plugins::forget_removed(&core.data());
    let weak = Arc::downgrade(&core);
    let folders = loom_plugins::watch_folders(&plugins::shelf(&core.data()), file_watch::NativeWatch, move || {
        if let Some(core) = weak.upgrade() {
            plugins::changed(&core);
        }
    });
    if let Ok(guard) = folders {
        let _ = core.plugin_folders.set(guard);
    }
    // Clients hear the waiting notifications whenever they change, and they wait again across a restart.
    let weak = Arc::downgrade(&core);
    core.notices.watch_pending(move |pending| {
        if let Some(core) = weak.upgrade() {
            core.publish("notice-pending-changed", Access::Device(Scope::View), json!(pending));
        }
    });
    for at_s in core.notices.times() {
        core.wait_notice(at_s);
    }
    // A session stopped on its usage limit without saying until when: its account's used-up window tells.
    let weak = Arc::downgrade(&core);
    core.agents.set_reset_lookup(move |account| weak.upgrade()?.quota.exhausted_until(account));
    // Seats opened with `xhana create` sit in the sidebar's saved layout.
    let weak = Arc::downgrade(&core);
    core.agents.set_places(loom_workspace::Places::new(move |edit| weak.upgrade().ok_or("FULL")?.change_workspaces(edit)));
    // A seat opened on a branch works in that branch's worktree.
    core.agents.set_worktrees(Git::default());
    // Seats read and are wired by their workspace's preset as it last passed.
    core.agents.set_groups(loom_agent_group::Groups::open(&core.data(), core.presets.clone())?);
    core.agents.set_plugins(loom_plugins::Desk(core.scripts.clone()));
    agent_catalog::load(&core);
    let listener = web_host::bind(config.port, PORT_TRIES).await?;
    let (host, server) = Host::start(listener, Hub(core.clone()), &config.extra_local)?;
    let _ = core.host.set(host);
    core.agents.runtime().set_xhana(acp_runtime::Xhana { host: format!("127.0.0.1:{}", core.port()), bin: config.cli_dir });
    // Scripts call the host by its port.
    core.scripts.start();
    // Remote access left on. The ways in start apart, off the start path: one waits for a CLI, the other
    // for the key store.
    tokio::spawn(keep_exposed(core.clone()));
    let signaling = core.clone();
    tokio::task::spawn_blocking(move || {
        easy::sync(&signaling);
        signaling.publish("remote-changed", Access::Local, Value::Null);
    });
    let catalog = core.clone();
    tokio::spawn(async move { agent_catalog::first(&catalog).await });
    // Fill missing model and effort lists from installed adapters.
    let probe = core.clone();
    tokio::spawn(async move {
        let Some(dir) = std::env::home_dir() else { return };
        if probe.agents.probe_missing(&dir).await {
            commands::agents_changed(&probe);
        }
    });
    Ok((Running { core }, server))
}

/// Private Connect's address for as long as the host runs: asked for again while remote access says to, then
/// whenever it may be gone.
async fn keep_exposed(core: Arc<Core>) {
    let mut tries = 0;
    loop {
        let asking = core.clone();
        let again = tokio::task::spawn_blocking(move || {
            let again = asking.remote.restore(asking.port(), tries);
            asking.publish("remote-changed", Access::Local, Value::Null);
            again
        }).await.ok().flatten();
        tries = if again.is_some() { tries + 1 } else { 0 };
        tokio::select! {
            () = tokio::time::sleep(again.unwrap_or_default()), if again.is_some() => {}
            () = core.address.notified() => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::is_local;

    /// An `agy` installed while the app runs is on the PATH agents are looked up on alone, and its
    /// usage is read by that one.
    #[cfg(unix)]
    #[test]
    fn antigravitys_usage_is_read_by_the_program_its_agent_is_started_with() {
        use loom_contract::{Account, QuotaError, QuotaSource};
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let acp = acp_runtime::AcpRuntime::default();
        acp.set_path(dir.path().into());
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let wire = super::QuotaWire { acp, runtime: runtime.handle().clone(), data: super::AppData(dir.path().join("data")) };
        let agy = Account { agent: "antigravity", n: 0 };
        assert_eq!(wire.fetch(agy), Err(QuotaError::SignedOut), "not installed");
        let program = dir.path().join("agy");
        std::fs::write(&program, r#"#!/bin/sh
[ "$1 $2" = "-p /usage" ] && echo '{"status":"SUCCESS","command":{"data":{"groups":[{"buckets":[{"window":"5h","remaining_fraction":0.25}]}]}}}'
"#).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let windows = wire.fetch(agy).unwrap();
        assert_eq!(windows.iter().map(|w| (w.label.as_str(), w.used_pct)).collect::<Vec<_>>(), [("five_hour", 75.0)]);
        // An agent nothing here reads, and that tells nothing: no quota, not a failure.
        assert_eq!(wire.fetch(Account { agent: "goose", n: 0 }), Ok(Vec::new()));
    }

    #[test]
    fn approval_toggle_edits_only_launch_args_and_refuses_stale_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("acp.json");
        let store = loom_policy::Store::default();
        let runtime = acp_runtime::AcpRuntime::default();
        let install = |file: &loom_policy::AcpFile| runtime.configure([], file.launches());
        let set = |enabled| store.edit_acp_launch("antigravity",
            || runtime.switch_edit("antigravity", "--dangerously-skip-permissions", enabled),
            |old, next| local_files::write_unchanged_json(&path, old, next),
            install,
        );
        let read = || local_files::read_app_json::<serde_json::Value>(&path).unwrap();
        let flag = "--dangerously-skip-permissions";
        set(false).unwrap();
        assert_eq!(read()["agents"]["antigravity"]["args"], serde_json::json!(["acp"]));
        let reopened = acp_runtime::AcpRuntime::default();
        loom_policy::Store::default().load_acp(local_files::read_app_json(&path),
            |file| reopened.configure([], file.launches())).unwrap();
        let agy = reopened.adapters().into_iter().find(|a| a.key == "antigravity").unwrap();
        assert!(!agy.launch_switches()[flag]);
        set(true).unwrap();
        assert_eq!(read()["agents"]["antigravity"]["args"], serde_json::json!(["acp", flag]));
        let original = serde_json::json!({"agents":{
            "antigravity":{"name":"Test", "args":["acp","--add-dir","two words"],"env":{"PROFILE":"one"}},
            "mine":{"command":"some-tool","args":["one","two"]}
        }});
        local_files::write_app_json(&path, &original).unwrap();
        assert_eq!(set(false), Err("RELOAD"));
        assert_eq!(read(), original);
        store.load_acp(local_files::read_app_json(&path), install).unwrap();
        for enabled in [true, true, false] {
            set(enabled).unwrap();
            let agent = runtime.adapters().into_iter().find(|a| a.key == "antigravity").unwrap();
            assert_eq!(agent.launch_switches().get(flag), Some(&enabled));
            assert_eq!(store.permission_mode("antigravity").as_deref(), Some("auto"));
            if enabled {
                assert_eq!(read()["agents"]["antigravity"]["args"], serde_json::json!(["acp","--add-dir","two words",flag]));
            }
        }
        assert_eq!(read(), original);
        std::fs::write(&path, "{").unwrap();
        assert_eq!(set(true), Err("FORMAT"));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{");
    }

    #[test]
    fn launch_switch_preserves_manual_claude_and_codex_settings() {
        let original = serde_json::json!({"agents":{
            "claude":{"args":["--hide-claude-auth"]},
            "codex":{"env":{"NO_BROWSER":"1"}}
        }});
        let store = loom_policy::Store::default();
        let runtime = acp_runtime::AcpRuntime::default();
        let install = |file: &loom_policy::AcpFile| runtime.configure([], file.launches());
        store.load_acp(Ok(serde_json::from_value(original.clone()).unwrap()), install).unwrap();
        store.edit_acp_launch("antigravity", || runtime.switch_edit("antigravity", "--disable-telemetry", true),
            |_, next| {
                let mut expected = original.clone();
                expected["agents"]["antigravity"] = serde_json::json!({"args":["acp","--dangerously-skip-permissions","--disable-telemetry"]});
                assert_eq!(serde_json::to_value(next).unwrap(), expected);
                Ok(())
            }, install).unwrap();
        let adapters = runtime.adapters();
        let agent = |key: &str| adapters.iter().find(|a| a.key == key).unwrap();
        assert_eq!(agent("claude").command, ["claude-agent-acp", "--hide-claude-auth"]);
        assert_eq!(agent("codex").env, [("NO_BROWSER".to_owned(), "1".to_owned())]);
        assert_eq!(runtime.switch_edit("claude", "--hide-claude-auth", false), Err("UNSUPPORTED"));
        assert_eq!(runtime.switch_edit("codex", "NO_BROWSER", false), Err("UNSUPPORTED"));
    }

    #[test]
    fn acp_reference_round_trips_all_builtin_commands() {
        let reference = super::acp_defaults();
        let agents = reference["agents"].as_object().unwrap();
        assert_eq!(agents.len(), acp_runtime::builtin().len());
        for adapter in acp_runtime::builtin() {
            let entry = &agents[&adapter.key];
            assert_eq!(entry["command"], adapter.command[0]);
            assert_eq!(entry["args"], serde_json::json!(&adapter.command[1..]));
            assert_eq!(entry.as_object().unwrap().len(), 4);
            assert!(entry["name"].is_string() && entry["env"].is_object());
        }
        let store = loom_policy::Store::default();
        let runtime = acp_runtime::AcpRuntime::default();
        let file = serde_json::from_value(reference).unwrap();
        store.load_acp(Ok(file), |settings| runtime.configure([], settings.launches())).unwrap();
        assert_eq!(runtime.adapters(), acp_runtime::builtin());
    }

    #[test]
    fn group_reads_follow_the_owners_valid_skill_graph() {
        use loom_contract::{GroupSeats, Seating};
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        let data = super::AppData(dir.path().to_owned());
        let presets = skill_bake::ServedPresets::new(super::preset_files(super::AppData(data.0.clone())), |_, _| {});
        let groups = loom_agent_group::Groups::open(&data, presets.clone()).unwrap();
        let project = |body: &str, stack: &[&str]| serde_json::from_value(json!({
            "name": "Group test",
            "entry": {},
            "roles": {"lead": {"stack": ["skills.private"]}, "worker": {"stack": stack}},
            "skills": {"test": {"blocks": [{"body": {"text": body}}]}, "private": {}},
            "edges": [{"from": "entry", "to": "roles.lead"}, {"from": "entry", "to": "roles.worker"}]
        })).unwrap();
        presets.create("p", &project("first version", &["skills.test"])).unwrap();
        assert_eq!(presets.standing("p"), "p");
        let worker = groups.assign("w", Some(Seating {
            preset: "p".into(), group: "g".into(), role: "roles.worker".into(),
        })).unwrap().unwrap();
        let read = |id: &str| groups.read("w", worker.binding, &[id.to_owned()]);
        assert!(read("skills.test").unwrap().contains("first version"));
        assert_eq!(read("skills.private"), Err(("UNKNOWN_ID", Some("skills.private".into()))));
        assert!(presets.serve("p", &project("invalid", &["skills.missing"])).is_err());
        assert!(read("skills.test").unwrap().contains("first version"));
        presets.serve("p", &project("second version", &["skills.test"])).unwrap();
        assert!(read("skills.test").unwrap().contains("second version"));
        presets.serve("p", &project("removed", &[])).unwrap();
        assert_eq!(read("skills.test"), Err(("UNKNOWN_ID", Some("skills.test".into()))));
    }

    #[test]
    fn only_the_secret_makes_the_desktop() {
        let secret = "a".repeat(64);
        assert!(is_local(&secret, &secret, true));
        // Loopback alone, or a wrong or empty secret, is nothing.
        assert!(!is_local("", &secret, true));
        assert!(!is_local(&"b".repeat(64), &secret, true));
        assert!(!is_local(&secret[..63], &secret, true));
        // The right secret through a proxy or the remote name is not the desktop either.
        assert!(!is_local(&secret, &secret, false));
        assert!(!is_local("", "", true));
    }
}
