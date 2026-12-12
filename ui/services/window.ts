import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

export function subscribe(start: () => Promise<() => void>, failed: () => void) {
  if (!isTauri()) return;
  const stop = start().catch(failed);
  return () => { void stop.then((dispose) => dispose?.()); };
}

export const watchClose = (request: () => void, failed: () => void) =>
  subscribe(() => getCurrentWindow().onCloseRequested((event) => {
    event.preventDefault();
    request();
  }), failed);

export const closeWindow = () => getCurrentWindow().destroy();
