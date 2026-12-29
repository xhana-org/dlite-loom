import { createSignal } from "solid-js";

// Per-workspace expanded folder paths for the preview folder tree, kept on this device.
// Simple rule: if a recorded folder exists in the listing, expand it; if missing or unreadable, drop it.

const STORAGE_KEY = "loom.folderTreeExpanded";
const PATH_STORAGE_KEY = "loom.folderTreePath";
const DEFAULT_WORKSPACE = "__default__";
const MAX_WORKSPACES = 64;
const MAX_PATHS = 256;
const EMPTY_SET: ReadonlySet<string> = new Set();

type ExpandedMap = Record<string, ReadonlySet<string>>;
const wsKey = (id: string | null | undefined) => id || DEFAULT_WORKSPACE;

/** True when `candidate` is strictly inside `parent` (`/` or `\`). */
export function isDescendantPath(candidate: string, parent: string): boolean {
  if (!parent || candidate.length <= parent.length || !candidate.startsWith(parent)) return false;
  const last = parent[parent.length - 1];
  if (last === "/" || last === "\\") return true;
  const next = candidate[parent.length];
  return next === "/" || next === "\\";
}

export function removePathAndDescendants(set: ReadonlySet<string>, target: string): ReadonlySet<string> {
  let changed = false;
  const next = new Set<string>();
  for (const p of set) {
    if (p === target || isDescendantPath(p, target)) changed = true;
    else next.add(p);
  }
  return changed ? next : set;
}

export function pruneMissingUnderParent(
  set: ReadonlySet<string>,
  parent: string | null,
  existingChildren: readonly string[],
): ReadonlySet<string> {
  if (set.size === 0) return set;
  let changed = false;
  const next = new Set<string>();
  for (const p of set) {
    if (parent !== null && !isDescendantPath(p, parent)) { next.add(p); continue; }
    if (existingChildren.some(child => p === child || isDescendantPath(p, child))) next.add(p);
    else changed = true;
  }
  return changed ? next : set;
}

function readStored(): ExpandedMap {
  const out: ExpandedMap = {};
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return out;
    for (const [ws, list] of Object.entries(parsed).slice(0, MAX_WORKSPACES)) {
      if (!Array.isArray(list)) continue;
      const valid = list.filter((p): p is string => typeof p === "string" && p.length > 0).slice(0, MAX_PATHS);
      if (valid.length > 0) out[ws] = new Set(valid);
    }
  } catch {}
  return out;
}

function writeStored(map: ExpandedMap) {
  try {
    const out: Record<string, string[]> = {};
    for (const ws of Object.keys(map).slice(-MAX_WORKSPACES)) {
      const set = map[ws];
      if (set && set.size > 0) out[ws] = [...set].slice(-MAX_PATHS);
    }
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(out));
  } catch {}
}

let latest: ExpandedMap = readStored();
const [expanded, publish] = createSignal<ExpandedMap>(latest, { name: "folderTreeState.expanded" });
let timer: number | undefined;

function update(id: string | null | undefined, mutate: (cur: ReadonlySet<string>) => ReadonlySet<string>) {
  const ws = wsKey(id);
  const cur = latest[ws] ?? EMPTY_SET;
  const nextSet = mutate(cur);
  if (nextSet === cur) return;
  const nextMap: ExpandedMap = { ...latest };
  if (nextSet.size === 0) delete nextMap[ws];
  else nextMap[ws] = nextSet;
  latest = nextMap;
  publish(() => latest);
  clearTimeout(timer);
  timer = globalThis.setTimeout(() => { timer = undefined; writeStored(latest); }, 150) as unknown as number;
}

export const isFolderExpanded = (id: string | null | undefined, path: string): boolean =>
  expanded()[wsKey(id)]?.has(path) ?? false;

export function toggleFolderExpanded(id: string | null | undefined, path: string) {
  update(id, cur => {
    const next = new Set(cur);
    if (!next.delete(path)) {
      next.add(path);
      if (next.size > MAX_PATHS) {
        const oldest = next.values().next().value;
        if (oldest !== undefined) next.delete(oldest);
      }
    }
    return next;
  });
}

export const pruneMissingFolders = (id: string | null | undefined, parent: string | null, children: readonly string[]) =>
  update(id, cur => pruneMissingUnderParent(cur, parent, children));

export const forgetFolderPath = (id: string | null | undefined, path: string) =>
  update(id, cur => removePathAndDescendants(cur, path));

// Per-workspace last browsed folder root (in-memory + localStorage).
function readStoredPaths(): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem(PATH_STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return out;
    for (const [ws, val] of Object.entries(parsed).slice(0, MAX_WORKSPACES)) {
      if (val === null || (typeof val === "string" && val.length > 0)) out[ws] = val;
    }
  } catch {}
  return out;
}

const lastPaths: Record<string, string | null> = readStoredPaths();

/** Returns the last browsed folder path for `workspaceId`, or `undefined` if never customized. */
export function workspaceFolderPath(id: string | null | undefined): string | null | undefined {
  const ws = wsKey(id);
  return ws in lastPaths ? lastPaths[ws] : undefined;
}

/** Remembers the browsed folder root for `workspaceId` so switching workspaces restores each one's place. */
export function setWorkspaceFolderPath(id: string | null | undefined, path: string | null) {
  const ws = wsKey(id);
  if (lastPaths[ws] === path) return;
  lastPaths[ws] = path;
  try {
    const trimmed: Record<string, string | null> = {};
    for (const k of Object.keys(lastPaths).slice(-MAX_WORKSPACES)) trimmed[k] = lastPaths[k]!;
    globalThis.localStorage?.setItem(PATH_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {}
}
