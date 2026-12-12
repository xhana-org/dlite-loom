import { listen } from "@tauri-apps/api/event";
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

export function watchDocuments(receive: (files: [string, string][]) => void, failed: () => void) {
  type Payload = { Ok: [string, string][] } | { Err: string };
  return subscribe(() => listen<Payload>("loom-documents", ({ payload }) => {
    if ("Ok" in payload) receive(payload.Ok);
    else failed();
  }), failed);
}

export const native = isTauri();

export const pickScript = () => invoke<string | null>("pick_script");
export const runScript = (path:string, args:string[]) => invoke<number | null>("run_script",{path,args});

export const importScript = () => invoke<[string,string,string] | null>("import_script");
