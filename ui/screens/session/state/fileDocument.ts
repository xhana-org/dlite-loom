import { createSignal } from "solid-js";
import { previewPath } from "../../../services/files";
import { gitPatch, type GitPatch } from "../../../services/git";
import type { SourcePreview } from "../../../services/terminal";
import { currentGitOverviews, gitChangeForFile, normalizeFsPath } from "../../../shared/state/gitOverviews";

const MAX_CACHED_DOCS = 32;

export type FileViewMode = "auto" | "source" | "diff";

/**
 * Per-path unified document state shared across chat overlay, preview tabs, and pinned views.
 * Future editing buffers (draft text, dirty flag, undo/save) attach to this single record per path.
 */
export interface FileDocument {
  path: string;
  source: SourcePreview | null;
  sourceError: string | null;
  loadingSource: boolean;
  patch: GitPatch | null;
  patchRelPath: string | null;
  loadingPatch: boolean;
  mode: FileViewMode;
  targetLine: number | null;
}

type DocEntry = {
  get: () => FileDocument;
  set: (fn: (prev: FileDocument) => FileDocument) => void;
  latest: FileDocument;
  sourceSeq: number;
  patchSeq: number;
};

const docs = new Map<string, DocEntry>();

function entryOf(path: string): DocEntry {
  const key = normalizeFsPath(path);
  let entry = docs.get(key);
  if (entry) {
    // Refresh recency for bounded cache eviction.
    docs.delete(key);
    docs.set(key, entry);
    return entry;
  }
  const initial: FileDocument = {
    path,
    source: null,
    sourceError: null,
    loadingSource: false,
    patch: null,
    patchRelPath: null,
    loadingPatch: false,
    mode: "auto",
    targetLine: null,
  };
  const [get, set] = createSignal<FileDocument>(initial, { name: `fileDocument:${path}` });
  entry = { get, set, latest: initial, sourceSeq: 0, patchSeq: 0 };
  docs.set(key, entry);
  while (docs.size > MAX_CACHED_DOCS) {
    const oldest = docs.keys().next().value;
    if (oldest === undefined || oldest === key) break;
    docs.delete(oldest);
  }
  return entry;
}

function mutate(path: string, patch: (prev: FileDocument) => FileDocument) {
  const entry = entryOf(path);
  const next = patch(entry.latest);
  if (next === entry.latest) return;
  entry.latest = next;
  entry.set(() => next);
}

/** Reactive read of the unified document state for `path`. */
export function fileDocument(path: string): FileDocument {
  return entryOf(path).get();
}

/** Seeds an already-fetched SourcePreview (e.g. from a terminal/chat link with line & column). */
export function seedFileSource(source: SourcePreview) {
  mutate(source.path, prev => ({
    ...prev,
    path: source.path,
    source,
    sourceError: null,
    loadingSource: false,
  }));
}

/** Resolves whether a file renders full source (with inline git diff overlay) or hunk-only `"diff"`. */
export function resolveFileMode(doc: Pick<FileDocument, "mode" | "source">, hasGitChange: boolean): "diff" | "source" {
  if (!hasGitChange) return "source";
  return doc.mode === "diff" ? "diff" : "source";
}

export function setFileViewMode(path: string, mode: FileViewMode) {
  mutate(path, prev => prev.mode === mode ? prev : { ...prev, mode });
}

/** Targets a 1-based line when opening or jumping inside `path`. */
export function setFileTargetLine(path: string, line: number) {
  mutate(path, prev => ({
    ...prev,
    targetLine: line,
    mode: prev.mode === "diff" ? "source" : prev.mode,
    source: prev.source ? { ...prev.source, line, column: null } : null,
  }));
}

/** Loads the file's full preview content via `previewPath`. */
export async function loadFileSource(path: string, force = false): Promise<void> {
  const entry = entryOf(path);
  if (!force && (entry.latest.source !== null || entry.latest.loadingSource)) return;
  const mine = ++entry.sourceSeq;
  mutate(path, prev => ({ ...prev, loadingSource: true, sourceError: null }));
  try {
    const found = await previewPath(path, null);
    if (mine !== entry.sourceSeq) return;
    if (!found || found.kind === "dir") {
      mutate(path, prev => ({ ...prev, source: null, sourceError: "path", loadingSource: false }));
      return;
    }
    mutate(path, prev => ({
      ...prev,
      path: found.path,
      source: prev.targetLine !== null ? { ...found, line: prev.targetLine, column: null } : found,
      sourceError: null,
      loadingSource: false,
    }));
  } catch (e) {
    if (mine !== entry.sourceSeq) return;
    mutate(path, prev => ({ ...prev, source: null, sourceError: String(e), loadingSource: false }));
  }
}

/** Loads the file's git patch when it has staged/unstaged changes. */
export async function loadFilePatch(path: string, force = false): Promise<void> {
  const entry = entryOf(path);
  const change = gitChangeForFile(currentGitOverviews(), path);
  if (!change) {
    mutate(path, prev => prev.patch === null && !prev.loadingPatch ? prev : { ...prev, patch: null, patchRelPath: null, loadingPatch: false });
    return;
  }
  if (!force && (entry.latest.patch !== null || entry.latest.loadingPatch)) return;
  const mine = ++entry.patchSeq;
  mutate(path, prev => ({ ...prev, loadingPatch: true }));
  try {
    const patch = await gitPatch(change.root, change.key, {
      path: change.file.path,
      from: change.file.from,
      untracked: change.file.change === "untracked",
    });
    if (mine !== entry.patchSeq) return;
    mutate(path, prev => ({ ...prev, patch, patchRelPath: change.file.path, loadingPatch: false }));
  } catch {
    if (mine !== entry.patchSeq) return;
    mutate(path, prev => ({ ...prev, patch: null, patchRelPath: null, loadingPatch: false }));
    // Fall back to regular file preview if patch fetch failed.
    void loadFileSource(path);
  }
}

/** Force-reloads both diff patch (if changed in git) and source content for `path`. */
export async function reloadFileDocument(path: string): Promise<void> {
  const change = gitChangeForFile(currentGitOverviews(), path);
  const jobs: Promise<void>[] = [];
  if (change) jobs.push(loadFilePatch(path, true));
  else mutate(path, prev => prev.patch === null ? prev : { ...prev, patch: null, patchRelPath: null });
  if (!change || entryOf(path).latest.source !== null || entryOf(path).latest.mode === "source") {
    jobs.push(loadFileSource(path, true));
  }
  await Promise.all(jobs);
}

/** Reloads any cached open documents affected by an in-directory replace operation. */
export async function reloadOpenDocuments(rootPath: string, files?: string[]): Promise<void> {
  const jobs: Promise<void>[] = [];
  if (files && files.length > 0) {
    for (const file of files) {
      if (docs.has(normalizeFsPath(file))) jobs.push(reloadFileDocument(file));
    }
  } else {
    const prefix = normalizeFsPath(rootPath).replace(/\/+$/, "") + "/";
    for (const [key, entry] of docs) {
      if (key.startsWith(prefix)) jobs.push(reloadFileDocument(entry.latest.path));
    }
  }
  await Promise.all(jobs);
}
