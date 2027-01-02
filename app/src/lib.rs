//! The desktop shell: starts the shared host (`loom_host`), shows its UI in a window and sits in
//! the tray. Closing the window hides it; quitting from the tray (or the app menu) ends the
//! shells and the server. IPC here is only for start-up (the local sign-in), the window and
//! native features; everything else goes over the same HTTP/WS every client uses.

#[macro_use]
mod commands;
mod autostart;
mod browser;
mod known_desktops;
mod update;
mod webview_cache;

use loom_storage_io::{AppData, Record};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent,
    ipc::CapabilityBuilder,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    utils::config::BackgroundThrottlingPolicy,
};

const NAME: &str = if loom_host::DEV { "DliteLoom Dev" } else { "DliteLoom" };

struct Host {
    running: loom_host::Running,
    /// Set once a quit was asked for; a second ask quits without waiting for the window.
    quitting: AtomicBool,
}

fn device_name() -> Option<String> {
    #[cfg(target_os = "windows")]
    let name = std::env::var("COMPUTERNAME").ok();
    #[cfg(target_os = "macos")]
    let name = std::process::Command::new("scutil")
        .args(["--get", "ComputerName"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .or_else(|| std::env::var("HOSTNAME").ok());
    #[cfg(all(unix, not(target_os = "macos")))]
    let name = std::fs::read_to_string("/etc/hostname")
        .ok()
        .or_else(|| std::env::var("HOSTNAME").ok());
    name.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty())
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

fn acp_data(app: &tauri::AppHandle) -> Result<AppData, &'static str> {
    let data = app_data(app)?;
    data.access(Record::AcpSchema, |path| local_files::write_app_json(path, &loom_policy::acp_schema()))?;
    Ok(data)
}

#[tauri::command]
fn show_acp_defaults(app: tauri::AppHandle) -> Result<(), &'static str> {
    acp_data(&app)?.access(Record::AcpDefaults, |path| {
        local_files::write_app_json(path, &loom_host::acp_defaults())?;
        local_shell::edit_document(path)
    })
}

#[tauri::command]
fn edit_acp(app: tauri::AppHandle) -> Result<(), &'static str> {
    acp_data(&app)?.access(Record::AcpSettings, |path| {
        local_files::seed_text(path, loom_policy::ACP_TEMPLATE)?;
        local_shell::edit_document(path)
    })
}

#[tauri::command]
fn set_launch_switch(app: tauri::AppHandle, host: tauri::State<'_, Host>, agent: String, name: String, enabled: bool) -> Result<(), &'static str> {
    acp_data(&app)?;
    host.running.set_launch_switch(&agent, &name, enabled)
}

#[tauri::command]
fn reload_acp(host: tauri::State<'_, Host>) {
    host.running.reload_acp();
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

/// An agent waits on the user: the taskbar or dock calls them back, the same way on every system.
/// The window is not raised or focused, so keys typed elsewhere never land on the request.
fn ask_attention(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Critical));
    }
}

fn save_size(app: &tauri::AppHandle, window: &tauri::Window) {
    let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else { return };
    let size = size.to_logical::<f64>(scale);
    let size = (size.width.round() as u32, size.height.round() as u32);
    if let Ok(data) = app_data(app) {
        let _ = data.access(Record::Window, |path| local_files::write_app_json(path, &size));
    }
}

/// The node at `path` of `data` as a file of its own.
#[tauri::command]
async fn export_node(host: tauri::State<'_, Host>, data: skill_bake::Preset, path: String) -> Result<Option<std::path::PathBuf>, &'static str> {
    let (name, file) = host.running.presets().node_handed_on(data, &path)?;
    local_files::export_file(&name, &file)
}

/// Dropped paths typed the way the tab's shell reads them (`shell` as the tab was started with); the
/// screen decides where they go.
#[tauri::command]
fn terminal_drop_text(paths: Vec<std::path::PathBuf>, shell: Option<String>) -> Result<String, &'static str> {
    local_shell::quote_paths(&shell.unwrap_or_else(|| loom_policy::store().terminal_shell()), &paths)
}

#[tauri::command]
async fn workspace_pick_folder() -> Result<Option<(std::path::PathBuf, String)>, &'static str> {
    tauri::async_runtime::spawn_blocking(local_files::pick_workspace_folder).await.map_err(|_| "PICK")
}

/// What the window's page may call: the app's commands and the window's own controls, on the
/// bundled or dev-server page and at the host's own address, never another loopback port. The port
/// is known only once the host is bound, so this is granted at start-up.
fn window_capability(host_port: u16) -> CapabilityBuilder {
    let window = ["core:default", "core:window:allow-start-dragging", "core:window:allow-toggle-maximize",
        "core:window:allow-minimize", "core:window:allow-close"];
    let commands = app_commands!(command_names).map(|name| format!("allow-{}", name.replace('_', "-")));
    window.into_iter().map(String::from).chain(commands).fold(
        CapabilityBuilder::new("main-page").webview("main").remote(format!("http://127.0.0.1:{host_port}")),
        CapabilityBuilder::permission,
    )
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
    // The app and the programs it starts (agents, git, plugins) get what the user's terminal gets.
    #[cfg(unix)]
    {
        if local_shell::print_environment() {
            return;
        }
        for (name, value) in local_shell::login_environment().into_iter().flatten() {
            // SAFETY: the app has started nothing yet that reads or writes the environment.
            unsafe { std::env::set_var(name, value) };
        }
    }
    let mut context = tauri::generate_context!();
    context.config_mut().identifier = loom_host::APP_ID.into();
    tauri::Builder::default()
        // First, before anything touches the data: a second start only shows the running app's window.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_window(app)))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec![autostart::HIDDEN])))
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            // The system's own start is to the tray.
            let shown = update::updated(&AppData(data.clone())) || std::env::args().all(|arg| arg != autostart::HIDDEN);
            let port = std::env::var("LOOM_HOST_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(loom_host::HOST_PORT);
            let config = loom_host::Config {
                data,
                port,
                extra_local: if cfg!(debug_assertions) { vec!["localhost:1420".into()] } else { vec![] },
                device_name: device_name(),
                exposure: loom_host::Exposure::Tailscale(Default::default()),
                easy_site: loom_host::EASY_SITE.into(),
                stun: loom_host::default_stun(),
                // The bundle installs `xhana` beside the app (`externalBin`).
                cli_dir: std::env::current_exe().ok().and_then(|exe| exe.parent().map(Into::into)),
                attention: Some(Arc::new({
                    let app = app.handle().clone();
                    move || ask_attention(&app)
                })),
                update: Some(Arc::new(update::Releases(app.handle().clone()))),
                keys: None,
                // The bundle carries the shipped language adapters (`resources`).
                languages: app.path().resource_dir().map(|dir| vec![dir.join("languages")]).unwrap_or_default(),
            };
            let (running, server) = tauri::async_runtime::block_on(loom_host::start(config))?;
            tauri::async_runtime::spawn(server);
            let host_port = running.port();
            // Development loads the dev server, which forwards /ws to the host.
            let url = if cfg!(debug_assertions) {
                WebviewUrl::App("index.html".into())
            } else {
                WebviewUrl::External(running.url().parse()?)
            };
            app.manage(Host { running, quitting: AtomicBool::new(false) });
            app.manage(browser::Webs::default());
            app.manage(update::Ready::default());
            autostart::follow(app.handle());
            app.add_capability(window_capability(host_port))?;

            let size = app_data(app.handle())
                .and_then(|data| data.access(Record::Window, local_files::read_app_json::<(u32, u32)>))
                .unwrap_or_default();
            let (width, height) = if size.0 >= 360 && size.1 >= 480 { size } else { (1664, 1040) };
            let window = WebviewWindowBuilder::new(app, "main", url)
                .data_directory(AppData::webview(&app.path().app_local_data_dir()?))
                .title(NAME)
                .visible(shown)
                // Its page brings lost links to other computers back from the tray too (keepLink.ts). macOS would
                // stop a hidden page after some minutes.
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
                .decorations(cfg!(target_os = "macos"))
                .inner_size(width as f64, height as f64)
                .min_inner_size(360.0, 480.0)
                .on_navigation(move |url| own_page(url, host_port))
                // A web link the page opens in a new window (target="_blank") goes to the system browser.
                .on_new_window(|to, _| {
                    let _ = local_files::terminal_link(to.as_str());
                    tauri::webview::NewWindowResponse::Deny
                })
                .on_page_load(|window, page| {
                    if matches!(page.event(), tauri::webview::PageLoadEvent::Started) {
                        browser::page_started(window.app_handle());
                    }
                });
            #[cfg(target_os = "macos")]
            let window = window
                .title_bar_style(tauri::TitleBarStyle::Overlay)
                .hidden_title(true)
                .traffic_light_position(tauri::LogicalPosition::new(14.0, 18.0))
                .initialization_script("window.__DLITE_NATIVE_CONTROLS__ = true;");
            let window = window.build()?;
            if let Ok(Some(screen)) = window.current_monitor() {
                let max = screen.work_area().size.to_logical::<u32>(screen.scale_factor());
                window.set_size(tauri::LogicalSize::new(width.min(max.width), height.min(max.height)))?;
                window.center()?;
            }

            let open = MenuItem::with_id(app, "open", "Open", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            let mut tray = TrayIconBuilder::with_id("main")
                .tooltip(NAME)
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
            if cfg!(target_os = "macos") {
                tray = tray.icon_templated(tauri::include_image!("../ui/shared/dlite-loom.png"));
            } else if let Some(icon) = app.default_window_icon() {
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
        .invoke_handler(app_commands!(tauri::generate_handler))
        .build(context)
        .expect("error while building tauri application")
        .run(|app, event| match event {
            // The window only ever hides, so an exit without a code comes from the system or the
            // app menu: ask the window about unsaved work first, as the tray's quit does.
            tauri::RunEvent::ExitRequested { api, code: None, .. } => {
                api.prevent_exit();
                request_quit(app);
            }
            // The Dock icon reaches the running app as this event, never as a second start.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { .. } => show_window(app),
            tauri::RunEvent::Exit => {
                if let Some(host) = app.try_state::<Host>() {
                    host.running.shutdown();
                }
            }
            _ => {}
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::test::{INVOKE_KEY, MockRuntime, mock_builder};

    /// Whether the ACL lets a page at `url` call `terminal_drop_text`. It decides by name before any
    /// handler runs, so the test needs none: a call it lets through is only not found.
    fn call(webview: &tauri::WebviewWindow<MockRuntime>, url: &str) -> bool {
        let answer = tauri::test::get_ipc_response(webview, tauri::webview::InvokeRequest {
            cmd: "terminal_drop_text".into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            url: url.parse().unwrap(),
            body: tauri::ipc::InvokeBody::default(),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.into(),
        });
        let refusal = answer.err().map(|e| e.to_string()).unwrap_or_default();
        !refusal.contains("not allowed")
    }

    #[test]
    fn only_the_hosts_own_page_reaches_the_commands() {
        let app = mock_builder().build(tauri::generate_context!()).unwrap();
        // Every command is declared to the ACL: an unknown permission would fail here, at start-up.
        app.add_capability(window_capability(47831)).unwrap();
        let window = WebviewWindowBuilder::new(&app, "main", Default::default()).build().unwrap();
        assert!(call(&window, "http://127.0.0.1:47831/"));
        assert!(call(&window, "http://127.0.0.1:47831/pair?x=1"));
        // The bundled page, at the address each system's webview has it.
        assert!(call(&window, if cfg!(windows) { "http://tauri.localhost/" } else { "tauri://localhost/" }));
        for other in ["http://127.0.0.1:47832/", "http://127.0.0.1:3000/", "http://localhost:47831/", "https://evil.example/"] {
            assert!(!call(&window, other), "{other}");
        }
        // Another webview (a web tab) gets nothing, even at the host's address.
        let tab = WebviewWindowBuilder::new(&app, "web-t1", Default::default()).build().unwrap();
        assert!(!call(&tab, "http://127.0.0.1:47831/"));
    }
}
