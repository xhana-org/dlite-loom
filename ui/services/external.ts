import { isTauri, invoke } from "@tauri-apps/api/core";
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

export type Point = { x: number; y: number };
export type DropZone = {
  /** Files are dragged over the window; `paths` only arrives on entry. */
  over: (point: Point) => void;
  leave: () => void;
  drop: (paths: string[], point: Point) => void;
};

/**
 * The one seam over the OS drag-and-drop. Tauri reads real file paths natively on every
 * platform (WebView2, WKWebView, WebKitGTK), so screens never touch HTML5 File objects.
 * Points are converted from physical pixels to CSS pixels for `document.elementFromPoint`.
 */
export function watchDropZone(zone: DropZone, failed: () => void) {
  const css = (p: Point): Point => ({ x: p.x / window.devicePixelRatio, y: p.y / window.devicePixelRatio });
  return subscribe(() => getCurrentWebview().onDragDropEvent(({ payload }) => {
    if (payload.type === "leave") zone.leave();
    else if (payload.type === "drop") zone.drop(payload.paths, css(payload.position));
    else zone.over(css(payload.position));
  }), failed);
}

/** Markdown/YAML among dropped paths, read for import (at most 32 files, 2 MiB). */
export const importDocuments = (paths: string[]) => invoke<[string, string][]>("import_documents", { paths });

export const native = isTauri();

export const pickScript = () => invoke<string | null>("pick_script");
export const runScript = (path:string, args:string[]) => invoke<number | null>("run_script",{path,args});

export const importScript = () => invoke<[string,string,string] | null>("import_script");
