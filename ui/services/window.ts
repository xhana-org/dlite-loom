import { invoke, isTauri } from "@tauri-apps/api/core";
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

export const minimize = () => getCurrentWindow().minimize();
export const maximize = () => getCurrentWindow().toggleMaximize();
export const requestClose = () => getCurrentWindow().close();
export async function closeWindow() {
  const win = getCurrentWindow();
  try {
    const size = (await win.innerSize()).toLogical(await win.scaleFactor());
    await invoke("save_window",{size:[Math.round(size.width),Math.round(size.height)]});
  } catch (error) { console.error(error); }
  await win.destroy();
}
