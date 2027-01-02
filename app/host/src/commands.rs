//! The command table: each command's arguments (named as the screen sends them) and the module
//! call it routes to. Access was checked by the web host before a command gets here.

use crate::plugins;
use crate::{Core, acp_settings, easy, now_ms};
use loom_contract::{Access, Principal, Reach, Scope};
use std::sync::Arc;
use loom_storage_io::Record;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::path::PathBuf;

use web_host::{Answer, ok};

fn changed(core: &Core, event: &'static str, revision: Result<u64, &'static str>) -> Answer {
    let revision = revision.map_err(|e| json!(e))?;
    core.publish(event, Access::Device(Scope::View), json!(revision));
    ok(revision)
}

fn args<T: DeserializeOwned>(value: Value) -> Result<T, Value> {
    serde_json::from_value(value).map_err(|_| json!("ARGS"))
}

fn done<T: Serialize, E: Serialize>(result: Result<T, E>) -> Answer {
    match result {
        Ok(value) => ok(value),
        Err(error) => Err(serde_json::to_value(error).unwrap_or_else(|_| json!("FAILED"))),
    }
}

#[derive(Deserialize)]
struct Tab {
    tab: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Start {
    tab: String,
    cols: u16,
    rows: u16,
    directory: Option<PathBuf>,
    /// This tab's own shell (empty: the one the computer picks); none: the settings' one.
    #[serde(default)]
    shell: Option<String>,
    /// The account whose CLI the shell signs in to (its key), for typing an agent's login there.
    #[serde(default)]
    account: Option<String>,
    /// What its environment gets besides, for a sign-in typed there.
    #[serde(default)]
    env: Vec<(String, String)>,
}

/// `app_update`: the release to get; none, the latest. A client of another version sends `{}`.
#[derive(Deserialize)]
struct AppUpdate {
    #[serde(default)]
    version: Option<String>,
}

#[derive(Deserialize)]
struct AccountKey {
    account: String,
}

#[derive(Deserialize)]
struct SwitchAccount {
    tab: String,
    account: u8,
}

#[derive(Deserialize)]
struct Attach {
    directory: Option<PathBuf>,
    name: String,
    data: String,
}

#[derive(Deserialize)]
struct TabInput {
    tab: String,
    input: loom_terminal::Input,
}

#[derive(Deserialize)]
struct TabTarget {
    tab: String,
    target: String,
}

/// Text to highlight in the language of `lang`, a path or a language name; lines `from..to` of it (all when absent).
#[derive(Deserialize)]
struct SyntaxAsk {
    lang: String,
    text: String,
    from: Option<usize>,
    to: Option<usize>,
}

/// Texts to highlight at once: what one view has to draw together goes as one call.
#[derive(Deserialize)]
struct SyntaxAsks {
    asks: Vec<SyntaxAsk>,
}
const MAX_SYNTAX_ASKS: usize = 32;

/// A symbol to find in the code under `root` (by default the repository `path` is in): the one at `line` (and
/// `column`, both from 0) of `path`, or `name` (ranked from `path` when given).
#[derive(Deserialize)]
struct CodeAsk {
    root: Option<std::path::PathBuf>,
    name: Option<String>,
    path: Option<String>,
    line: Option<u32>,
    column: Option<u32>,
    limit: Option<usize>,
}

impl CodeAsk {
    fn ask(self) -> Result<(std::path::PathBuf, loom_code_nav::Ask, usize), Value> {
        let folder = self.path.as_deref().and_then(|p| std::path::Path::new(p).parent()).map(loom_code_nav::tree_root);
        let root = self.root.or(folder).ok_or_else(|| json!("ARGS"))?;
        let ask = match (self.path, self.line, self.name) {
            (Some(file), Some(line), _) => loom_code_nav::Ask::At { file, line, column: self.column },
            (from, _, Some(name)) => loom_code_nav::Ask::Name { name, from },
            _ => return Err(json!("ARGS")),
        };
        Ok((root, ask, self.limit.unwrap_or(50).min(500)))
    }
}

/// A path the user picked or typed in a preview tab; a relative one is read from `base`.
#[derive(Deserialize)]
struct PreviewPath {
    path: String,
    base: Option<std::path::PathBuf>,
}

#[derive(Deserialize)]
struct FrameArgs {
    tab: String,
    revision: u64,
    /// While the screen is still the reader's, wait for it to change (up to `FRAME_WAIT`).
    #[serde(default)]
    wait: bool,
}

/// How long a waiting `terminal_frame` holds its answer; well within the client's reply wait.
const FRAME_WAIT: std::time::Duration = std::time::Duration::from_secs(20);

#[derive(Deserialize)]
struct SavePreset {
    revision: u64,
    key: String,
    preset: skill_bake::Preset,
}

#[derive(Deserialize)]
struct SavePins {
    revision: u64,
    pins: loom_workspace::Pins,
}

#[derive(Deserialize)]
struct CreatePreset {
    key: String,
    preset: skill_bake::Preset,
}

#[derive(Deserialize)]
struct Bake {
    key: String,
    preset: skill_bake::Preset,
    path: String,
}

#[derive(Deserialize)]
struct PresetKey {
    key: String,
}

#[derive(Deserialize)]
struct Keys {
    keys: Vec<String>,
}

#[derive(Deserialize)]
struct Workspaces {
    revision: u64,
    layout: loom_workspace::Layout,
    removed: Vec<String>,
    delete: bool,
}

#[derive(Deserialize)]
struct SaveBookmarks {
    revision: u64,
    bookmarks: loom_bookmarks::Bookmarks,
}

#[derive(Deserialize)]
struct SaveCommandHistory {
    revision: u64,
    commands: Vec<String>,
}

#[derive(Deserialize)]
struct QuotaAccount {
    account: String,
}

#[derive(Deserialize)]
struct Changes {
    changes: serde_json::Map<String, Value>,
}

#[derive(Deserialize)]
struct Folder {
    folder: Option<PathBuf>,
}

#[derive(Deserialize)]
struct OpenFolder {
    folder: PathBuf,
}

#[derive(Deserialize)]
struct Base {
    root: PathBuf,
    base: Option<String>,
}

#[derive(Deserialize)]
struct FolderArgs {
    root: PathBuf,
    path: String,
    offset: usize,
}

#[derive(Deserialize)]
struct Files {
    root: PathBuf,
    layer: loom_git::LayerKey,
}

#[derive(Deserialize)]
struct TimelineArgs {
    folder: PathBuf,
    client: String,
    after: u64,
    close: bool,
}

#[derive(Deserialize)]
struct PatchArgs {
    root: PathBuf,
    layer: loom_git::LayerKey,
    file: loom_git::FileRef,
}

#[derive(Deserialize)]
struct Switch {
    root: PathBuf,
    branch: String,
}

#[derive(Deserialize)]
struct CheckoutArgs {
    root: PathBuf,
    commit: String,
}

#[derive(Deserialize)]
struct CommitsArgs {
    root: PathBuf,
    head: String,
    offset: usize,
    base: Option<String>,
    limit: Option<usize>,
}

#[derive(Deserialize)]
struct Create {
    root: PathBuf,
    branch: String,
    start: String,
}

/// Files to stage or unstage; none means every change.
#[derive(Deserialize)]
struct IgnoreArgs {
    root: PathBuf,
    path: String,
}

#[derive(Deserialize)]
struct Paths {
    root: PathBuf,
    #[serde(default)]
    paths: Vec<String>,
}

#[derive(Deserialize)]
struct WorktreeArgs {
    root: PathBuf,
    folder: PathBuf,
}

#[derive(Deserialize)]
struct FetchArgs {
    root: PathBuf,
    auto: bool,
}

#[derive(Deserialize)]
struct CommitArgs {
    root: PathBuf,
    message: String,
}

#[derive(Deserialize)]
struct Claim {
    code: String,
    #[serde(default)]
    name: String,
    key: loom_remote::DeviceKey,
}

#[derive(Deserialize)]
struct RequestArgs {
    request: String,
}

#[derive(Deserialize)]
struct Approve {
    request: String,
    scope: Scope,
}

#[derive(Deserialize)]
struct SetScope {
    device: String,
    scope: Scope,
}

#[derive(Deserialize)]
struct Revoke {
    device: String,
}

#[derive(Deserialize)]
struct AgentStart {
    tab: String,
    agent: String,
    directory: Option<PathBuf>,
    #[serde(default)]
    settings: Vec<loom_agent_session::Setting>,
    /// The role it plays in a preset's group; none for a session on its own.
    #[serde(default)]
    seat: Option<loom_agent_session::Seating>,
}

#[derive(Deserialize)]
struct AgentPrompt {
    tab: String,
    prompt: loom_agent_session::Prompt,
}

#[derive(Deserialize)]
struct AgentAnswer {
    tab: String,
    request: u64,
    choice: Option<String>,
}

#[derive(Deserialize)]
struct QuestionAnswer {
    tab: String,
    question: String,
    /// One answer per step, in order; null declines the questionnaire.
    answers: Option<Vec<String>>,
}

#[derive(Deserialize)]
struct AgentSetting {
    tab: String,
    id: String,
    value: loom_agent_session::OptionValue,
}

#[derive(Deserialize)]
struct AgentChoice {
    agent: String,
    id: String,
    value: String,
}

#[derive(Deserialize)]
struct AgentChat {
    tab: String,
    cursor: loom_contract::ChatCursor,
    window: Option<loom_contract::ChatWindow>,
}

#[derive(Deserialize)]
struct AgentRefreshOptions {
    #[serde(default)]
    agent: Option<String>,
    #[serde(default)]
    directory: Option<PathBuf>,
}

#[derive(Deserialize)]
struct AgentScheduleRetry {
    tab: String,
    at_s: i64,
}

/// A notification the user asks for at a time: for now, a quota window's reset.
#[derive(Deserialize)]
struct NoticeAsk {
    kind: loom_contract::NoticeKind,
    at_s: i64,
}

#[derive(Deserialize)]
struct NoticeId {
    id: u64,
}

#[derive(Deserialize)]
struct AgentKey {
    agent: String,
}

#[derive(Deserialize)]
struct AgentSignIn {
    agent: String,
    /// The id of one of the ways it listed.
    way: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum AgentAdd {
    /// One the ACP registry lists, by its id.
    Listed(String),
    /// Any other, by the command line that starts it.
    Line(String),
}

#[derive(Deserialize)]
struct AgentTry {
    agent: String,
    model: String,
    directory: Option<PathBuf>,
}

/// Host agents, their cached options, whether they delete their sessions, command rules, and the last selection.
fn agent_registry(core: &Core) -> Answer {
    let agents = core.agents.providers();
    let switches: std::collections::BTreeMap<_, _> = core.agents.runtime().adapters().into_iter()
        .map(|a| (a.key.clone(), a.launch_switches())).filter(|(_, switches)| !switches.is_empty()).collect();
    let rules: std::collections::BTreeMap<String, Value> = core.agents.runtime().adapters().into_iter()
        .filter_map(|a| Some((a.key.clone(), xhana_rule(&a, agents.iter().find(|p| p.key == a.key)?)?))).collect();
    let path = core.agents.runtime().path();
    let needs: std::collections::BTreeMap<String, Value> = core.agents.runtime().adapters().into_iter()
        .filter_map(|a| Some((a.key.clone(), need(a.need(&path)?)))).collect();
    let troubles = core.agents.troubles();
    let sign_ins: std::collections::BTreeMap<&String, Value> = troubles.keys().map(|key| (key, core.agents.runtime().sign_in_ways(key).iter()
        .map(|way| json!({ "id": way.id, "name": way.name, "description": way.description })).collect())).collect();
    ok(json!({ "agents": agents, "launch_switches": switches, "troubles": troubles, "sign_ins": sign_ins, "needs": needs, "options": core.agents.cached_options(), "deletes": core.agents.cached_deletes(), "rules": rules, "last_used": core.agents.last_used() }))
}

/// How long the user may take to sign in where the agent sent them.
const SIGN_IN_WITHIN: std::time::Duration = std::time::Duration::from_secs(300);

/// Agents are looked up again where a new terminal finds programs: one may have been installed since.
fn look_again(core: &Core) {
    let runtime = core.agents.runtime();
    let (known, now) = (runtime.path(), local_shell::path_now(&runtime.path()));
    if now != known {
        runtime.set_path(now);
        agents_changed(core);
        core.publish("agent-catalog-changed", Access::Device(Scope::View), Value::Null);
    }
}

/// A program to install first, as a screen offers it.
pub(crate) fn need(need: acp_runtime::Need) -> Value {
    json!({ "name": need.name, "line": need.line, "page": need.page })
}

/// Every client hears that the agents, or what they offer, changed.
pub(crate) fn agents_changed(core: &Core) {
    core.poll.notify_one();
    core.publish("quota-changed", Access::Device(Scope::View), Value::Null);
    core.publish("agent-registry-changed", Access::Device(Scope::View), Value::Null);
}

/// The agent's own rules file and whether it lets `xhana` run without asking yet, with the rule
/// the app would add. None when the app adds no rule there: the agent keeps none, is not
/// installed or not in use, or its file cannot be safely edited.
fn xhana_rule(adapter: &acp_runtime::Adapter, agent: &loom_agent_session::Provider) -> Option<Value> {
    let rules = adapter.rules.filter(|_| agent.on && agent.installed)?;
    let home = std::env::home_dir()?;
    let present = rules.has_xhana(&home).ok()?;
    Some(json!({ "present": present, "file": rules.path(&home).display().to_string(), "rule": acp_runtime::XHANA_RULE }))
}

fn git_view(core: &Core) -> Result<loom_git::View, loom_git::Problem> {
    Ok(core.data().access(Record::GitView, local_files::read_app_json)?)
}

fn save_git_view(core: &Core, update: impl FnOnce(&mut loom_git::View)) -> Result<(), loom_git::Problem> {
    Ok(core.data().access(Record::GitView, |path| local_files::update_app_json(path, update))?)
}

/// Remote access as the desktop shows it: Private Connect's address and its QR once reachable,
/// and Easy Connect's state (the site its links open, relays connected).
fn remote_status(core: &Core) -> Answer {
    let status = core.remote.status();
    let url = status.host.as_ref().map(|host| format!("https://{host}/"));
    let qr = url.as_deref().and_then(|url| loom_remote::address_qr(url).ok());
    let easy = core.remote.easy_status();
    let easy = json!({
        "enabled": easy.enabled,
        "relays": easy::relays(core),
    });
    ok(json!({ "status": status, "url": url, "qr": qr, "port": core.port(), "tool": core.remote.tool(), "easy": easy, "keys": core.keys.protection() }))
}

/// A new one-time link (and its QR) that lets a device in and pairs it.
fn easy_link(core: &Core) -> Answer {
    let public = easy::public(core).ok_or_else(|| json!("REMOTE_OFF"))?;
    let relays = core.remote.easy().map(|setup| setup.relays).unwrap_or_default();
    let ticket = core.remote.ticket(now_ms()).map_err(|e| json!(e))?;
    let url = loom_remote::easy_link(&core.easy_site, &public, &ticket.ticket, &relays, core.device_name.as_deref());
    let qr = loom_remote::address_qr(&url).map_err(|e| json!(e))?;
    ok(json!({ "url": url, "qr": qr, "expires_ms": ticket.expires_ms }))
}

/// Unpairs `device`, from the desktop or by itself: its connections end and its notifications stop.
fn forget_device(core: &Core, device: &str) -> Answer {
    core.remote.revoke(device, core.save_remote()).map_err(|e| json!(e))?;
    core.disconnect(device);
    // Not saved now is dropped at the next send, which keeps only devices still paired.
    let _ = core.notices.retain_owners(|owner| owner != device, core.save_notices());
    remote_changed(core);
    ok(())
}

fn remote_changed(core: &Core) {
    core.publish("remote-changed", Access::Local, Value::Null);
}

/// Whose notifications a caller manages: its device, or the desktop.
fn notice_owner(caller: &Principal<String>) -> &str {
    match caller {
        Principal::Device { id, .. } => id,
        Principal::Local | Principal::Anonymous | Principal::Agent { .. } | Principal::Plugin { .. } => DESKTOP,
    }
}
const DESKTOP: &str = "desktop";

#[derive(Deserialize)]
struct PushSubscribe {
    endpoint: String,
    p256dh: String,
    auth: String,
}

#[derive(Deserialize)]
struct PushEndpoint {
    endpoint: String,
}

#[derive(Deserialize)]
struct PluginName {
    name: String,
}

/// A preset as the screens list it.
#[derive(serde::Serialize)]
pub(crate) struct PresetEntry {
    pub key: String,
    /// `None` when its file cannot be read.
    pub name: Option<String>,
    pub description: Option<String>,
    /// The workspaces whose new sessions follow it, by their own choice or the layout's.
    pub workspaces: Vec<String>,
}

#[derive(serde::Serialize)]
pub(crate) struct Presets {
    /// The preset of every workspace that names none.
    default: String,
    pub presets: Vec<PresetEntry>,
    /// The workspaces that name one of their own.
    own: Vec<String>,
}

/// Every preset and who follows it. Only here is it settled which preset a workspace follows.
pub(crate) fn presets(core: &Core) -> Result<Presets, &'static str> {
    let layout = core.data().access(Record::Workspaces, local_files::read_app_json::<loom_workspace::Layout>)?.normalized();
    let mut presets: Vec<_> = core.presets.summaries().into_iter().map(|(key, name, description)| PresetEntry { key, name, description, workspaces: Vec::new() }).collect();
    let keys: Vec<String> = presets.iter().map(|l| l.key.clone()).collect();
    let there = |key: &str| keys.iter().any(|k| k == key);
    for w in &layout.workspaces {
        let follows = layout.preset_of(Some(&w.id), there).unwrap_or(skill_bake::SHIPPED);
        if let Some(preset) = presets.iter_mut().find(|l| l.key == follows) {
            preset.workspaces.push(w.id.clone());
        }
    }
    let own = layout.workspaces.iter().filter(|w| w.preset.as_deref().is_some_and(there)).map(|w| w.id.clone()).collect();
    Ok(Presets { default: layout.preset_of(None, there).unwrap_or(skill_bake::SHIPPED).to_owned(), presets, own })
}

#[derive(Deserialize)]
struct ApplyPreset {
    /// `None`: the workspace follows the layout's again, or the layout the app's.
    key: Option<String>,
    /// `None`: every workspace that names none.
    workspace: Option<String>,
}

#[derive(Deserialize)]
struct RuntimeSignal {
    runtime: loom_contract::RuntimeIdentity<String>,
    nonce: String,
    sdp: String,
}

fn attach_runtime(core: &Arc<Core>, opening: rtc_host::Opening, runtime: loom_contract::RuntimeIdentity<String>, device: Option<(String, loom_remote::RuntimeAccess)>) {
    let agents = core.agents.clone();
    let weak = Arc::downgrade(core);
    let target = device.is_none().then(|| runtime.id.clone());
    core.runtime.spawn(async move {
        let (device, access) = device.unzip();
        let until = async move {
            match access {
                Some(access) => access.ended(now_ms).await,
                None => std::future::pending().await,
            }
        };
        tokio::pin!(until);
        let channel = tokio::select! {
            biased;
            _ = &mut until => return,
            link = opening.opened() => link,
        };
        if let Some(link) = channel { agents.serve_runtime(link, runtime, device, until).await; }
        if let Some(id) = target && let Some(core) = weak.upgrade() {
            core.publish("runtime-link-ended", Access::Local, json!(id));
        }
    });
}

pub(crate) fn run(core: &Arc<Core>, session: &crate::Session, caller: &Principal<String>, name: &str, a: Value) -> Answer {
    if crate::xhana::is_command(name) {
        return crate::xhana::run(core, caller, name, a).and_then(ok);
    }
    match name {
        "runtime_identity" => done(core.agents.identity()),
        "runtime_targets" => done(core.agents.missing_executions()),
        "runtime_offer" => {
            let runtime = args::<loom_contract::RuntimeIdentity<String>>(a)?;
            if core.agents.connected(&runtime.id) { return ok(()); }
            let links = &core.runtime_links;
            let nonce = loom_remote::secret::<16>().map_err(|e| json!(e))?;
            let sdp = core.runtime.block_on(links.offer(&runtime.id, &nonce)).map_err(|e| json!(e))?;
            ok(json!({ "runtime": core.agents.identity().map_err(|e| json!(e))?, "nonce": nonce, "sdp": sdp }))
        }
        "runtime_answer" => {
            let Principal::Device { id, .. } = caller else { return Err(json!("DENIED")) };
            let signal = args::<RuntimeSignal>(a)?;
            let from = session.peer.as_deref().ok_or(json!("DENIED"))?;
            let access = core.remote.runtime_access(id, from, now_ms()).map_err(|e| json!(e))?;
            let links = &core.runtime_links;
            let (sdp, opening) = core.runtime.block_on(links.answer(id, &signal.nonce, &signal.sdp)).map_err(|e| json!(e))?;
            attach_runtime(core, opening, signal.runtime, Some((id.clone(), access)));
            ok(sdp)
        }
        "runtime_finish" => {
            let signal = args::<RuntimeSignal>(a)?;
            let links = &core.runtime_links;
            let opening = core.runtime.block_on(links.finish(&signal.runtime.id, &signal.nonce, signal.sdp)).map_err(|e| json!(e))?;
            attach_runtime(core, opening, signal.runtime, None);
            ok(())
        }
        "app_update" => {
            let a: AppUpdate = args(a)?;
            done(core.update.as_ref().ok_or("UNSUPPORTED").and_then(|update| update.install(a.version.as_deref())))
        }
        "app_latest" => done(core.update.as_ref().ok_or("UNSUPPORTED").and_then(|update| update.latest())),
        // Only subscribing makes the VAPID key; asking whether this device is subscribed reads none.
        "notice_key" => done(core.notices.public_key()),
        "notice_subscribed" => {
            let a: PushEndpoint = args(a)?;
            ok(core.notices.subscribed(notice_owner(caller), &a.endpoint))
        }
        "notice_subscribe" => {
            let a: PushSubscribe = args(a)?;
            let target = loom_contract::PushTarget { endpoint: a.endpoint.as_str(), p256dh: &a.p256dh, auth: &a.auth };
            done(core.notices.subscribe(notice_owner(caller), target, now_ms(), core.save_notices()))
        }
        "notice_unsubscribe" => {
            let a: PushEndpoint = args(a)?;
            done(core.notices.unsubscribe(notice_owner(caller), &a.endpoint, core.save_notices()))
        }
        "notice_test" => {
            // Devices that expired since they subscribed get nothing more.
            let devices: Vec<String> = core.remote.devices(now_ms()).into_iter().map(|d| d.id).collect();
            core.notices.retain_owners(|o| o == DESKTOP || devices.iter().any(|d| d == o), core.save_notices()).map_err(|e| json!(e))?;
            let to = match caller {
                Principal::Local => None,
                _ => Some(notice_owner(caller)),
            };
            done(core.runtime.block_on(core.notices.test(to, now_ms(), core.save_notices())))
        }
        "report_send" => {
            let draft: loom_user_report::Draft = args(a)?;
            done(core.runtime.block_on(core.reports.send(draft, now_ms())))
        }
        "templates" => ok(skill_bake::templates()),
        "graph_rules" => ok(skill_bake::graph_rules()),
        "default_preset" => done(core.presets.shipped().map(|preset| core.presets.fresh(preset))),
        "shipped_commands" => ok(core.presets.shipped_commands()),
        "preset_plugins" => ok(core.presets.plugins()),
        "bake" => {
            let a: Bake = args(a)?;
            done(core.presets.preview(&a.key, &a.preset, &a.path))
        }
        "presets" => done(presets(core)),
        "apply_preset" => {
            let a: ApplyPreset = args(a)?;
            if a.key.as_ref().is_some_and(|key| core.presets.names().iter().all(|(k, _)| k != key)) {
                return Err(json!("MISSING"));
            }
            done(core.change_workspaces(&mut |layout| layout.point(a.workspace.as_deref(), a.key.clone())))
        }
        "chat_roles" => ok(loom_agent_session::chat_roles(core.presets.latest_wiring(&args::<PresetKey>(a)?.key))),
        "default_message_directory" => ok(loom_storage_io::default_message_directory()),
        "desktop_directory" => ok(local_files::desktop_dir()),
        "host_folders" => done(local_files::folders(args(a)?)),
        "fs_search" => done(local_files::search_in_dir(args(a)?)),
        "fs_search_cancel" => { local_files::cancel_search(args(a)?); ok(()) }
        "fs_replace" => done(local_files::replace_in_dir(args(a)?)),
        "fs_write" => done(local_files::write_text(args(a)?)),
        "fs_edit_lines" => done(local_files::edit_lines(args(a)?)),
        "code_definition" | "code_references" | "code_implementations" => {
            let (root, ask, limit) = args::<CodeAsk>(a)?.ask()?;
            let nav = &core.code_nav;
            let found = match name {
                "code_definition" => nav.definition(&root, ask, limit),
                // The screen lists every reference by its tier: none is left out.
                "code_references" => nav.references(&root, ask, limit, true),
                _ => nav.implementations(&root, ask, limit),
            };
            // The places are relative to the root it chose.
            done(found.map(|found| {
                let mut answer = json!(found);
                answer["root"] = json!(root);
                answer
            }))
        }
        // One answer per ask, in order: its spans, or null for a language no adapter knows or a text it refused.
        "syntax_spans" => {
            let SyntaxAsks { asks } = args(a)?;
            if asks.len() > MAX_SYNTAX_ASKS {
                return Err(json!("SIZE"));
            }
            ok(asks.iter().map(|SyntaxAsk { lang, text, from, to }| {
                core.languages.highlight(lang, text, from.unwrap_or(0)..to.unwrap_or(usize::MAX)).ok().flatten()
            }).collect::<Vec<_>>())
        }
        "fs_rename" => done(local_files::rename_entry(args(a)?)),
        "fs_delete" => done(local_files::delete_entry(args(a)?)),
        "fs_paste" => done(local_files::paste_entry(args(a)?)),
        // Unlike a chat or terminal link, a path picked in a folder tab or typed in the address bar
        // need not appear anywhere first: browsing the host's folders already reaches it.
        "plugin_list" => ok(plugins::shelf(&core.data()).list()),
        "plugin_view" => done(plugins::shelf(&core.data()).view(args(a)?)),
        "plugin_save" => done(plugins::shelf(&core.data()).save(args(a)?)),
        "plugin_follow" => {
            let weak = Arc::downgrade(core);
            done(core.plugins.follow(&session.data, &plugins::shelf(&core.data()), args(a)?, file_watch::NativeWatch, move |source| {
                if let Some(core) = weak.upgrade() {
                    if let Some(host) = core.host.get() {
                        host.publish_where(web_host::Event { name: "plugin-changed", access: Access::Device(Scope::Manage), data: json!(source) },
                            |subscriber| subscriber.data.notify(source));
                    }
                }
            }))
        }
        "plugin_unfollow" => {
            session.data.unfollow(&args::<loom_plugins::Source>(a)?);
            ok(())
        }
        "plugin_data" => done(session.data.read(&plugins::shelf(&core.data()), args(a)?)),
        "plugin_state" => ok(core.scripts.state(&args::<PluginName>(a)?.name)),
        "plugin_open" => ok(core.scripts.view(&session.views, &args::<PluginName>(a)?.name)),
        "plugin_run" => done(plugins::run(core, &args::<PluginName>(a)?.name)),
        "plugin_stop" => ok(core.scripts.stop(&args::<PluginName>(a)?.name)),
        "plugin_close" => {
            session.views.close(&args::<PluginName>(a)?.name);
            ok(())
        }
        "plugin_review" => done(plugins::shelf(&core.data()).review(args(a)?)),
        "file_preview" => {
            let a: PreviewPath = args(a)?;
            let lower = a.path.trim_start().to_ascii_lowercase();
            if lower.starts_with("http://") || lower.starts_with("https://") {
                return Err(json!("link"));
            }
            if a.base.is_none() && !std::path::Path::new(a.path.trim()).is_absolute() {
                return Err(json!("path"));
            }
            done(local_files::terminal_link_in(&a.path, a.base.as_deref()))
        }
        "load_preset" => done(core.presets.open(&args::<PresetKey>(a)?.key)),
        "save_preset" => {
            let a: SavePreset = args(a)?;
            let saved = core.presets.save(&a.key, a.revision, &a.preset).map_err(|e| json!(e))?;
            core.publish("presets-changed", Access::Device(Scope::View), json!(saved.0));
            ok(saved)
        }
        "create_preset" => {
            let a: CreatePreset = args(a)?;
            let revision = core.presets.create(&a.key, &a.preset).map_err(|e| json!(e))?;
            core.publish("presets-changed", Access::Device(Scope::View), json!(revision));
            ok(revision)
        }
        "delete_preset" => {
            let key = args::<PresetKey>(a)?.key;
            let revision = core.presets.delete(&key).map_err(|e| json!(e))?;
            let _ = core.change_workspaces(&mut |layout| {
                let mut changed = false;
                if layout.preset.as_deref() == Some(key.as_str()) {
                    layout.preset = None;
                    changed = true;
                }
                for ws in &mut layout.workspaces {
                    if ws.preset.as_deref() == Some(key.as_str()) {
                        ws.preset = None;
                        changed = true;
                    }
                }
                changed
            });
            core.publish("presets-changed", Access::Device(Scope::View), json!(revision));
            ok(revision)
        }

        "terminal_start" => {
            let a: Start = args(a)?;
            let env = match a.account.as_deref() {
                None => Vec::new(),
                Some(key) => core.agents.account_env(key).ok_or_else(|| json!("NO_ACCOUNT"))?,
            };
            let env: Vec<(&str, &str)> = env.iter().chain(&a.env).map(|(name, value)| (name.as_str(), value.as_str())).collect();
            let started = core.terminal.start(&a.tab, a.shell.as_deref(), a.cols, a.rows, a.directory.as_deref(), &env).map_err(|e| json!(e))?;
            if started {
                core.publish("terminal-identity-changed", Access::Device(Scope::View), json!(a.tab));
            }
            ok(())
        }
        "terminal_input" => {
            let a: TabInput = args(a)?;
            let by = match caller {
                Principal::Device { id, .. } => loom_terminal::Writer::Device(id.clone()),
                Principal::Local | Principal::Anonymous | Principal::Agent { .. } | Principal::Plugin { .. } => loom_terminal::Writer::Desktop,
            };
            let changed = core.terminal.input(&a.tab, &by, a.input).map_err(|e| json!(e))?;
            if changed {
                core.publish("terminal-identity-changed", Access::Device(Scope::View), json!(a.tab));
            }
            ok(())
        }
        "terminal_link" => {
            let a: TabTarget = args(a)?;
            done(core.terminal.open_link(&a.tab, &a.target, local_files::terminal_link))
        }
        // The rows a reader holding `revision` lacks; null when that is still the screen (with `wait`: still
        // after waiting for the shell's next output).
        "terminal_frame" => {
            let a: FrameArgs = args(a)?;
            if a.wait {
                return done(core.terminal.next_update(&a.tab, a.revision, FRAME_WAIT));
            }
            ok(core.terminal.terminal_update(&a.tab, a.revision))
        }
        "terminal_identities" => {
            let keys = args::<Keys>(a)?.keys;
            if keys.len() > loom_workspace::MAX_WORKSPACES * loom_workspace::MAX_TABS {
                return Err(json!("SIZE"));
            }
            ok(core.terminal.identities(&keys))
        }
        // A tab whose screen is still the reader's stops reading; `terminal-wake` (data: tab)
        // fires once at its shell's next output.
        "terminal_rest" => {
            let a: FrameArgs = args(a)?;
            let host = core.host.get().cloned();
            let id = a.tab.clone();
            ok(core.terminal.rest(&a.tab, a.revision, move || {
                if let Some(host) = host {
                    host.publish(web_host::Event { name: "terminal-wake", access: Access::Device(Scope::View), data: json!(id) });
                }
            }))
        }

        "agent_registry" => agent_registry(core),
        "agent_identities" => {
            let keys = args::<Keys>(a)?.keys;
            if keys.len() > loom_workspace::MAX_WORKSPACES * loom_workspace::MAX_TABS {
                return Err(json!("SIZE"));
            }
            ok(core.agents.session_identities(&keys))
        }
        // What the sidebar shows of the tabs' sessions that run now: working, waiting, last answer.
        "agent_activities" => {
            let keys = args::<Keys>(a)?.keys;
            if keys.len() > loom_workspace::MAX_WORKSPACES * loom_workspace::MAX_TABS {
                return Err(json!("SIZE"));
            }
            ok(core.agents.activities(&keys))
        }
        "model_keys" => ok(core.agents.model_keys(&args::<Keys>(a)?.keys)),
        // The model a session opens on for a role that prefers these; null with nothing to go by.
        "model_pick" => ok(core.agents.pick_model(&args::<Keys>(a)?.keys)),
        // A new conversation in the tab, working in its workspace's folder.
        "agent_start" => {
            let mut a: AgentStart = args(a)?;
            if a.seat.as_ref().is_some_and(|s| s.preset == loom_contract::BUILTIN) {
                a.directory = Some(core.data().builtin_work().map_err(|_| json!("FOLDER"))?);
            }
            core.presets.release();
            done(core.agents.start(&a.tab, &a.agent, a.directory.as_deref(), a.settings, a.seat))
        }
        // The tab's session after a restart (or an agent that ended): false when it has none.
        "agent_open_history" => ok(core.agents.open_history(&args::<Tab>(a)?.tab)),
        "agent_prepare" => ok(core.agents.prepare(&args::<Tab>(a)?.tab)),
        "agent_resume" => ok(core.agents.restore(&args::<Tab>(a)?.tab)),
        // What the user changed in the preset reaches agents once they talk to one.
        "agent_prompt" => {
            let a: AgentPrompt = args(a)?;
            core.presets.release();
            done(core.agents.prompt(&a.tab, a.prompt))
        }
        "agent_cancel" => {
            done(core.agents.cancel(&args::<Tab>(a)?.tab))
        }
        "agent_permission" => {
            let a: AgentAnswer = args(a)?;
            done(core.agents.answer(&a.tab, a.request, a.choice.as_deref()))
        }
        // The user's answers to a questionnaire the tab's agent put to them, or null to cancel it without messaging the agent.
        "agent_answer" => {
            let a: QuestionAnswer = args(a)?;
            core.presets.release();
            done(core.agents.answer_questions(&a.tab, &a.question, a.answers))
        }
        "agent_set_config" => {
            let a: AgentSetting = args(a)?;
            done(core.runtime.block_on(core.agents.set_option(&a.tab, &a.id, a.value)))
        }
        // What the app keeps of the ACP registry: every agent's icon, and the agents it lists besides the built-in ones.
        "agent_catalog" => ok(crate::agent_catalog::view(core)),
        "agent_catalog_refresh" => {
            look_again(core);
            done(core.runtime.block_on(crate::agent_catalog::refresh(core)))
        }
        // An agent the app starts from now on; the answer is its key.
        "agent_add" => {
            look_again(core);
            ok(match args(a)? {
                AgentAdd::Listed(id) => acp_settings::add(core, id),
                AgentAdd::Line(line) => acp_settings::add_line(core, &line),
            }?)
        }
        // A sign-in the agent sees to itself, which waits for the user; or what to type in a terminal for one.
        "agent_sign_in" => {
            let AgentSignIn { agent, way } = args(a)?;
            let ways = core.agents.runtime().sign_in_ways(&agent);
            let way = ways.iter().find(|w| w.id == way).ok_or_else(|| json!("no_sign_in"))?;
            if let Some(terminal) = &way.terminal {
                return ok(json!({ "command": local_shell::command_line(&terminal.command), "env": terminal.env }));
            }
            let signed = async { tokio::time::timeout(SIGN_IN_WITHIN, core.agents.runtime().sign_in(&agent, &way.id)).await };
            match core.runtime.block_on(signed) {
                Ok(signed) => done(signed.map_err(|e| json!(e))),
                Err(_) => Err(json!("sign_in")),
            }
        }
        "agent_remove" => done(acp_settings::remove(core, &args::<AgentKey>(a)?.agent)),
        // Whether an agent is in use, and the mode its sessions open in.
        "agent_set" => {
            acp_settings::set(core, args(a)?).map_err(|code| json!(code))?;
            agent_registry(core)
        }
        // The app ran the agent's install line to its end.
        "agent_installed" => {
            core.agents.installed(&args::<AgentKey>(a)?.agent);
            agent_registry(core)
        }
        // A model ID typed in, asked of the agent as typed: the model it says it is on, or its refusal.
        "agent_try_model" => {
            let a: AgentTry = args(a)?;
            let dir = a.directory.filter(|d| d.is_absolute() && d.is_dir()).or_else(std::env::home_dir).ok_or_else(|| json!("FOLDER"))?;
            let model = core.runtime.block_on(core.agents.try_model(&a.agent, &a.model, &dir)).map_err(|e| json!(e))?;
            agents_changed(core);
            ok(model)
        }
        // On the user's yes: the rule that lets `xhana` run without asking, into the agent's rules file.
        "agent_allow_xhana" => {
            let key = args::<AgentKey>(a)?.agent;
            let adapter = core.agents.runtime().adapters().into_iter().find(|a| a.key == key);
            let rules = adapter.and_then(|a| a.rules).ok_or_else(|| json!("agent"))?;
            let home = std::env::home_dir().ok_or_else(|| json!("FOLDER"))?;
            rules.add_xhana(&home).map_err(|e| json!(match e { acp_runtime::RulesError::Shape => "FORMAT", acp_runtime::RulesError::Io(_) => "WRITE" }))?;
            agents_changed(core);
            agent_registry(core)
        }
        // One more account of an agent that can take more than one: a folder of its own to sign in to.
        "account_add" => {
            let agent = args::<AgentKey>(a)?.agent;
            let account = core.agents.add_account(&agent).map_err(|code| json!(code))?;
            agents_changed(core);
            ok(account.to_string())
        }
        // An account and the sign-in kept in its folder, where agent_session allows it.
        "account_remove" => {
            let key = args::<AccountKey>(a)?.account;
            core.agents.remove_account(&key).map_err(|code| json!(code))?;
            core.quota.forget(&key);
            agents_changed(core);
            agent_registry(core)
        }
        // The user's pick for one session, between its turns.
        "agent_switch_account" => {
            let a: SwitchAccount = args(a)?;
            done(core.agents.switch_account(&a.tab, a.account))
        }
        "agent_forget_choice" => {
            let a: AgentChoice = args(a)?;
            core.agents.forget_choice(&a.agent, &a.id, &a.value);
            agents_changed(core);
            agent_registry(core)
        }
        // Turns since the reader's cursor, and the session's status when it changed; null: no session.
        "agent_follow" => done(core.agents.follow(&session.chats, args::<Tab>(a)?.tab)),
        "agent_unfollow" => ok(session.chats.release(&args::<Tab>(a)?.tab)),
        "agent_chat" => {
            let a: AgentChat = args(a)?;
            done(core.agents.chat(&a.tab, a.cursor, a.window))
        }
        // A link or file path from the tab's conversation: a web page opens in the browser, a file previews.
        "agent_link" => {
            let a: TabTarget = args(a)?;
            if !core.agents.mentions(&a.tab, &a.target) {
                return Err(json!("link"));
            }
            let dir = core.agents.status(&a.tab).map(|s| s.directory.clone());
            done(local_files::terminal_link_in(&a.target, dir.as_deref()))
        }
        // A file from the device's picker, saved into the project (the home folder without one); its path goes with a prompt.
        "agent_attach" => {
            let a: Attach = args(a)?;
            let dir = a.directory.filter(|d| d.is_absolute() && d.is_dir())
                .or_else(std::env::home_dir).ok_or_else(|| json!("FOLDER"))?;
            done(local_files::save_attachment(&dir, &a.name, &a.data).map(|path| path.display().to_string()))
        }
        "agent_refresh_options" => {
            let a: AgentRefreshOptions = args(a)?;
            let dir = a.directory.filter(|d| d.is_absolute() && d.is_dir())
                .or_else(std::env::home_dir).ok_or_else(|| json!("FOLDER"))?;
            look_again(core);
            if let Some(key) = a.agent.filter(|k| !k.is_empty()) {
                let _ = core.runtime.block_on(core.agents.probe_options(&key, &dir));
            } else {
                let _ = core.runtime.block_on(core.agents.probe_installed(&dir));
            }
            agents_changed(core);
            agent_registry(core)
        }
        "agent_schedule_retry" => {
            let a: AgentScheduleRetry = args(a)?;
            done(core.agents.schedule_retry(&a.tab, a.at_s))
        }
        // Notifications waiting for their time; the user asks for one (it goes whatever the toggles and quiet hours
        // say) or calls one off. The answer is the list as it is then.
        "notice_pending" => ok(core.notices.pending()),
        "notice_schedule" => {
            let NoticeAsk { kind, at_s } = args(a)?;
            if kind != loom_contract::NoticeKind::QuotaReset {
                return Err(json!("ARGS"));
            }
            core.notify(loom_notice::Raise { kind, grade: loom_contract::NoticeGrade::Asked, at_s, text: None })?;
            ok(core.notices.pending())
        }
        "notice_cancel" => {
            core.notices.cancel(args::<NoticeId>(a)?.id, core.save_notices())?;
            ok(core.notices.pending())
        }

        "workspace_layout" => done(core.workspaces.read(|| {
            core.data().access(Record::Workspaces, local_files::read_app_json).map(loom_workspace::Layout::normalized)
        })),
        "save_workspace_layout" => {
            let a = args::<Workspaces>(a)?;
            let layout = a.layout.normalized();
            let before: loom_workspace::Layout = core.data().access(Record::Workspaces, local_files::read_app_json).unwrap_or_default();
            let saved = core.workspaces.commit(a.revision, || {
                core.data().access(Record::Workspaces, |path| {
                    local_files::write_app_json_after(path, &layout, || {
                        layout.retire(&a.removed, a.delete,
                            || local_files::read_app_json(path),
                            |ids| core.runtime.block_on(core.agents.delete_remote(ids)),
                            |id| core.agents.close(id),
                            |id| core.terminal.close(id))
                    })
                })
            });
            if saved.is_ok() {
                // A workspace that is gone takes the plugin data of its own with it.
                for gone in before.workspaces.iter().filter(|w| layout.workspaces.iter().all(|kept| kept.id != w.id)) {
                    let _ = std::fs::remove_dir_all(loom_storage_io::workspace_values(&gone.id));
                }
                core.scripts.soon();
            }
            changed(core, "workspaces-changed", saved)
        }

        "pins" => done(crate::pins::read(core)),
        "save_pins" => {
            let a: SavePins = args(a)?;
            done(crate::pins::change(core, Some(a.revision), |_, pins| { *pins = a.pins; Ok(()) }).flatten().map(|(revision, ())| revision))
        }
        "bookmarks" => done(core.bookmarks.read(|| {
            core.data().access(Record::Bookmarks, local_files::read_app_json).map(loom_bookmarks::Bookmarks::normalized)
        })),
        "save_bookmarks" => {
            let bookmarks = args::<SaveBookmarks>(a)?;
            let marks = bookmarks.bookmarks.normalized();
            changed(core, "bookmarks-changed", core.bookmarks.commit(bookmarks.revision, || {
                core.data().access(Record::Bookmarks, |path| local_files::write_app_json(path, &marks))
            }))
        }

        "command_history" => done(core.command_history.read(|| {
            core.data().access(Record::CommandHistory, local_files::read_app_json).map(loom_command_history::normalized)
        })),
        "save_command_history" => {
            let a: SaveCommandHistory = args(a)?;
            let commands = loom_command_history::normalized(a.commands);
            changed(core, "command-history-changed", core.command_history.commit(a.revision, || {
                core.data().access(Record::CommandHistory, |path| local_files::write_app_json(path, &commands))
            }))
        }

        "user_activity" => ok(core.activity.record()),
        "quota_snapshot" => ok(core.quota.last(core.metered())),
        "quota_refresh" => ok(core.quota.refresh(&args::<QuotaAccount>(a)?.account)),
        "quota_refresh_all" => ok(core.quota.refresh_all(core.metered())),

        "settings" => ok(loom_policy::store().view()),
        // Subscribers and `settings-changed` hear about it only once the file is written.
        "save_settings" => {
            let changes = args::<Changes>(a)?.changes;
            let data = core.data();
            done(loom_policy::store().edit(changes, |document| {
                data.access(Record::Settings, |path| local_files::write_app_json(path, document))
            }))
        }

        // The stack of the repository holding `folder` (the shown workspace's folder), else of
        // the saved working folder; None when neither is there.
        "git_overview" => {
            let folder = args::<Folder>(a)?.folder;
            done((|| {
                let view = git_view(core)?;
                let root = match folder {
                    Some(folder) => Some(core.git.root(&folder)?),
                    None => view.repo.clone(),
                };
                root.map(|root| core.git.overview(&root, &view)).transpose()
            })())
        }
        "git_open" => {
            let folder = args::<OpenFolder>(a)?.folder;
            done((|| {
                let root = core.git.root(&folder)?;
                save_git_view(core, |view| view.repo = Some(root.clone()))?;
                core.git.overview(&root, &git_view(core)?)
            })())
        }
        "git_set_base" => {
            let a: Base = args(a)?;
            done((|| {
                save_git_view(core, |view| view.set_base(&a.root, a.base))?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_files" => {
            let a: Files = args(a)?;
            done(core.git.files(&a.root, &a.layer))
        }
        "git_folder" => {
            let a: FolderArgs = args(a)?;
            done(core.git.folder(&a.root, &a.path, a.offset))
        }
        "git_commits" => {
            let a: CommitsArgs = args(a)?;
            done(core.git.history(&a.root, &a.head, a.base.as_deref(), a.offset, a.limit.unwrap_or(loom_git::COMMIT_LIMIT)))
        }
        "git_timeline" => {
            let a: TimelineArgs = args(a)?;
            done(core.git.timeline(file_watch::NativeWatch, &a.folder, &a.client, a.after, a.close))
        }
        "git_patch" => {
            let a: PatchArgs = args(a)?;
            done(core.git.patch(&a.root, &a.layer, &a.file))
        }
        "git_switch" => {
            let a: Switch = args(a)?;
            done((|| {
                core.git.switch(&a.root, &a.branch)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_checkout" => {
            let a: CheckoutArgs = args(a)?;
            done((|| {
                core.git.checkout(&a.root, &a.commit)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_create_branch" => {
            let a: Create = args(a)?;
            done((|| {
                core.git.create(&a.root, &a.branch, &a.start)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_stage" => {
            let a: Paths = args(a)?;
            done((|| {
                core.git.stage(&a.root, &a.paths)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_unstage" => {
            let a: Paths = args(a)?;
            done((|| {
                core.git.unstage(&a.root, &a.paths)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_discard" => {
            let a: Paths = args(a)?;
            done((|| {
                core.git.discard(&a.root, &a.paths)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_ignore" => {
            let a: IgnoreArgs = args(a)?;
            done((|| {
                core.git.ignore(&a.root, &a.path)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_fetch" => {
            let a: FetchArgs = args(a)?;
            done(core.git.fetch(&a.root, a.auto))
        }
        "git_commit" => {
            let a: CommitArgs = args(a)?;
            done((|| {
                core.git.commit(&a.root, &a.message)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }
        "git_remove_worktree" => {
            let a: WorktreeArgs = args(a)?;
            done((|| {
                core.git.remove_worktree(&a.root, &a.folder)?;
                core.git.overview(&a.root, &git_view(core)?)
            })())
        }

        // Pairing, from a device not signed in yet.
        "pair_claim" => {
            let a: Claim = args(a)?;
            let request = core.remote.claim(&a.code, &a.name, a.key, now_ms()).map_err(|e| json!(e))?;
            remote_changed(core);
            ok(json!({ "request": request }))
        }
        "pair_collect" => ok(core.remote.collect(&args::<RequestArgs>(a)?.request, now_ms())),

        // Remote access, from the desktop only.
        "remote_status" => remote_status(core),
        // The window opening: what Tailscale serves now, not what it served when turned on.
        "remote_check" => {
            core.remote.check(core.port());
            core.address.notify_one();
            remote_changed(core);
            remote_status(core)
        }
        "remote_enable" => {
            core.remote.enable(core.port(), core.save_remote());
            remote_changed(core);
            remote_status(core)
        }
        "remote_disable" => {
            core.remote.disable(core.port(), core.save_remote());
            core.resync(|reach, _| *reach == Reach::Remote);
            remote_changed(core);
            remote_status(core)
        }
        "remote_code" => done(core.remote.new_code(now_ms())),
        "remote_requests" => ok(core.remote.requests(now_ms())),
        "remote_approve" => {
            let a: Approve = args(a)?;
            let device = core.remote.approve(&a.request, a.scope, now_ms(), core.save_remote()).map_err(|e| json!(e))?;
            remote_changed(core);
            ok(device)
        }
        "remote_deny" => {
            core.remote.deny(&args::<RequestArgs>(a)?.request).map_err(|e| json!(e))?;
            remote_changed(core);
            ok(())
        }
        "remote_devices" => ok(core.remote.devices(now_ms())),
        "remote_set_scope" => {
            let a: SetScope = args(a)?;
            core.remote.set_scope(&a.device, a.scope, core.save_remote()).map_err(|e| json!(e))?;
            core.resync(|_, principal| matches!(principal, Principal::Device { id, .. } if *id == a.device));
            remote_changed(core);
            ok(())
        }
        "remote_revoke" => forget_device(core, &args::<Revoke>(a)?.device),
        // A paired device, about itself: what the desktop knows of it, and leaving.
        "remote_device" => {
            let Principal::Device { id, .. } = caller else { return Err(json!("UNKNOWN")) };
            ok(core.remote.devices(now_ms()).into_iter().find(|d| d.id == *id))
        }
        "remote_leave" => {
            let Principal::Device { id, .. } = caller else { return Err(json!("UNKNOWN")) };
            forget_device(core, &id.clone())
        }
        "remote_easy_enable" => {
            core.remote.easy_enable(core.save_remote()).map_err(|e| json!(e))?;
            easy::sync(core);
            remote_changed(core);
            remote_status(core)
        }
        "remote_easy_disable" => {
            let saved = core.remote.easy_disable(core.save_remote());
            easy::stop(core);
            core.resync(|reach, _| matches!(reach, Reach::Peer(_)));
            remote_changed(core);
            saved.map_err(|e| json!(e))?;
            remote_status(core)
        }
        "remote_easy_link" => easy_link(core),
        _ => Err(json!("UNKNOWN")),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_routed_command_has_access_and_every_access_is_routed() {
        // Names `access` lists must be handled by `run` (an unknown one answers UNKNOWN).
        let source = include_str!("commands.rs");
        let table = include_str!("lib.rs");
        let start = table.find("Some(match name {").unwrap();
        let end = table[start..].find("_ => return None").unwrap() + start;
        let listed: Vec<&str> = table[start..end].split('"').skip(1).step_by(2).collect();
        assert!(listed.len() > 40);
        for name in &listed {
            assert!(source.contains(&format!("\"{name}\" =>")), "{name} is not routed");
            assert!(crate::access(name).is_some());
        }
    }

    #[test]
    fn the_shipped_preset_reads_and_passes_with_no_issue() {
        let shipped = skill_bake::default_preset("ko");
        assert_eq!(skill_bake::default_preset("xx"), shipped, "a language with no preset of its own gets the first one shipped");
        let preset = local_files::decode_bundle(shipped, skill_bake::Preset::open_files).unwrap();
        // The files the app saves are the ones it ships, character for character, and every one in the folder is shipped.
        let mut files = local_files::encode_bundle(&preset.files()).unwrap();
        for (name, text) in &files {
            assert_eq!(shipped.iter().find(|(own, _)| own == name).unwrap_or_else(|| panic!("{name} is not shipped")).1, text, "{name}");
        }
        assert_eq!(files.len(), shipped.len());
        let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../modules/skill_bake/system_context/default_preset.ko");
        let kept = local_files::read_bundle(&folder, skill_bake::Preset::open_files).unwrap().unwrap();
        let mut there = local_files::encode_bundle(&kept.files()).unwrap();
        files.sort();
        there.sort();
        assert_eq!(files, there);
        // Seats can read it; it is written in Korean, so parts of it reach them untranslated.
        let presets = |data: &std::path::Path| skill_bake::ServedPresets::new(crate::preset_files(loom_storage_io::AppData(data.to_path_buf())), |_, _| {});
        assert!(presets(&std::env::temp_dir().join("loom-shipped-test")).serve("default", &preset).is_ok(), "with no plugin on the computer");
        // With the plugins the app installs, its orchestrator reads the one placed for it at first, and no other role does.
        use loom_contract::SeatPresets;
        let dir = tempfile::tempdir().unwrap();
        let data = loom_storage_io::AppData(dir.path().to_path_buf());
        crate::plugins::install(&data).unwrap();
        let presets = presets(dir.path());
        presets.serve("default", &preset).unwrap();
        let layout = serde_json::json!({"workspaces": [{"id": "w1", "name": "w", "tabs": [{"id": "host-test-seat"}]}]});
        data.access(loom_storage_io::Record::Workspaces, |path| local_files::write_app_json(path, &layout)).unwrap();
        assert!(!presets.list("default", "roles.worker", "host-test-seat").unwrap().contains(&"plugins.next-task".to_owned()));
        let read = |id: &str| presets.read("default", "roles.orchestrator", "host-test-seat", id).unwrap();
        assert!(read("roles.orchestrator").contains("`xhana read plugins.next-task`: "));
        let text = read("plugins.next-task");
        let folder = loom_storage_io::seat_values("host-test-seat");
        std::fs::remove_dir_all(&folder).unwrap();
        assert!(text.contains("\"tasks\": []") && text.contains(&folder.join("next-task").join("data.jsonc").display().to_string()), "{text}");
        println!("{text}");
    }

    #[test]
    fn the_security_review_stands_alone_outside_every_preset() {
        use loom_contract::{BUILTIN, SeatPresets};
        let review = skill_bake::SECURITY_REVIEW_ROLE;
        let dir = tempfile::tempdir().unwrap();
        let presets = skill_bake::ServedPresets::new(crate::preset_files(loom_storage_io::AppData(dir.path().to_path_buf())), |_, _| {});
        assert_eq!(presets.list(BUILTIN, review, "tab").unwrap(), [review]);
        let text = presets.read(BUILTIN, review, "tab", review).unwrap();
        assert!(text.contains("## 판정") && presets.documents(BUILTIN, review, "tab").unwrap().entry == Some(text));
        let alone = presets.wiring(BUILTIN).unwrap();
        assert!(alone.peers.is_empty() && alone.seats.is_empty());
        let wiring = presets.wiring("default").unwrap();
        assert!(!wiring.seats.contains(&review.to_owned()) && !wiring.peers.contains_key(review) && !wiring.peers["roles.worker"].contains_key(review));
    }

    #[test]
    fn the_builders_guides_say_what_the_app_takes() {
        use loom_contract::{ArgForm::{Count, Flag, Group, List, Many, Switch}, SeatPresets};
        let dir = tempfile::tempdir().unwrap();
        let data = loom_storage_io::AppData(dir.path().to_path_buf());
        let presets = skill_bake::ServedPresets::new(crate::preset_files(loom_storage_io::AppData(dir.path().to_path_buf())), |_, _| {});
        let builder = skill_bake::BUILDER_ROLE;
        let read = |id: &str| presets.read("new", builder, "tab", id).unwrap();
        // Its own document names the two authoring guides and inlines its commands.
        let role = read(builder);
        let guides = ["skills.system_plugin-authoring", "skills.system_skill-authoring"];
        for guide in guides { assert!(role.contains(&format!("- `xhana read {guide}`: ")), "{role}"); }
        // The commands it talks by are written out in it, in the app's words every list has them in.
        let shipped = |id: &str| presets.read("new", "roles.orchestrator", "tab", &format!("commands.{id}")).unwrap();
        for id in ["talk", "askuser", "extension"] {
            let told = shipped(id);
            assert!(role.contains(&told) && told.lines().count() > 5, "{id}: {role}");
        }
        let [plugin, skill] = guides.map(read);
        for verb in loom_contract::XHANA.iter().filter(|verb| !matches!(verb.word, "read" | "receive")) {
            let line = skill.lines().find(|line| line.starts_with('|') && line.contains(&format!("`xhana {}", verb.word))).unwrap_or_else(|| panic!("{} is not told", verb.word));
            for arg in verb.args {
                if let Flag(flag) | Many(flag) | Count(flag) | List(flag) | Group(flag, _) = arg.form {
                    assert!(skill.contains(&format!("{flag} ")), "{} {flag} is not told: {line}", verb.word);
                }
                if let Switch(flag) = arg.form {
                    assert!(line.contains(&format!("[{flag}]")), "{} {flag} is not told: {line}", verb.word);
                }
            }
        }
        for word in ["receive", "respond", "request"] { assert!(plugin.contains(&format!("xhana {word}")), "{word}"); }
        // The example, as a reader copies it, is one the app takes, and agents are told of it.
        let example = plugin.split_once("```toml\n").unwrap().1.split_once("```").unwrap().0;
        let folder = data.plugins().join("notion");
        std::fs::create_dir_all(&folder).unwrap();
        for (file, text) in [("plugin.toml", example), ("recent.json", "{}")] { std::fs::write(folder.join(file), text).unwrap(); }
        let manifest = crate::plugins::shelf(&data).manifest("notion").unwrap();
        assert_eq!((manifest.data.len(), manifest.scripts.len()), (1, 1));
        assert!(crate::plugins::offers(&data).iter().any(|offer| offer.name == "notion" && offer.guide.is_ok() && !offer.known));
        // The files shown in the skill guide are a preset the app opens, once the role its edge names is there.
        let mut shown: Vec<(String, String)> = skill.split("```toml\n# ").skip(1).map(|block| {
            let (name, text) = block.split_once("```").unwrap().0.split_once('\n').unwrap();
            (name.to_owned(), text.to_owned())
        }).collect();
        assert_eq!(shown.len(), 7);
        for (name, kind) in [("roles/reviewer.toml", "Role"), ("skills/report.toml", "Skill")] {
            shown.push((name.into(), format!("kind = \"{kind}\"\n")));
        }
        local_files::decode_bundle(&shown, skill_bake::Preset::open_files).unwrap();
        // The builder is the app's: the entry enters it, and the orchestrator talks with it.
        assert!(skill_bake::default_preset("ko").iter().all(|(_, text)| !text.contains("system_")));
        assert!(presets.read("new", "roles.orchestrator", "tab", "roles.orchestrator").unwrap().contains("- roles.system_builder · "));
        assert!(!presets.read("new", "roles.worker", "tab", "roles.worker").unwrap().contains("roles.system_builder"));
        assert!(presets.wiring("new").unwrap().seats.contains(&builder.to_owned()));
    }

    #[test]
    fn every_xhana_command_is_an_agents_and_is_served() {
        let served = include_str!("xhana.rs");
        for verb in loom_contract::XHANA {
            assert_eq!(crate::access(verb.command), Some(loom_contract::Access::Agent), "{}", verb.word);
            assert!(served.contains(&format!("\"{}\"", verb.command)), "{} is not served", verb.command);
        }
    }

    #[test]
    fn a_place_in_a_file_is_asked_in_the_repository_the_file_is_in() {
        use serde_json::json;
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".git")).unwrap();
        std::fs::create_dir_all(dir.path().join("ui/git")).unwrap();
        let file = dir.path().join("ui/git/Git.tsx").to_string_lossy().into_owned();
        let asked: super::CodeAsk = serde_json::from_value(json!({ "path": file, "line": 306, "column": 30 })).unwrap();
        let (root, ask, limit) = asked.ask().ok().unwrap();
        assert_eq!((root.as_path(), limit), (dir.path(), 50));
        assert!(matches!(ask, loom_code_nav::Ask::At { line: 306, column: Some(30), .. }));
        assert!(serde_json::from_value::<super::CodeAsk>(json!({ "line": 3 })).unwrap().ask().is_err(), "nothing to ask about");
    }

    #[test]
    fn levels() {
        use loom_contract::{Access, Scope};
        for name in ["plugin_list", "plugin_view", "plugin_follow", "plugin_unfollow", "plugin_data", "plugin_save", "plugin_state", "plugin_open", "plugin_run", "plugin_stop", "plugin_close", "plugin_review"] {
            assert_eq!(crate::access(name), Some(Access::Device(Scope::Manage)));
        }
        for name in ["command_history", "save_command_history", "desktop_directory", "host_folders", "fs_search", "fs_search_cancel", "fs_replace", "fs_write", "fs_edit_lines", "fs_rename", "fs_delete", "fs_paste", "file_preview", "save_workspace_layout", "save_bookmarks", "save_preset", "create_preset", "apply_preset", "save_pins"] {
            assert_eq!(crate::access(name), Some(Access::Device(Scope::Manage)));
        }
        assert_eq!(crate::access("terminal_frame"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("syntax_spans"), Some(Access::Device(Scope::View)));
        for name in ["code_definition", "code_references", "code_implementations"] {
            assert_eq!(crate::access(name), Some(Access::Device(Scope::Manage)));
        }
        assert_eq!(crate::access("terminal_identities"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("terminal_input"), Some(Access::Device(Scope::Manage)));
        assert_eq!(crate::access("app_update"), Some(Access::Device(Scope::Manage)));
        assert_eq!(crate::access("app_latest"), Some(Access::Device(Scope::View)));
        // Reading an agent session is viewing; starting, prompting or answering it is managing.
        assert_eq!(crate::access("agent_follow"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("user_activity"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("agent_unfollow"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("agent_chat"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("runtime_answer"), Some(Access::Device(Scope::Manage)));
        for name in ["runtime_offer", "runtime_finish", "runtime_targets"] {
            assert_eq!(crate::access(name), Some(Access::Local));
        }
        assert_eq!(crate::access("agent_identities"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("agent_activities"), Some(Access::Device(Scope::View)));
        for name in ["agent_start", "agent_open_history", "agent_prepare", "agent_resume", "agent_prompt", "agent_cancel", "agent_permission", "agent_answer", "agent_set_config", "agent_refresh_options", "agent_schedule_retry", "agent_catalog_refresh", "agent_add", "agent_remove", "agent_set", "agent_installed", "agent_sign_in", "agent_try_model"] {
            assert_eq!(crate::access(name), Some(Access::Device(Scope::Manage)), "{name}");
        }
        assert_eq!(crate::access("save_settings"), Some(Access::Device(Scope::Manage)));
        assert_eq!(crate::access("remote_enable"), Some(Access::Local));
        assert_eq!(crate::access("remote_revoke"), Some(Access::Local));
        assert_eq!(crate::access("remote_set_scope"), Some(Access::Local));
        assert_eq!(crate::access("pair_claim"), Some(Access::Public));
        assert_eq!(crate::access("notice_test"), Some(Access::Device(Scope::View)));
        // A view-only device may still see itself and unpair itself.
        assert_eq!(crate::access("remote_leave"), Some(Access::Device(Scope::View)));
        // Native features never go over the network.
        for native in ["import_project", "export_project", "import_node", "export_node",
            "workspace_pick_folder", "save_window"] {
            assert_eq!(crate::access(native), None, "{native}");
        }
    }
}
