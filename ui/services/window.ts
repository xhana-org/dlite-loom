import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export function subscribe(start: () => Promise<() => void>, failed: () => void) {
  if (!isTauri()) return;
  const stop = start().catch(failed);
  return () => { void stop.then((dispose) => dispose?.()); };
}

export const minimize = () => getCurrentWindow().minimize();
export const maximize = () => getCurrentWindow().toggleMaximize();
/** Hides the window to the tray (the app keeps running); quitting is the tray's. */
export const requestClose = () => getCurrentWindow().close();
