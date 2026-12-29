import { createSignal } from "solid-js";
import { previewPath } from "../../../services/files";
import { gitPatch, type GitPatch } from "../../../services/git";
import type { SourcePreview } from "../../../services/terminal";
import { gitChangeForFile, gitOverviews } from "../../../shared/state/gitOverviews";

/**
 * Single-slot file preview overlay rendered over the main chat feed, beneath the composer's z-index.
 * Clicking files in the folder tree replaces this single slot instead of piling up preview tabs.
 * Files with staged/unstaged git changes open directly as a Diff view.
 */
export type ChatFileOverlayState =
  | { status: "loading"; path: string }
  | { status: "ready"; source: SourcePreview }
  | { status: "diff"; path: string; relPath: string; patch: GitPatch }
  | { status: "error"; path: string; reason: string };

const [overlay, setOverlay] = createSignal<ChatFileOverlayState | null>(null, { name: "chatFileOverlay.overlay" });

let seq = 0;
let lastPath: string | null = null;
const activeHosts = new Set<() => boolean>();

export const chatFileOverlay = overlay;

/** Registers a mounted ChatView as a host capable of displaying the overlay when active. */
export function registerChatOverlayHost(isActive: () => boolean): () => void {
  activeHosts.add(isActive);
  return () => { activeHosts.delete(isActive); };
}

/** True when an active ChatView is currently mounted on screen. */
export function hasActiveChatOverlayHost(): boolean {
  for (const check of activeHosts) {
    if (check()) return true;
  }
  return false;
}

/** Opens `path` in the single-slot chat overlay, preferring Diff when the file has git changes. */
export async function openChatFileOverlay(path: string, base: string | null = null): Promise<void> {
  const mine = ++seq;
  lastPath = path;
  setOverlay(() => ({ status: "loading", path }));

  const change = base === null ? gitChangeForFile(gitOverviews(), path) : null;
  if (change) {
    try {
      const patch = await gitPatch(change.root, change.key, {
        path: change.file.path,
        from: change.file.from,
        untracked: change.file.change === "untracked",
      });
      if (mine !== seq) return;
      setOverlay(() => ({ status: "diff", path, relPath: change.file.path, patch }));
      return;
    } catch {
      if (mine !== seq) return;
      // Fall back to regular file preview if patch read fails.
    }
  }

  try {
    const found = await previewPath(path, base);
    if (mine !== seq) return;
    if (!found || found.kind === "dir") {
      setOverlay(() => ({ status: "error", path, reason: "path" }));
      return;
    }
    lastPath = found.path;
    setOverlay(() => ({ status: "ready", source: found }));
  } catch (e) {
    if (mine !== seq) return;
    setOverlay(() => ({ status: "error", path, reason: String(e) }));
  }
}

export function reloadChatFileOverlay() {
  if (lastPath) void openChatFileOverlay(lastPath);
}

export function closeChatFileOverlay() {
  seq++;
  lastPath = null;
  setOverlay(() => null);
}
