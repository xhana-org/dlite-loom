import { createSignal } from "solid-js";
import type { GitOverview } from "../../services/git";

/**
 * Latest Git overview observed per workspace folder.
 * Shared so branch/base/commit changes in the Git screen immediately update the Sidebar's
 * workspace branch labels and Git Graph without waiting for another poll.
 */
const [overviews, setOverviews] = createSignal<Record<string, GitOverview | null>>({});
/** Plain mirrors outside signals so imperative loaders skip duplicates & unchanged polls without untracked signal reads (UI 4-6). */
const knownFolders = new Set<string>();
const snapshots = new Map<string, string>();

export const gitOverviews = overviews;
export const hasGitOverview = (folder: string) => knownFolders.has(folder);

export function publishGitOverview(folder: string | null, overview: GitOverview | null) {
  if (!folder) return;
  knownFolders.add(folder);
  const serialized = JSON.stringify(overview);
  if (snapshots.get(folder) === serialized) return;
  snapshots.set(folder, serialized);
  setOverviews(prev => ({ ...prev, [folder]: overview }));
}
