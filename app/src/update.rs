//! This app's releases ([`AppReleases`]): the latest on GitHub (`plugins.updater` in tauri.conf.json).
//! The address and the key every package is checked against are this build's own.

use crate::{Host, app_data};
use loom_contract::AppReleases;
use loom_storage_io::{AppData, Record};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

struct Releases {
    app: AppHandle,
    /// The release fetched last and its package.
    ready: Mutex<Option<(Update, Vec<u8>)>>,
}

/// `None` where a release cannot take this app's place: the development app, and on Linux anything
/// but the AppImage.
pub(crate) fn releases(app: &AppHandle) -> Option<Arc<dyn AppReleases<Version = String> + Send + Sync>> {
    let replaceable = !cfg!(target_os = "linux") || std::env::var_os("APPIMAGE").is_some();
    (!loom_host::DEV && replaceable).then(|| Arc::new(Releases { app: app.clone(), ready: Mutex::default() }) as _)
}

/// Whether the window was open when an update restarted the app; `None` after any other start.
pub(crate) fn relaunched(data: &AppData) -> Option<bool> {
    data.access(Record::Relaunch, |path| {
        let shown = local_files::read_app_json::<Option<bool>>(path).ok().flatten()?;
        let _ = local_files::write_app_json(path, &None::<bool>);
        Some(shown)
    })
}

impl AppReleases for Releases {
    type Version = String;
    fn fetch(&self) -> Result<Option<String>, &'static str> {
        let mut ready = self.ready.lock().unwrap_or_else(|e| e.into_inner());
        let ending = self.app.clone();
        let updater = self.app.updater_builder()
            // Windows: the installer ends the app here, and starts it again.
            .on_before_exit(move || {
                if let Some(host) = ending.try_state::<Host>() {
                    host.running.shutdown();
                    // The closing messages go out, so devices start looking for the new app at once.
                    std::thread::sleep(std::time::Duration::from_millis(500));
                }
            })
            .build()
            .map_err(|e| said("FAILED", e))?;
        tauri::async_runtime::block_on(async {
            let Some(release) = updater.check().await.map_err(|e| said("NETWORK", e))? else {
                *ready = None;
                return Ok(None);
            };
            let version = release.version.clone();
            if ready.as_ref().is_none_or(|(held, _)| held.version != version) {
                let package = release.download(|_, _| {}, || {}).await.map_err(|e| said("DOWNLOAD", e))?;
                *ready = Some((release, package));
            }
            Ok(Some(version))
        })
    }

    fn install(&self) -> Result<(), &'static str> {
        let ready = self.ready.lock().unwrap_or_else(|e| e.into_inner());
        let (release, package) = ready.as_ref().ok_or("NONE")?;
        let shown = self.app.get_webview_window("main").and_then(|w| w.is_visible().ok()).unwrap_or(true);
        let note = |shown: Option<bool>| {
            if let Ok(data) = app_data(&self.app) {
                let _ = data.access(Record::Relaunch, |path| local_files::write_app_json(path, &shown));
            }
        };
        note(Some(shown));
        release.install(package).map_err(|e| {
            note(None);
            said("INSTALL", e)
        })?;
        self.app.request_restart();
        Ok(())
    }
}

fn said(code: &'static str, why: impl std::fmt::Display) -> &'static str {
    eprintln!("[update] {code}: {why}");
    code
}
