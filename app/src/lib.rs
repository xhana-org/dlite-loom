use tauri::{Emitter, Manager};
use loom_storage_io::{AppData, Record};
#[tauri::command]
fn templates() -> skill_bake::Templates {
    skill_bake::templates()
}

#[tauri::command]
fn seed_documents(documents: Vec<(String, String)>, preset: bool) -> Vec<String> {
    documents.iter().map(|(text, path)| skill_bake::seed_document(text, path, preset)).collect()
}

#[tauri::command]
fn graph_rules() -> &'static skill_bake::GraphRules {
    skill_bake::graph_rules()
}

#[tauri::command]
async fn bake(project: skill_bake::Project, id: String) -> skill_bake::Output {
    skill_bake::bake(&project, &id)
}

#[tauri::command]
async fn open_project(
    files: tauri::State<'_, loom_file::Files>,
) -> Result<Option<loom_file::Selection<skill_bake::Document>>, &'static str> {
    files.open(skill_bake::VERSION, skill_bake::Document::validate)
}

#[tauri::command]
async fn save_project(
    files: tauri::State<'_, loom_file::Files>,
    token: Option<String>,
    data: skill_bake::Document,
) -> Result<Option<loom_file::Selection<()>>, &'static str> {
    files.save(
        token,
        data,
        skill_bake::VERSION,
        skill_bake::Document::validate,
    )
}

#[tauri::command]
async fn plan_export(data: skill_bake::Document) -> skill_bake::ExportPlan {
    skill_bake::plan_export(&data)
}

#[tauri::command]
async fn export_bundle(
    data: skill_bake::Document,
) -> Result<Option<std::path::PathBuf>, &'static str> {
    skill_bake::export_bundle(&data, loom_file::encode_project, loom_file::write_bundle)
}

#[tauri::command]
async fn import_script() -> Result<Option<(String, String, String)>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::import_script).await.map_err(|_| "PICK")?
}

#[tauri::command]
fn default_report_directory() -> std::path::PathBuf {
    loom_storage_io::default_report_directory()
}

#[tauri::command]
async fn pick_report_directory() -> Result<Option<std::path::PathBuf>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::pick_report_directory).await.map_err(|_| "PICK")
}

#[tauri::command]
async fn pick_script() -> Result<Option<std::path::PathBuf>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::pick_script).await.map_err(|_| "PICK")
}

#[tauri::command]
async fn run_script(path: std::path::PathBuf, args: Vec<String>) -> Result<Option<i32>, &'static str> {
    tauri::async_runtime::spawn_blocking(move || {
        skill_bake::run_local(path, args, loom_file::confirm_and_run)
    }).await.map_err(|_| "SCRIPT_RUN")?
}

/// Markdown/YAML among dropped paths, read for import. The screen calls this only for drops
/// outside the terminal, so a path dropped there is typed instead of imported.
#[tauri::command]
async fn import_documents(paths: Vec<std::path::PathBuf>) -> Result<Vec<(String, String)>, &'static str> {
    tauri::async_runtime::spawn_blocking(move || loom_file::dropped_documents(paths)).await.map_err(|_| "READ")?
}

#[tauri::command]
async fn inspect_files(
    paths: Vec<std::path::PathBuf>,
    registered: Vec<(String, std::path::PathBuf)>,
) -> Vec<skill_bake::External> {
    skill_bake::inspect_files(paths, registered, loom_file::NativeFiles)
}

/// Model key ("provider/model/effort") → recently written "when to use" notes.
type UsageHistory = std::collections::BTreeMap<String, Vec<String>>;

fn app_data(app: &tauri::AppHandle) -> Result<AppData, &'static str> {
    #[cfg(desktop)]
    let dir = app.path().app_data_dir();
    #[cfg(mobile)]
    let dir = app.path().app_local_data_dir();
    dir.map(AppData).map_err(|_| "PATH")
}

#[tauri::command]
async fn load_layout(app: tauri::AppHandle, key: String) -> Result<Option<skill_bake::Layout>, &'static str> {
    app_data(&app)?.access(Record::Layouts, |path| {
        Ok(loom_file::read_app_json::<skill_bake::Layouts>(path)?.remove(&key))
    })
}

#[tauri::command]
async fn save_layout(app: tauri::AppHandle, key: String, layout: Option<skill_bake::Layout>) -> Result<(), &'static str> {
    app_data(&app)?.access(Record::Layouts, |path| {
        loom_file::update_app_json(path, |records: &mut skill_bake::Layouts| {
            if let Some(layout) = layout {
                records.insert(key, layout);
            } else {
                records.remove(&key);
            }
        })
    })
}

#[tauri::command]
async fn save_window(app: tauri::AppHandle, size: (u32,u32)) -> Result<(), &'static str> {
    app_data(&app)?.access(Record::Window, |path| loom_file::write_app_json(path, &size))
}

#[tauri::command]
async fn usage_history(app: tauri::AppHandle) -> Result<UsageHistory, &'static str> {
    app_data(&app)?.access(Record::ModelUsage, loom_file::read_app_json)
}

#[tauri::command]
async fn save_usage_history(app: tauri::AppHandle, history: UsageHistory) -> Result<(), &'static str> {
    app_data(&app)?.access(Record::ModelUsage, |path| loom_file::write_app_json(path, &history))
}

type Terminal = loom_terminal::Console<local_shell::LocalShell>;

#[tauri::command]
async fn terminal_start(app: tauri::AppHandle, state: tauri::State<'_, Terminal>, tab: String, cols: u16, rows: u16, settle_ms: Option<u64>, directory: Option<std::path::PathBuf>) -> Result<bool, &'static str> {
    let loaded = loom_terminal::load_patterns(|| {
        app_data(&app)?.access(Record::TerminalPatterns, |path| {
            loom_file::read_seeded_json(path, loom_terminal::DEFAULT_PATTERNS)
        })
    });
    state.start(&tab, cols, rows, directory.as_deref())?;
    if let Some(ms) = settle_ms {
        state.set_submit_settle(&tab, std::time::Duration::from_millis(ms.min(5_000)));
    }
    Ok(loaded)
}

#[tauri::command]
async fn terminal_input(app: tauri::AppHandle, state: tauri::State<'_, Terminal>, tab: String, input: loom_terminal::Input) -> Result<(), &'static str> {
    state.input_with_catalog(&tab, input, || app_data(&app)?.access(Record::AgentChoices, loom_file::read_app_json))
}

#[tauri::command]
async fn terminal_link(state: tauri::State<'_, Terminal>, tab: String, target: String) -> Result<Option<loom_file::SourcePreview>, &'static str> {
    state.open_link(&tab, &target, loom_file::terminal_link)
}

/// Ends a closed tab's shell.
#[tauri::command]
async fn terminal_close(state: tauri::State<'_, Terminal>, tab: String) -> Result<(), &'static str> {
    state.close(&tab);
    Ok(())
}

/// Dropped paths typed the way the local shell reads them; the screen decides where they go.
#[tauri::command]
fn terminal_drop_text(paths: Vec<std::path::PathBuf>) -> Result<String, &'static str> {
    local_shell::quote_paths(&paths)
}

#[tauri::command]
async fn terminal_answered(
    state: tauri::State<'_, Terminal>,
    logs: tauri::State<'_, agent_sessions::AgentLogs>,
    tab: String, choice: loom_terminal::Choice, prompt: String,
) -> Result<bool, &'static str> {
    Ok(state.answered(&tab, &choice, &prompt, &*logs))
}

/// Providers and models for the chat dropdowns: the built-in list plus what the user typed in.
#[tauri::command]
async fn agent_catalog(app: tauri::AppHandle) -> Result<loom_terminal::Catalog, &'static str> {
    let custom: loom_terminal::CustomAgents = app_data(&app)?.access(Record::AgentChoices, loom_file::read_app_json)?;
    Ok(custom.catalog())
}

/// Adds (or with `remove`, drops) a provider or model the user typed in.
#[tauri::command]
async fn save_agent_entry(app: tauri::AppHandle, entry: loom_terminal::CustomEntry, remove: bool) -> Result<loom_terminal::Catalog, &'static str> {
    let mut result = Ok(());
    app_data(&app)?.access(Record::AgentChoices, |path| {
        loom_file::update_app_json(path, |custom: &mut loom_terminal::CustomAgents| {
            if remove { custom.remove(&entry) } else { result = custom.add(&entry) }
        })
    })?;
    result?;
    agent_catalog(app).await
}

/// Remembers the last provider, model and effort picked in chat (`None`: send to the shell as typed).
#[tauri::command]
async fn save_agent_choice(app: tauri::AppHandle, choice: Option<loom_terminal::Choice>) -> Result<(), &'static str> {
    let mut result = Ok(());
    app_data(&app)?.access(Record::AgentChoices, |path| {
        loom_file::update_app_json(path, |custom: &mut loom_terminal::CustomAgents| result = custom.choose(choice))
    })?;
    result
}

#[tauri::command]
async fn terminal_frame(
    state: tauri::State<'_, Terminal>,
    logs: tauri::State<'_, agent_sessions::AgentLogs>,
    tab: String,
    chat: bool,
) -> Result<Option<loom_terminal::Frame>, &'static str> {
    state.follow(&tab, &*logs);
    Ok(state.frame(&tab, chat))
}

/// The chat for a reader holding `cursor`: frozen turns it lacks and the live tail if it changed.
#[tauri::command]
async fn terminal_chat(
    state: tauri::State<'_, Terminal>,
    logs: tauri::State<'_, agent_sessions::AgentLogs>,
    tab: String,
    cursor: loom_terminal::ChatCursor,
) -> Result<Option<loom_terminal::ChatView>, &'static str> {
    state.follow(&tab, &*logs);
    Ok(state.chat(&tab, cursor))
}

/// What submission `turn` led the running agent to do (files read, commands run), from its own
/// log; `None` when the agent keeps no log or the submission is not in it.
#[tauri::command]
async fn terminal_activity(
    state: tauri::State<'_, Terminal>,
    logs: tauri::State<'_, agent_sessions::AgentLogs>,
    tab: String,
    turn: u64,
) -> Result<Option<Vec<loom_terminal::AgentCall<String>>>, &'static str> {
    Ok(state.activity(&tab, turn, &*logs))
}

/// A hidden tab with nothing waiting to be read stops reading; `terminal-wake` (payload: tab)
/// fires once at its shell's next output.
#[tauri::command]
async fn terminal_rest(app: tauri::AppHandle, state: tauri::State<'_, Terminal>, tab: String) -> Result<bool, &'static str> {
    let id = tab.clone();
    Ok(state.rest(&tab, move || {
        let _ = app.emit("terminal-wake", id);
    }))
}

/// The sidebar's workspaces and tabs as last saved (the starter layout on first run).
#[tauri::command]
async fn workspace_layout(app: tauri::AppHandle) -> Result<loom_workspace::Layout, &'static str> {
    let layout: loom_workspace::Layout = app_data(&app)?.access(Record::Workspaces, loom_file::read_app_json)?;
    Ok(layout.normalized())
}

/// Saves the sidebar layout and returns it as kept.
#[tauri::command]
async fn save_workspace_layout(app: tauri::AppHandle, layout: loom_workspace::Layout) -> Result<loom_workspace::Layout, &'static str> {
    let layout = layout.normalized();
    app_data(&app)?.access(Record::Workspaces, |path| loom_file::write_app_json(path, &layout))?;
    Ok(layout)
}

#[tauri::command]
async fn workspace_pick_folder() -> Result<Option<(std::path::PathBuf, String)>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::pick_workspace_folder).await.map_err(|_| "PICK")
}

type Quota = loom_quota::Meter<agent_quota::AgentQuota>;

#[tauri::command]
async fn quota_snapshot(app: tauri::AppHandle) -> Result<Vec<loom_quota::Report>, &'static str> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Quota>().snapshot()).await.map_err(|_| "QUOTA")
}

#[tauri::command]
async fn quota_refresh(app: tauri::AppHandle, agent: String) -> Result<Option<loom_quota::Report>, &'static str> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Quota>().refresh(&agent)).await.map_err(|_| "QUOTA")
}

/// Settings for the screen: every value, the key list with limits, and a file problem if any.
#[tauri::command]
fn settings() -> loom_policy::View {
    loom_policy::store().view()
}

/// Saves changed settings (dotted key → value) and returns them as kept; subscribers and the
/// `settings-changed` event hear about it only once the file is written.
#[tauri::command]
async fn save_settings(app: tauri::AppHandle, changes: serde_json::Map<String, serde_json::Value>) -> Result<loom_policy::View, &'static str> {
    let data = app_data(&app)?;
    loom_policy::store().edit(changes, |document| {
        data.access(Record::Settings, |path| loom_file::write_app_json(path, document))
    })
}

/// Loads settings.json (taking the usage view from quota-view.json, where it used to live,
/// if settings.json has none) and tells the screen about every change.
fn wire_settings(app: &tauri::AppHandle) {
    let store = loom_policy::store();
    if let Ok(data) = app_data(app) {
        let file = data.access(Record::Settings, loom_file::read_app_json::<serde_json::Value>);
        let older = data.access(Record::QuotaView, loom_file::read_app_json::<Option<bool>>).ok().flatten();
        store.load(file, older.map(|used| (loom_policy::USAGE_SHOW_USED, used.into())));
    }
    let handle = app.clone();
    store.subscribe(move |_| {
        let _ = handle.emit("settings-changed", loom_policy::store().view());
    });
}

type Git = loom_git::Workbench<git_cli::GitCli>;

fn git_view(app: &tauri::AppHandle) -> Result<loom_git::View, loom_git::Problem> {
    Ok(app_data(app)?.access(Record::GitView, loom_file::read_app_json)?)
}

fn save_git_view(app: &tauri::AppHandle, update: impl FnOnce(&mut loom_git::View)) -> Result<(), loom_git::Problem> {
    Ok(app_data(app)?.access(Record::GitView, |path| loom_file::update_app_json(path, update))?)
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, loom_git::Problem> + Send + 'static) -> Result<T, loom_git::Problem> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|_| loom_git::Problem::from("GIT_FAILED"))?
}

#[tauri::command]
async fn git_pick_folder() -> Result<Option<std::path::PathBuf>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::pick_repository_folder).await.map_err(|_| "PICK")
}

/// The stack of the repository holding `folder` (the shown workspace's folder), else of the
/// saved working folder; None when neither is there.
#[tauri::command]
async fn git_overview(app: tauri::AppHandle, folder: Option<std::path::PathBuf>) -> Result<Option<loom_git::Overview>, loom_git::Problem> {
    blocking(move || {
        let view = git_view(&app)?;
        let root = match folder {
            Some(folder) => Some(app.state::<Git>().root(&folder)?),
            None => view.repo.clone(),
        };
        root.map(|root| app.state::<Git>().overview(&root, &view)).transpose()
    }).await
}

/// Makes the repository holding `folder` the working folder.
#[tauri::command]
async fn git_open(app: tauri::AppHandle, folder: std::path::PathBuf) -> Result<loom_git::Overview, loom_git::Problem> {
    blocking(move || {
        let root = app.state::<Git>().root(&folder)?;
        save_git_view(&app, |view| view.repo = Some(root.clone()))?;
        app.state::<Git>().overview(&root, &git_view(&app)?)
    }).await
}

/// Sets (or clears, with None) the base the working folder's stack starts from.
#[tauri::command]
async fn git_set_base(app: tauri::AppHandle, root: std::path::PathBuf, base: Option<String>) -> Result<loom_git::Overview, loom_git::Problem> {
    blocking(move || {
        save_git_view(&app, |view| view.set_base(&root, base))?;
        app.state::<Git>().overview(&root, &git_view(&app)?)
    }).await
}

#[tauri::command]
async fn git_files(app: tauri::AppHandle, root: std::path::PathBuf, layer: loom_git::LayerKey) -> Result<Vec<loom_git::FileView>, loom_git::Problem> {
    blocking(move || app.state::<Git>().files(&root, &layer)).await
}

#[tauri::command]
async fn git_patch(app: tauri::AppHandle, root: std::path::PathBuf, layer: loom_git::LayerKey, file: loom_git::FileRef) -> Result<loom_git::Patch, loom_git::Problem> {
    blocking(move || app.state::<Git>().patch(&root, &layer, &file)).await
}

#[tauri::command]
async fn git_switch(app: tauri::AppHandle, root: std::path::PathBuf, branch: String) -> Result<loom_git::Overview, loom_git::Problem> {
    blocking(move || {
        app.state::<Git>().switch(&root, &branch)?;
        app.state::<Git>().overview(&root, &git_view(&app)?)
    }).await
}

#[tauri::command]
async fn git_create_branch(app: tauri::AppHandle, root: std::path::PathBuf, branch: String, start: String) -> Result<loom_git::Overview, loom_git::Problem> {
    blocking(move || {
        app.state::<Git>().create(&root, &branch, &start)?;
        app.state::<Git>().overview(&root, &git_view(&app)?)
    }).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    local_shell::set_env(loom_terminal::shell_env());
    tauri::Builder::default()
        .setup(|app| {
            wire_settings(app.handle());
            #[cfg(desktop)]
            if let Some(window) = app.get_webview_window("main") {
                let size = app_data(app.handle()).and_then(|data| data.access(Record::Window, loom_file::read_app_json::<(u32,u32)>)).unwrap_or_default();
                let (width,height) = if size.0 >= 360 && size.1 >= 480 { size } else { (1664,1040) };
                if let Ok(Some(screen)) = window.current_monitor() {
                    let max = screen.work_area().size.to_logical::<u32>(screen.scale_factor());
                    window.set_size(tauri::LogicalSize::new(width.min(max.width),height.min(max.height)))?;
                    window.center()?;
                }
            }
            Ok(())
        })
        .manage(Terminal::default())
        .manage(loom_file::Files::default())
        .manage(Quota::default())
        .manage(agent_sessions::AgentLogs::default())
        .manage(Git::default())
        .invoke_handler(tauri::generate_handler![
            terminal_start,
            terminal_input,
            terminal_frame,
            terminal_chat,
            terminal_activity,
            terminal_rest,
            terminal_link,
            terminal_close,
            terminal_drop_text,
            workspace_layout,
            save_workspace_layout,
            workspace_pick_folder,
            agent_catalog,
            save_agent_entry,
            terminal_answered,
            save_agent_choice,
            import_documents,
            run_script,
            import_script,
            default_report_directory,
            pick_report_directory,
            pick_script,
            inspect_files,
            templates,
            seed_documents,
            graph_rules,
            bake,
            open_project,
            save_project,
            plan_export,
            export_bundle,
            load_layout,
            save_layout,
            save_window,
            usage_history,
            save_usage_history,
            quota_snapshot,
            quota_refresh,
            settings,
            save_settings,
            git_pick_folder,
            git_overview,
            git_open,
            git_set_base,
            git_files,
            git_patch,
            git_switch,
            git_create_branch
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
