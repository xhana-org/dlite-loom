//! The command table: each command's arguments (named as the screen sends them) and the module
//! call it routes to. Access was checked by the web host before a command gets here.

use crate::{Core, easy, now_ms};
use loom_contract::{Access, Principal, Reach, Scope};
use std::sync::Arc;
use loom_storage_io::{AppData, Record};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::path::PathBuf;

type Answer = Result<Value, Value>;

fn changed(core: &Core, event: &'static str, revision: Result<u64, &'static str>) -> Answer {
    let revision = revision.map_err(|e| json!(e))?;
    core.publish(event, Access::Device(Scope::View), json!(revision));
    ok(revision)
}

fn args<T: DeserializeOwned>(value: Value) -> Result<T, Value> {
    serde_json::from_value(value).map_err(|_| json!("ARGS"))
}

fn ok<T: Serialize>(value: T) -> Answer {
    serde_json::to_value(value).map_err(|_| json!("FORMAT"))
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
}

#[derive(Deserialize)]
struct Attach {
    directory: PathBuf,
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
}

#[derive(Deserialize)]
struct SavePreset {
    revision: u64,
    key: String,
    preset: skill_bake::Document,
}

#[derive(Deserialize)]
struct Bake {
    project: skill_bake::Project,
    id: String,
}

#[derive(Deserialize)]
struct Data {
    data: skill_bake::Document,
}

#[derive(Deserialize)]
struct LayoutKey {
    key: String,
}

#[derive(Deserialize)]
struct SaveLayout {
    revision: u64,
    key: String,
    layout: Option<skill_bake::Layout>,
}

#[derive(Deserialize)]
struct Keys {
    keys: Vec<String>,
}

#[derive(Deserialize)]
struct Workspaces {
    revision: u64,
    layout: loom_workspace::Layout,
}

#[derive(Deserialize)]
struct SaveBookmarks {
    revision: u64,
    bookmarks: loom_bookmarks::Bookmarks,
}

#[derive(Deserialize)]
struct Agent {
    agent: String,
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
struct Files {
    root: PathBuf,
    layer: loom_git::LayerKey,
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
struct Create {
    root: PathBuf,
    branch: String,
    start: String,
}

/// Files to stage or unstage; none means every change.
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
struct CommitArgs {
    root: PathBuf,
    message: String,
}

#[derive(Deserialize)]
struct Claim {
    code: String,
    #[serde(default)]
    name: String,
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

#[derive(Deserialize)]
struct PushScheduleReset {
    at_s: i64,
}

/// An agent the user typed in: its key, and the ACP adapter program that starts it (one word).
#[derive(Serialize, Deserialize)]
pub(crate) struct CustomAdapter {
    key: String,
    command: Vec<String>,
}

impl CustomAdapter {
    fn adapter(&self) -> acp_runtime::Adapter {
        acp_runtime::Adapter { key: self.key.clone(), name: self.key.clone(), command: self.command.clone(), install: Vec::new() }
    }
}

/// The user's adapters, as saved; the runtime starts them next to the built-in ones.
/// The pipeline a new user starts from, in the language they read.
fn shipped_preset() -> Result<skill_bake::Document, loom_file::Unreadable> {
    loom_file::decode_project(skill_bake::default_preset(loom_policy::store().current().language), skill_bake::VERSION, skill_bake::Document::open)
}

/// Loom `key` as last saved, or the shipped one when it was never saved: what the editor opens.
pub(crate) fn saved_preset(data: &AppData, key: &str) -> Option<skill_bake::Document> {
    match loom_file::read_project(&data.preset_source(key), skill_bake::VERSION, skill_bake::Document::open) {
        Ok(Some(saved)) => Some(saved),
        Ok(None) => shipped_preset().ok(),
        Err(_) => None,
    }
}

pub(crate) fn load_custom_adapters(core: &Core) {
    let saved: Vec<CustomAdapter> = core.data().access(Record::AgentAdapters, loom_file::read_app_json).unwrap_or_default();
    core.agents.runtime().set_custom(saved.iter().map(CustomAdapter::adapter));
}

/// One word a command line takes as is: letters, digits and `. _ - : /`, not starting with `-`.
fn plain_word(text: &str) -> bool {
    (1..=128).contains(&text.len()) && !text.starts_with('-')
        && text.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-:/".contains(&b))
}

#[derive(Deserialize)]
struct AgentKey {
    agent: String,
}

/// The agents the app can start, whether each is installed (and how to install it), and the
/// settings each offered last, for choosing before a session opens.
fn agent_registry(core: &Core) -> Answer {
    let builtin: Vec<String> = acp_runtime::builtin().into_iter().map(|a| a.key).collect();
    let agents: Vec<Value> = core.agents.runtime().adapters().iter().map(|a| json!({
        "key": a.key,
        "name": a.name,
        "installed": a.installed(),
        "install": (!a.install.is_empty()).then(|| a.install.join(" ")),
        "custom": !builtin.contains(&a.key),
    })).collect();
    ok(json!({ "agents": agents, "options": core.agents.cached_options() }))
}

fn git_view(core: &Core) -> Result<loom_git::View, loom_git::Problem> {
    Ok(core.data().access(Record::GitView, loom_file::read_app_json)?)
}

fn save_git_view(core: &Core, update: impl FnOnce(&mut loom_git::View)) -> Result<(), loom_git::Problem> {
    Ok(core.data().access(Record::GitView, |path| loom_file::update_app_json(path, update))?)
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
        "site": easy_site(core),
        "custom_site": easy.site,
        "relays": easy::relays(core),
    });
    ok(json!({ "status": status, "url": url, "qr": qr, "port": core.port(), "easy": easy }))
}

/// The site Easy Connect's links open: the user's own, or the one this build names.
fn easy_site(core: &Core) -> Option<String> {
    core.remote.easy_status().site.or_else(|| core.easy_site.clone())
}

/// A new one-time link (and its QR) that lets a device in and pairs it.
fn easy_link(core: &Core) -> Answer {
    let site = easy_site(core).ok_or_else(|| json!("NO_SITE"))?;
    let public = easy::public(core).ok_or_else(|| json!("REMOTE_OFF"))?;
    let relays = core.remote.easy().map(|setup| setup.relays).unwrap_or_default();
    let ticket = core.remote.ticket(now_ms()).map_err(|e| json!(e))?;
    let url = loom_remote::easy_link(&site, &public, &ticket.ticket, &relays);
    let qr = loom_remote::address_qr(&url).map_err(|e| json!(e))?;
    ok(json!({ "url": url, "qr": qr, "expires_ms": ticket.expires_ms }))
}

fn remote_changed(core: &Core) {
    core.publish("remote-changed", Access::Local, Value::Null);
}

#[derive(Deserialize)]
struct Site {
    site: Option<String>,
}

/// Whose notifications a caller manages: its device, or the desktop.
fn push_owner(caller: &Principal<String>) -> &str {
    match caller {
        Principal::Device { id, .. } => id,
        Principal::Local | Principal::Anonymous | Principal::Agent { .. } => DESKTOP,
    }
}
const DESKTOP: &str = "desktop";

#[derive(Deserialize)]
struct PushState {
    endpoint: Option<String>,
}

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

pub(crate) fn run(core: &Arc<Core>, caller: &Principal<String>, name: &str, a: Value) -> Answer {
    if crate::xhana::is_command(name) {
        return crate::xhana::run(core, caller, name, a);
    }
    match name {
        "push_state" => {
            let a: PushState = args(a)?;
            let key = core.push.public_key(core.save_push()).map_err(|e| json!(e))?;
            let subscribed = a.endpoint.is_some_and(|e| core.push.subscribed(push_owner(caller), &e));
            ok(json!({ "key": key, "subscribed": subscribed }))
        }
        "push_subscribe" => {
            let a: PushSubscribe = args(a)?;
            let target = loom_contract::PushTarget { endpoint: a.endpoint.as_str(), p256dh: &a.p256dh, auth: &a.auth };
            done(core.push.subscribe(push_owner(caller), target, now_ms(), core.save_push()))
        }
        "push_unsubscribe" => {
            let a: PushEndpoint = args(a)?;
            done(core.push.unsubscribe(push_owner(caller), &a.endpoint, core.save_push()))
        }
        "push_test" => {
            // Devices that expired since they subscribed get nothing more.
            let devices: Vec<String> = core.remote.devices(now_ms()).into_iter().map(|d| d.id).collect();
            core.push.retain_owners(|o| o == DESKTOP || devices.iter().any(|d| d == o), core.save_push()).map_err(|e| json!(e))?;
            let to = match caller {
                Principal::Local => None,
                _ => Some(push_owner(caller)),
            };
            done(core.runtime.block_on(core.push.test(to, now_ms(), core.save_push())))
        }
        "templates" => ok(skill_bake::templates()),
        "graph_rules" => ok(skill_bake::graph_rules()),
        "seed_words" => ok(skill_bake::locales()),
        "default_preset" => done(shipped_preset()),
        "bake" => {
            let a: Bake = args(a)?;
            ok(skill_bake::bake(&a.project, &a.id))
        }
        "chat_roles" => ok(loom_agent_session::chat_roles(&core.data(), &args::<LayoutKey>(a)?.key)),
        "plan_export" => {
            let a: Data = args(a)?;
            ok(skill_bake::plan_export(&a.data))
        }
        "default_message_directory" => ok(loom_storage_io::default_message_directory()),
        "host_folders" => done(loom_file::folders(args(a)?)),
        "fs_rename" => done(loom_file::rename_entry(args(a)?)),
        "fs_delete" => done(loom_file::delete_entry(args(a)?)),
        "fs_paste" => done(loom_file::paste_entry(args(a)?)),
        // Unlike a chat or terminal link, a path picked in a folder tab or typed in the address bar
        // need not appear anywhere first: browsing the host's folders already reaches it.
        "file_preview" => {
            let a: PreviewPath = args(a)?;
            let lower = a.path.trim_start().to_ascii_lowercase();
            if lower.starts_with("http://") || lower.starts_with("https://") {
                return Err(json!("link"));
            }
            if a.base.is_none() && !std::path::Path::new(a.path.trim()).is_absolute() {
                return Err(json!("path"));
            }
            done(loom_file::terminal_link_in(&a.path, a.base.as_deref()))
        }
        "load_layout" => {
            let key = args::<LayoutKey>(a)?.key;
            done(core.layouts.read(|| core.data().access(Record::Layouts, |path| {
                loom_file::read_app_json::<skill_bake::Layouts>(path).map(|mut records| records.remove(&key))
            })))
        }
        "save_layout" => {
            let a: SaveLayout = args(a)?;
            changed(core, "layouts-changed", core.layouts.commit(a.revision, || {
                core.data().access(Record::Layouts, |path| {
                    loom_file::update_app_json(path, |records: &mut skill_bake::Layouts| match a.layout {
                        Some(layout) => { records.insert(a.key, layout); }
                        None => { records.remove(&a.key); }
                    })
                })
            }))
        }
        "load_preset" => {
            let source = core.data().preset_source(&args::<LayoutKey>(a)?.key);
            done(core.presets.read(|| loom_file::read_project(&source, skill_bake::VERSION, skill_bake::Document::open)))
        }
        // Seats go on reading the loom's last save that passed; the editor learns whether this one did,
        // and which nodes reach agents untranslated.
        "save_preset" => {
            let a: SavePreset = args(a)?;
            let source = core.data().preset_source(&a.key);
            let published = core.data().preset_published(&a.key);
            let manifest = core.data().preset_manifest(&a.key);
            // The source is kept whenever its schema holds; the published skills follow only a clean bake.
            // A schema error names where it is, so the editor can say what could not be saved.
            a.preset.validate().map_err(|e| json!(e))?;
            let revision = core.presets.commit(a.revision, || {
                loom_file::write_project(&source, skill_bake::VERSION, &a.preset.file())?;
                if let Ok(files) = skill_bake::publish_entries(&a.preset) {
                    loom_file::write_published(&published, files)?;
                    loom_file::write_app_json(&manifest, &skill_bake::publish_manifest(&a.preset))?;
                }
                Ok(())
            });
            let revision = revision.map_err(|e| json!(e))?;
            let served = core.looms.serve(&a.key, &a.preset).ok();
            core.publish("presets-changed", Access::Device(Scope::View), json!(revision));
            ok((revision, served))
        }

        "terminal_start" => {
            let a: Start = args(a)?;
            done(core.terminal.start(&a.tab, a.cols, a.rows, a.directory.as_deref()))
        }
        "terminal_input" => {
            let a: TabInput = args(a)?;
            let by = match caller {
                Principal::Device { id, .. } => loom_terminal::Writer::Device(id.clone()),
                Principal::Local | Principal::Anonymous | Principal::Agent { .. } => loom_terminal::Writer::Desktop,
            };
            done(core.terminal.input(&a.tab, &by, a.input))
        }
        "terminal_link" => {
            let a: TabTarget = args(a)?;
            done(core.terminal.open_link(&a.tab, &a.target, loom_file::terminal_link))
        }
        "terminal_close" => {
            core.terminal.close(&args::<Tab>(a)?.tab);
            ok(())
        }
        // The rows a reader holding `revision` lacks; null when that is still the screen.
        "terminal_frame" => {
            let a: FrameArgs = args(a)?;
            ok(core.terminal.terminal_update(&a.tab, a.revision))
        }
        // A hidden tab whose screen is still the reader's stops reading; `terminal-wake` (data: tab)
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
        "model_keys" => ok(core.agents.model_keys(&args::<Keys>(a)?.keys)),
        // A new conversation in the tab, working in its workspace's folder.
        "agent_start" => {
            let a: AgentStart = args(a)?;
            done(core.agents.start(&a.tab, &a.agent, a.directory.as_deref(), a.settings, a.seat))
        }
        // The tab's session after a restart (or an agent that ended): false when it has none.
        "agent_resume" => ok(core.agents.restore(&args::<Tab>(a)?.tab)),
        "agent_prompt" => {
            let a: AgentPrompt = args(a)?;
            done(core.agents.prompt(&a.tab, a.prompt))
        }
        "agent_cancel" => {
            core.agents.cancel(&args::<Tab>(a)?.tab);
            ok(())
        }
        "agent_permission" => {
            let a: AgentAnswer = args(a)?;
            core.agents.answer(&a.tab, a.request, a.choice.as_deref());
            ok(())
        }
        // The user's answers to a questionnaire the tab's agent put to them, or null to decline it.
        "agent_answer" => {
            let a: QuestionAnswer = args(a)?;
            done(core.agents.answer_questions(&a.tab, &a.question, a.answers))
        }
        "agent_set_config" => {
            let a: AgentSetting = args(a)?;
            done(core.runtime.block_on(core.agents.set_option(&a.tab, &a.id, a.value)))
        }
        // A provider typed in: an ACP adapter program, started by its name.
        "agent_add" => {
            let key = args::<AgentKey>(a)?.agent;
            if !plain_word(&key) {
                return Err(json!("word"));
            }
            core.data().access(Record::AgentAdapters, |path| loom_file::update_app_json(path, |saved: &mut Vec<CustomAdapter>| {
                saved.retain(|c| c.key != key);
                saved.push(CustomAdapter { key: key.clone(), command: vec![key.clone()] });
            })).map_err(|e| json!(e))?;
            load_custom_adapters(core);
            agent_registry(core)
        }
        "agent_forget_choice" => {
            let a: AgentChoice = args(a)?;
            core.agents.forget_choice(&a.agent, &a.id, &a.value);
            agent_registry(core)
        }
        // Turns since the reader's cursor, and the session's status when it changed; null: no session.
        "agent_chat" => {
            let a: AgentChat = args(a)?;
            ok(core.agents.read(&a.tab, a.cursor))
        }
        // A link or file path from the tab's conversation: a web page opens in the browser, a file previews.
        "agent_link" => {
            let a: TabTarget = args(a)?;
            if !core.agents.mentions(&a.tab, &a.target) {
                return Err(json!("link"));
            }
            let dir = core.agents.status(&a.tab).map(|s| s.directory.clone());
            done(loom_file::terminal_link_in(&a.target, dir.as_deref()))
        }
        // A file from the device's picker, saved into the project; its path goes with a prompt.
        "agent_attach" => {
            let a: Attach = args(a)?;
            done(loom_file::save_attachment(&a.directory, &a.name, &a.data).map(|path| path.display().to_string()))
        }
        "agent_close" => {
            core.agents.close(&args::<Tab>(a)?.tab);
            ok(())
        }
        "agent_delete" => {
            core.agents.delete(&args::<Tab>(a)?.tab);
            ok(())
        }
        "agent_refresh_options" => {
            let a: AgentRefreshOptions = args(a)?;
            let dir = a.directory.filter(|d| d.is_absolute() && d.is_dir())
                .or_else(std::env::home_dir).ok_or_else(|| json!("FOLDER"))?;
            if let Some(key) = a.agent.filter(|k| !k.is_empty()) {
                let _ = core.runtime.block_on(core.agents.probe_options(&key, &dir));
            } else {
                let _ = core.runtime.block_on(core.agents.probe_installed(&dir));
            }
            core.publish("agent-registry-changed", Access::Device(Scope::View), Value::Null);
            agent_registry(core)
        }
        "agent_schedule_retry" => {
            let a: AgentScheduleRetry = args(a)?;
            done(core.agents.schedule_retry(&a.tab, a.at_s))
        }
        "push_schedule_reset" => {
            let at_s = args::<PushScheduleReset>(a)?.at_s;
            let host = core.clone();
            core.runtime.spawn(async move {
                let _ = host.push.remind_at(loom_push::Note::QuotaReset, at_s, host.save_push()).await;
            });
            ok(())
        }

        "workspace_layout" => done(core.workspaces.read(|| {
            core.data().access(Record::Workspaces, loom_file::read_app_json).map(loom_workspace::Layout::normalized)
        })),
        "save_workspace_layout" => {
            let a = args::<Workspaces>(a)?;
            let layout = a.layout.normalized();
            changed(core, "workspaces-changed", core.workspaces.commit(a.revision, || {
                core.data().access(Record::Workspaces, |path| loom_file::write_app_json(path, &layout))
            }))
        }

        "bookmarks" => done(core.bookmarks.read(|| {
            core.data().access(Record::Bookmarks, loom_file::read_app_json).map(loom_bookmarks::Bookmarks::normalized)
        })),
        "save_bookmarks" => {
            let bookmarks = args::<SaveBookmarks>(a)?;
            let marks = bookmarks.bookmarks.normalized();
            changed(core, "bookmarks-changed", core.bookmarks.commit(bookmarks.revision, || {
                core.data().access(Record::Bookmarks, |path| loom_file::write_app_json(path, &marks))
            }))
        }

        "quota_snapshot" => ok(core.quota.snapshot()),
        "quota_refresh" => ok(core.quota.refresh(&args::<Agent>(a)?.agent)),
        "quota_refresh_all" => ok(core.quota.refresh_all()),

        "settings" => ok(loom_policy::store().view()),
        // Subscribers and `settings-changed` hear about it only once the file is written.
        "save_settings" => {
            let changes = args::<Changes>(a)?.changes;
            let data = core.data();
            done(loom_policy::store().edit(changes, |document| {
                data.access(Record::Settings, |path| loom_file::write_app_json(path, document))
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
        // Points the worktree's agent base documents at the published entry before an agent starts.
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
            let request = core.remote.claim(&a.code, &a.name, now_ms()).map_err(|e| json!(e))?;
            remote_changed(core);
            ok(json!({ "request": request }))
        }
        "pair_collect" => ok(core.remote.collect(&args::<RequestArgs>(a)?.request, now_ms())),

        // Remote access, from the desktop only.
        "remote_status" => remote_status(core),
        "remote_enable" => {
            core.remote.enable(core.port(), core.save_remote());
            remote_changed(core);
            remote_status(core)
        }
        "remote_disable" => {
            core.remote.disable(core.port(), core.save_remote());
            core.disconnect(|reach, _| *reach == Reach::Remote);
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
            core.resync(&a.device);
            remote_changed(core);
            ok(())
        }
        "remote_revoke" => {
            let device = args::<Revoke>(a)?.device;
            core.remote.revoke(&device, core.save_remote()).map_err(|e| json!(e))?;
            core.disconnect(|_, principal| matches!(principal, Principal::Device { id, .. } if *id == device));
            // Not saved now is dropped at the next send, which keeps only devices still paired.
            let _ = core.push.retain_owners(|owner| owner != device, core.save_push());
            remote_changed(core);
            ok(())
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
            core.disconnect(|reach, _| matches!(reach, Reach::Peer(_)));
            remote_changed(core);
            saved.map_err(|e| json!(e))?;
            remote_status(core)
        }
        "remote_easy_link" => easy_link(core),
        "remote_easy_site" => {
            let a: Site = args(a)?;
            core.remote.set_site(a.site.as_deref(), core.save_remote()).map_err(|e| json!(e))?;
            remote_changed(core);
            remote_status(core)
        }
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
    fn the_shipped_preset_reads_and_publishes_with_no_issue() {
        let shipped = skill_bake::default_preset("ko");
        assert_eq!(skill_bake::default_preset("xx"), shipped, "a language with no preset of its own gets the first one shipped");
        let preset = loom_file::decode_project(shipped, skill_bake::VERSION, skill_bake::Document::open).unwrap();
        let files = skill_bake::publish_entries(&preset).unwrap();
        assert!(files.iter().any(|f| f.relative.ends_with(loom_contract::WIRING_FILE)));
        // The text the app saves is the text it ships, character for character.
        let text = String::from_utf8(loom_file::encode_project(skill_bake::VERSION, &preset.file()).unwrap()).unwrap();
        assert_eq!(text, shipped);
        let sections: Vec<&str> = text.lines().filter(|l| l.starts_with(|c: char| c.is_ascii_alphabetic())).map(|l| l.split(':').next().unwrap()).collect();
        assert_eq!(sections, ["version", "serial", "definitions", "edges", "nodes"]);
        assert!(text.contains("key: \"orchestrator\"") && text.contains("key: \"worker\""));
        // Seats read it in English through and through.
        assert_eq!(skill_bake::ServedLooms::new(|_| None).serve("default", &preset), Ok(Vec::new()));
    }

    #[test]
    fn the_shipped_preset_teaches_every_xhana_command_and_flag() {
        use loom_contract::ArgForm;
        let preset = skill_bake::default_preset("ko");
        let lines: Vec<&str> = preset.lines().collect();
        let indent = |line: &str| line.len() - line.trim_start().len();
        // `read` is taught where it is used: the first request names it, and each document enters
        // the next by it.
        for verb in loom_contract::XHANA.iter().filter(|v| v.word != "read") {
            let head = format!("xhana {}", verb.word);
            let at = lines.iter().position(|l| l.trim_start() == head || l.trim_start().starts_with(&format!("{head} ")));
            let at = at.unwrap_or_else(|| panic!("{head} is not taught"));
            let flags: Vec<&str> = lines[at + 1..].iter().take_while(|l| indent(l) > indent(lines[at])).map(|l| l.trim_start()).collect();
            for arg in verb.args {
                if let ArgForm::Flag(flag) | ArgForm::Many(flag) | ArgForm::Count(flag) = arg.form {
                    assert!(flags.iter().any(|l| l.starts_with(&format!("{flag}: "))), "{head} {flag} is not taught under its command");
                }
            }
        }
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
    fn levels() {
        use loom_contract::{Access, Scope};
        for name in ["host_folders", "fs_rename", "fs_delete", "fs_paste", "file_preview", "save_workspace_layout", "save_bookmarks", "save_layout", "save_preset"] {
            assert_eq!(crate::access(name), Some(Access::Device(Scope::Manage)));
        }
        assert_eq!(crate::access("terminal_frame"), Some(Access::Device(Scope::View)));
        assert_eq!(crate::access("terminal_input"), Some(Access::Device(Scope::Manage)));
        // Reading an agent session is viewing; starting, prompting or answering it is managing.
        assert_eq!(crate::access("agent_chat"), Some(Access::Device(Scope::View)));
        for name in ["agent_start", "agent_resume", "agent_prompt", "agent_cancel", "agent_permission", "agent_answer", "agent_set_config", "agent_close", "agent_delete", "agent_refresh_options", "agent_schedule_retry"] {
            assert_eq!(crate::access(name), Some(Access::Device(Scope::Manage)), "{name}");
        }
        assert_eq!(crate::access("save_settings"), Some(Access::Device(Scope::Manage)));
        assert_eq!(crate::access("remote_enable"), Some(Access::Local));
        assert_eq!(crate::access("remote_revoke"), Some(Access::Local));
        assert_eq!(crate::access("remote_set_scope"), Some(Access::Local));
        assert_eq!(crate::access("pair_claim"), Some(Access::Public));
        assert_eq!(crate::access("push_test"), Some(Access::Device(Scope::View)));
        // Native features never go over the network.
        for native in ["import_project", "export_project", "export_bundle", "run_script", "pick_script", "import_script",
            "import_documents", "inspect_files", "workspace_pick_folder", "save_window"] {
            assert_eq!(crate::access(native), None, "{native}");
        }
    }
}
