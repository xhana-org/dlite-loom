//! Starts the app in the tray when the user signs in to the computer, as `app.autostart` says.

use crate::app_data;
use loom_storage_io::Record;
use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

/// The argument the system starts the app with: only the tray, no window.
pub(crate) const HIDDEN: &str = "--hidden";

/// Follows the setting. The development app is never registered.
pub(crate) fn follow(app: &AppHandle) {
    if loom_host::DEV {
        return;
    }
    let app = app.clone();
    loom_policy::store().subscribe(move |settings| apply(&app, settings.app.autostart));
}

/// Registers only when the setting changed since the app last did, so turning the app off in the
/// system's own start-up list lasts.
fn apply(app: &AppHandle, on: bool) {
    let Ok(data) = app_data(app) else { return };
    data.access(Record::Autostart, |path| {
        if local_files::read_app_json::<Option<bool>>(path).ok().flatten() == Some(on) {
            return;
        }
        let system = app.autolaunch();
        let made = if on {
            system.enable()
        } else if system.is_enabled().unwrap_or(false) {
            system.disable()
        } else {
            Ok(())
        };
        match made {
            Ok(()) => { let _ = local_files::write_app_json(path, &Some(on)); }
            Err(why) => eprintln!("[autostart] {why}"),
        }
    });
}
