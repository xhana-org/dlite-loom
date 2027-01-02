import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// The desktop window's own IPC: its sign-in to the host, quitting and updating the app. Native features
// (file dialogs, drops, scripts) live with their screens' services and are offered only here.

/** True in the desktop window; false in a browser or the installed web app. */
export const desktop = isTauri();

/** Only the desktop window with system buttons over the webview reserves space for them. */
export const nativeWindowControls = desktop && "__DLITE_NATIVE_CONTROLS__" in window;

/** The desktop's sign-in to the host, made anew each run and handed over IPC only. */
export const localSession = () => invoke<{ secret:string }>("local_session");

/** The tray (or the app menu) asked to quit: check for unsaved work, then `quitApp` or `quitCancelled`. */
export const watchQuit = (heard:()=>void) => listen("quit-requested", () => heard());
export const quitApp = () => invoke<void>("quit_app");
export const quitCancelled = () => invoke<void>("quit_cancelled");

/** Clears what the webviews keep only to load pages faster. Sign-ins, pages' storage and the app's data stay. */
export const clearWebCache = () => invoke<void>("clear_web_cache");
export const editAcp = () => invoke<void>("edit_acp");
export const showAcpDefaults = () => invoke<void>("show_acp_defaults");
export const reloadAcp = () => invoke<void>("reload_acp");
export const setLaunchSwitch = (agent: string, name: string, enabled: boolean) => invoke<void>("set_launch_switch", { agent, name, enabled });

/** The app's new version, or null when this is the latest. `UNSUPPORTED` where the app cannot replace itself. */
export const findUpdate = () => invoke<string | null>("update_check");
export const downloadUpdate = () => invoke<void>("update_download");
/** One of the user's devices had the new version downloaded here: put it in place. */
export const watchUpdateRequest = (heard:()=>void) => listen("update-requested", () => heard());
/** Ends the app and starts the downloaded version. */
export const installUpdate = () => invoke<void>("update_install");
