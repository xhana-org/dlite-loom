import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { subscribe } from "./window";

export type External = {
  path: string;
  exists: boolean;
  reference: boolean;
  reuse: string | null;
};

export function inspectFiles(paths: string[], registered: [string, string][] = []) {
  return invoke<External[]>("inspect_files", { paths, registered });
}

export function watchDrop(
  drop: (paths: string[], position: { x: number; y: number }) => void,
  failed: () => void,
) {
  return subscribe(() => getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "drop") drop(payload.paths, payload.position);
  }), failed);
}
