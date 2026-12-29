import { createSignal } from "solid-js";
import type { FileOpenContext } from "../../../shared/state/fileOpenTarget";
import { reloadFileDocument } from "./fileDocument";

/**
 * Single-slot path pointer for the file overlay rendered over the main session area
 * (chat feed or terminal output). Document loading, diff resolution, and errors live in `fileDocument.ts`.
 */
const [overlayPath, setOverlayPath] = createSignal<string | null>(null, { name: "chatFileOverlay.path" });

let latestPath: string | null = null;
const hosts = new Set<{ context: FileOpenContext; isActive: () => boolean }>();

export const chatFileOverlay = overlayPath;

/** Registers a mounted ChatView or terminal Session as an overlay host for its context. */
export function registerOverlayHost(context: FileOpenContext, isActive: () => boolean): () => void {
  const entry = { context, isActive };
  hosts.add(entry);
  return () => { hosts.delete(entry); };
}

/** Returns the active overlay host's context (`"chat"` | `"terminal"`), or `null` when none is shown. */
export function activeOverlayContext(): FileOpenContext | null {
  for (const host of hosts) {
    if (host.isActive()) return host.context;
  }
  return null;
}

/** Opens `path` in the single-slot overlay, replacing any previously shown file. */
export function openChatFileOverlay(path: string) {
  latestPath = path;
  setOverlayPath(() => path);
}

export function reloadChatFileOverlay() {
  if (latestPath) void reloadFileDocument(latestPath);
}

export function closeChatFileOverlay() {
  latestPath = null;
  setOverlayPath(() => null);
}
