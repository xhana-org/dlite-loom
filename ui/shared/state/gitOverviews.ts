import { createSignal } from "solid-js";
import { gitOverview, type GitFile, type GitOverview, type LayerKey } from "../../services/git";

/**
 * Latest Git overview observed per workspace folder, shared across Git screen,
 * Sidebar (GitGraph), and Session preview (FolderView diff stats).
 */
const [overviews, setOverviews] = createSignal<Record<string, GitOverview | null>>({}, { name: "gitOverviews.overviews" });

/** Plain mirrors outside signals so imperative loaders never read signals untracked (UI 4-2, 4-6). */
let latestOverviews: Record<string, GitOverview | null> = {};
const snapshots = new Map<string, string>();
const fetching = new Map<string, Promise<GitOverview | null>>();

export const gitOverviews = overviews;
export const currentGitOverviews = () => latestOverviews;
export const hasGitOverview = (folder: string) => snapshots.has(folder);

export function readGitOverview(folder: string) {
  const pending = fetching.get(folder);
  if (pending) return pending;
  const request = gitOverview(folder).finally(() => { fetching.delete(folder); });
  fetching.set(folder, request);
  return request;
}

/** Inactive folders or folder views only need an initial overview. Never replace a live overview. */
export function prefetchGitOverview(folder: string) {
  if (hasGitOverview(folder) || fetching.has(folder)) return;
  void readGitOverview(folder).then(
    value => { if (!hasGitOverview(folder)) publishGitOverview(folder, value); },
    () => { if (!hasGitOverview(folder)) publishGitOverview(folder, null); },
  );
}

export function publishGitOverview(folder: string | null, overview: GitOverview | null) {
  if (!folder) return;
  const serialized = JSON.stringify(overview);
  if (snapshots.get(folder) === serialized) return;
  snapshots.set(folder, serialized);
  latestOverviews = { ...latestOverviews, [folder]: overview };
  setOverviews(() => latestOverviews);
}

/** Normalizes a filesystem path for cross-separator, case-insensitive lookup. */
export function normalizeFsPath(raw: string): string {
  const slash = raw.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^[a-zA-Z]:/.test(slash) ? slash.toLowerCase() : slash;
}

export type DiffCounts = { added: number; removed: number };

/**
 * Finds the best matching GitOverview for `folderPath` and builds a lookup map from
 * normalized absolute file/folder paths to aggregated working-tree (+staged) +/- line counts.
 */
export function diffStatsForFolder(
  all: Record<string, GitOverview | null>,
  folderPath: string | null,
): Map<string, DiffCounts> {
  const map = new Map<string, DiffCounts>();
  if (!folderPath) return map;

  const target = normalizeFsPath(folderPath);
  let matched: GitOverview | null = null;
  let bestRootLen = -1;

  for (const ov of Object.values(all)) {
    if (!ov || !ov.root) continue;
    const root = normalizeFsPath(ov.root);
    const matches =
      target === root ||
      target.startsWith(root + "/") ||
      root.startsWith(target + "/");
    if (matches && root.length > bestRootLen) {
      matched = ov;
      bestRootLen = root.length;
    }
  }
  if (!matched) return map;

  const root = normalizeFsPath(matched.root);
  const addTo = (key: string, added: number, removed: number) => {
    const prev = map.get(key);
    if (prev) {
      prev.added += added;
      prev.removed += removed;
    } else {
      map.set(key, { added, removed });
    }
  };

  for (const layer of matched.layers) {
    if (layer.key.kind !== "staged" && layer.key.kind !== "unstaged") continue;
    for (const file of layer.files ?? []) {
      if (file.binary || (file.added === null && file.removed === null)) continue;
      const added = file.added ?? 0;
      const removed = file.removed ?? 0;
      if (added === 0 && removed === 0) continue;

      const rel = file.path.replace(/\\/g, "/").replace(/^\/+/, "");
      const full = normalizeFsPath(`${root}/${rel}`);
      addTo(full, added, removed);

      // Accumulate into ancestor folders up to repo root.
      let slash = full.lastIndexOf("/");
      while (slash > root.length) {
        const dir = full.slice(0, slash);
        addTo(dir, added, removed);
        slash = dir.lastIndexOf("/");
      }
      addTo(root, added, removed);
    }
  }

  return map;
}

export type MatchedGitChange = { root: string; key: LayerKey; file: GitFile };

/** Finds a non-binary, non-unmerged working-tree (`unstaged` first, then `staged`) git entry for `filePath`. */
export function gitChangeForFile(
  all: Record<string, GitOverview | null>,
  filePath: string,
): MatchedGitChange | null {
  const target = normalizeFsPath(filePath);
  let matched: GitOverview | null = null;
  let bestRootLen = -1;
  for (const ov of Object.values(all)) {
    if (!ov || !ov.root) continue;
    const root = normalizeFsPath(ov.root);
    if (target.startsWith(root + "/") && root.length > bestRootLen) {
      matched = ov;
      bestRootLen = root.length;
    }
  }
  if (!matched) return null;
  const root = normalizeFsPath(matched.root);
  for (const kind of ["unstaged", "staged"] as const) {
    const layer = matched.layers.find(l => l.key.kind === kind);
    const file = layer?.files?.find(f => {
      const rel = f.path.replace(/\\/g, "/").replace(/^\/+/, "");
      return normalizeFsPath(`${root}/${rel}`) === target;
    });
    if (file && !file.binary && file.change !== "unmerged") {
      return { root: matched.root, key: { kind }, file };
    }
  }
  return null;
}
