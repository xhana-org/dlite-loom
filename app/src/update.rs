//! This app's own releases: looks up the latest on GitHub (`plugins.updater` in tauri.conf.json) and
//! puts it in the app's place when the user says so. The address and the key every package is checked
//! against are this build's own.

use crate::{Host, app_data};
use loom_storage_io::{AppData, Record};
use std::sync::{Mutex, atomic::Ordering};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The release downloaded last and its package.
#[derive(Default)]
pub struct Ready(Mutex<Option<(Update, Vec<u8>)>>);

/// Whether this runs from what a release replaces: on Linux the AppImage, on macOS the app bundle. The updater
/// would put a release in the place of any other file or folder it runs from, a build's whole output too. On
/// Windows an installer puts it in the app's own place.
fn replaceable() -> bool {
    if cfg!(target_os = "linux") {
        std::env::var_os("APPIMAGE").is_some()
    } else if cfg!(target_os = "macos") {
        std::env::current_exe().is_ok_and(|exe| exe.parent().is_some_and(|folder| folder.ends_with("Contents/MacOS")))
    } else {
        true
    }
}

/// `UNSUPPORTED` where this app is not [`replaceable`].
async fn latest(app: &AppHandle) -> Result<Option<Update>, &'static str> {
    if !replaceable() {
        return Err("UNSUPPORTED");
    }
    let ending = app.clone();
    let updater = app.updater_builder()
        // Windows: the installer ends the app here instead of a restart.
        .on_before_exit(move || {
            let host = ending.state::<Host>();
            host.quitting.store(true, Ordering::Relaxed);
            host.running.shutdown();
        })
        .build()
        .map_err(|e| said("FAILED", e))?;
    updater.check().await.map_err(|e| said("NETWORK", e))
}

/// The latest release's version; `None` when this app is it.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<String>, &'static str> {
    Ok(latest(&app).await?.map(|release| release.version))
}

/// Gets the latest release ready for [`update_install`].
#[tauri::command]
pub async fn update_download(app: AppHandle, ready: State<'_, Ready>) -> Result<(), &'static str> {
    let release = latest(&app).await?.ok_or("NONE")?;
    let package = release.download(|_, _| {}, || {}).await.map_err(|e| said("DOWNLOAD", e))?;
    *ready.0.lock().unwrap_or_else(|e| e.into_inner()) = Some((release, package));
    Ok(())
}

/// A device asked for the latest release: gets it, then has the window save its work and call
/// [`update_install`], as when the user presses it there. Blocks until it is here.
pub(crate) fn requested(app: &AppHandle) -> Result<(), &'static str> {
    tauri::async_runtime::block_on(update_download(app.clone(), app.state()))?;
    app.emit("update-requested", ()).map_err(|e| said("INSTALL", e))
}

/// Puts the downloaded release in this app's place and starts it (the window saved its work before asking).
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), &'static str> {
    tauri::async_runtime::spawn_blocking(move || install(&app)).await.map_err(|e| said("INSTALL", e))?
}

fn install(app: &AppHandle) -> Result<(), &'static str> {
    let (release, package) = app.state::<Ready>().0.lock().unwrap_or_else(|e| e.into_inner()).take().ok_or("NONE")?;
    reopen(app, true);
    let installed = release.install(package).map_err(|e| said("INSTALL", e));
    if installed.is_err() {
        reopen(app, false);
    }
    // Also after a Windows installer that did not start: everything here was ended for it.
    if installed.is_ok() || app.state::<Host>().quitting.load(Ordering::Relaxed) {
        app.request_restart();
    }
    installed
}

/// The restart repeats the arguments of the start before it, `--hidden` too; this has the window open anyway.
fn reopen(app: &AppHandle, on: bool) {
    if let Ok(data) = app_data(app) {
        let _ = data.access(Record::Reopen, |path| local_files::write_app_json(path, &on));
    }
}

/// Whether an update restarted the app just now.
pub(crate) fn updated(data: &AppData) -> bool {
    data.access(Record::Reopen, |path| {
        let on = local_files::read_app_json(path).unwrap_or(false);
        if on {
            let _ = local_files::write_app_json(path, &false);
        }
        on
    })
}

fn said(code: &'static str, why: impl std::fmt::Display) -> &'static str {
    eprintln!("[update] {code}: {why}");
    code
}
