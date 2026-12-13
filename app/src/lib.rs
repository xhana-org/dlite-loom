//! The desktop shell: starts the shared host (`loom_host`), shows its UI in a window and sits in
//! the tray. Closing the window hides it; quitting from the tray (or the app menu) ends the
//! shells and the server. IPC here is only for start-up (the local sign-in), the window and
//! native features; everything else goes over the same HTTP/WS every client uses.

use loom_storage_io::{AppData, Record};
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

struct Host {
    running: loom_host::Running,
    /// Set once a quit was asked for; a second ask quits without waiting for the window.
    quitting: AtomicBool,
}

fn app_data(app: &tauri::AppHandle) -> Result<AppData, &'static str> {
    app.path().app_data_dir().map(AppData).map_err(|_| "PATH")
}

/// The window's sign-in to the host. Only this window gets it, over IPC; it is made anew each run.
#[derive(serde::Serialize)]
struct LocalSession {
    secret: String,
}

#[tauri::command]
fn local_session(host: tauri::State<'_, Host>) -> LocalSession {
    LocalSession { secret: host.running.secret().to_owned() }
}

/// Quits for real (the window asked after checking for unsaved work).
#[tauri::command]
fn quit_app(app: tauri::AppHandle) {
    quit_now(&app);
}

fn quit_now(app: &tauri::AppHandle) {
    if let Some(host) = app.try_state::<Host>() {
        host.running.shutdown();
    }
    app.exit(0);
}

/// Asks the window to check for unsaved work first; it calls `quit_app` when done.
fn request_quit(app: &tauri::AppHandle) {
    let asked_before = app.try_state::<Host>().is_some_and(|h| h.quitting.swap(true, Ordering::Relaxed));
    match app.get_webview_window("main") {
        Some(window) if !asked_before => {
            let _ = window.show();
            let _ = window.set_focus();
            let _ = window.emit("quit-requested", ());
        }
        _ => quit_now(app),
    }
}

/// The window gave up on quitting (the user chose to stay).
#[tauri::command]
fn quit_cancelled(host: tauri::State<'_, Host>) {
    host.quitting.store(false, Ordering::Relaxed);
}

fn show_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn save_size(app: &tauri::AppHandle, window: &tauri::Window) {
    let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else { return };
    let size = size.to_logical::<f64>(scale);
    let size = (size.width.round() as u32, size.height.round() as u32);
    if let Ok(data) = app_data(app) {
        let _ = data.access(Record::Window, |path| loom_file::write_app_json(path, &size));
    }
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
    files.save(token, data, skill_bake::VERSION, skill_bake::Document::validate)
}

#[tauri::command]
async fn export_bundle(data: skill_bake::Document) -> Result<Option<std::path::PathBuf>, &'static str> {
    skill_bake::export_bundle(&data, loom_file::encode_project, loom_file::write_bundle)
}

#[tauri::command]
async fn import_script() -> Result<Option<(String, String, String)>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::import_script).await.map_err(|_| "PICK")?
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
    tauri::async_runtime::spawn_blocking(move || skill_bake::run_local(path, args, loom_file::confirm_and_run))
        .await
        .map_err(|_| "SCRIPT_RUN")?
}

/// Markdown/YAML among dropped paths, read for import. The screen calls this only for drops
/// outside the terminal, so a path dropped there is typed instead of imported.
#[tauri::command]
async fn import_documents(paths: Vec<std::path::PathBuf>) -> Result<Vec<(String, String)>, &'static str> {
    tauri::async_runtime::spawn_blocking(move || loom_file::dropped_documents(paths)).await.map_err(|_| "READ")?
}

#[tauri::command]
async fn inspect_files(paths: Vec<std::path::PathBuf>, registered: Vec<(String, std::path::PathBuf)>) -> Vec<skill_bake::External> {
    skill_bake::inspect_files(paths, registered, loom_file::NativeFiles)
}

/// Dropped paths typed the way the local shell reads them; the screen decides where they go.
#[tauri::command]
fn terminal_drop_text(paths: Vec<std::path::PathBuf>) -> Result<String, &'static str> {
    local_shell::quote_paths(&paths)
}

#[tauri::command]
async fn workspace_pick_folder() -> Result<Option<(std::path::PathBuf, String)>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::pick_workspace_folder).await.map_err(|_| "PICK")
}

#[tauri::command]
async fn git_pick_folder() -> Result<Option<std::path::PathBuf>, &'static str> {
    tauri::async_runtime::spawn_blocking(loom_file::pick_repository_folder).await.map_err(|_| "PICK")
}

/// Where the window may go: the host's own pages (or the dev server in development).
fn own_page(url: &tauri::Url, host_port: u16) -> bool {
    let port = url.port_or_known_default();
    match (url.scheme(), url.host_str()) {
        ("http", Some("127.0.0.1" | "localhost")) => port == Some(host_port) || (cfg!(debug_assertions) && port == Some(1420)),
        _ => false,
    }
}

pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let port = std::env::var("LOOM_HOST_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(loom_host::DEFAULT_PORT);
            let config = loom_host::Config {
                data,
                port,
                extra_local: if cfg!(debug_assertions) { vec!["localhost:1420".into()] } else { vec![] },
                app_version: app.package_info().version.to_string(),
                exposure: loom_host::Exposure::Tailscale(Default::default()),
                easy_site: loom_host::EASY_SITE.map(Into::into),
                stun: loom_host::default_stun(),
            };
            let (running, server) = tauri::async_runtime::block_on(loom_host::start(config))?;
            tauri::async_runtime::spawn(server);
            let host_port = running.port();
            // Development loads the dev server, which forwards /ws and /api to the host.
            let url = if cfg!(debug_assertions) {
                WebviewUrl::App("index.html".into())
            } else {
                WebviewUrl::External(running.url().parse()?)
            };
            app.manage(Host { running, quitting: AtomicBool::new(false) });

            let size = app_data(app.handle())
                .and_then(|data| data.access(Record::Window, loom_file::read_app_json::<(u32, u32)>))
                .unwrap_or_default();
            let (width, height) = if size.0 >= 360 && size.1 >= 480 { size } else { (1664, 1040) };
            let window = WebviewWindowBuilder::new(app, "main", url)
                .title("DliteLoom")
                .decorations(false)
                .inner_size(width as f64, height as f64)
                .min_inner_size(360.0, 480.0)
                .on_navigation(move |url| own_page(url, host_port))
                .build()?;
            if let Ok(Some(screen)) = window.current_monitor() {
                let max = screen.work_area().size.to_logical::<u32>(screen.scale_factor());
                window.set_size(tauri::LogicalSize::new(width.min(max.width), height.min(max.height)))?;
                window.center()?;
            }

            let open = MenuItem::with_id(app, "open", "열기", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip("DliteLoom")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show_window(app),
                    "quit" => request_quit(app),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps the app (and every shell) running in the tray.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                save_size(window.app_handle(), window);
                let _ = window.hide();
            }
        })
        .manage(loom_file::Files::default())
        .invoke_handler(tauri::generate_handler![
            local_session,
            quit_app,
            quit_cancelled,
            open_project,
            save_project,
            export_bundle,
            import_script,
            pick_report_directory,
            pick_script,
            run_script,
            import_documents,
            inspect_files,
            terminal_drop_text,
            workspace_pick_folder,
            git_pick_folder
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| match event {
            // The window only ever hides, so an exit without a code comes from the system or the
            // app menu: ask the window about unsaved work first, as the tray's quit does.
            tauri::RunEvent::ExitRequested { api, code: None, .. } => {
                api.prevent_exit();
                request_quit(app);
            }
            tauri::RunEvent::Exit => {
                if let Some(host) = app.try_state::<Host>() {
                    host.running.shutdown();
                }
            }
            _ => {}
        });
}
