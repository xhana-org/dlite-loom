import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

// The desktop window's own IPC: its sign-in to the host and quitting. Native features
// (file dialogs, drops, scripts) live with their screens' services and are offered only here.

/** True in the desktop window; false in a browser or the installed web app. */
export const desktop = isTauri();

/** Only the desktop window with system buttons over the webview reserves space for them. */
export const nativeWindowControls = desktop && "__DLITE_NATIVE_CONTROLS__" in window;

/** OS computer name injected by the desktop shell, or null outside desktop. */
export const deviceName: string | null =
  desktop && typeof (window as { __DLITE_DEVICE_NAME__?: unknown }).__DLITE_DEVICE_NAME__ === "string"
    ? (window as { __DLITE_DEVICE_NAME__?: string }).__DLITE_DEVICE_NAME__!
    : null;

/** The desktop's sign-in to the host, made anew each run and handed over IPC only. */
export const localSession = () => invoke<{ secret:string }>("local_session");

/** The tray (or the app menu) asked to quit: check for unsaved work, then `quitApp` or `quitCancelled`. */
export const watchQuit = (heard:()=>void) => listen("quit-requested", () => heard());
export const quitApp = () => invoke<void>("quit_app");
export const quitCancelled = () => invoke<void>("quit_cancelled");
