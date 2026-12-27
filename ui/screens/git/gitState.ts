import { createSignal } from "solid-js";
import { gitCommits, gitOverview, type GitLayer, type GitOverview, type LayerKey } from "../../services/git";

/** Hard memory ceiling for offset-paged commits kept in memory per repository view (UI 3-2). */
export const MAX_LOADED_COMMITS = 200;
const PAGE_SIZE = 30;

type ExtraHistory = {
  layers: GitLayer[];
  more: boolean;
  capped: boolean;
};

/**
 * Latest Git overview observed per workspace folder, plus bounded infinite-scroll history
 * and bidirectional layer focus facts shared between Sidebar (GitGraph) and Git screen (Stack).
 */
const [overviews, setOverviews] = createSignal<Record<string, GitOverview | null>>({});
const [extraByScope, setExtraByScope] = createSignal<Record<string, ExtraHistory>>({});
const [loadingScope, setLoadingScope] = createSignal<string | null>(null);
const [focusedLayer, setFocusedLayer] = createSignal<{ root: string; key: LayerKey; seq: number } | null>(null);
const [activeLayer, setActiveLayer] = createSignal<{ root: string; key: LayerKey } | null>(null);
const [branchFrom, setBranchFrom] = createSignal<{ root: string; start: string; seq: number } | null>(null);
const [commitAction, setCommitAction] = createSignal<{
  root: string;
  kind: "checkout" | "set-base";
  oid: string;
  seq: number;
} | null>(null);

/** Plain mirrors outside signals so imperative loaders never read signals untracked (UI 4-2, 4-6). */
const snapshots = new Map<string, string>();
const extraMirror = new Map<string, ExtraHistory>();
let pendingPage: { scope: string } | null = null;
let focusSeq = 0;
let branchSeq = 0;
let actionSeq = 0;

export const gitOverviews = overviews;
export const hasGitOverview = (folder: string) => snapshots.has(folder);
export const focusedGitLayer = focusedLayer;
export const activeGitLayer = activeLayer;
export const branchFromRequest = branchFrom;
export const gitCommitAction = commitAction;
export const loadingMoreScope = loadingScope;

/** Switching targets invalidates even an outstanding request for A during A → B → A. */
export function cancelHistoryPage() {
  pendingPage = null;
  setLoadingScope(() => null);
}

const fetching = new Map<string, Promise<GitOverview | null>>();
export function readGitOverview(folder: string) {
  const pending = fetching.get(folder);
  if (pending) return pending;
  const request = gitOverview(folder).finally(() => { fetching.delete(folder); });
  fetching.set(folder, request);
  return request;
}

/** Inactive folders only need an initial branch label. Never replace a live overview. */
export function prefetchGitOverview(folder: string) {
  if (hasGitOverview(folder) || fetching.has(folder)) return;
  void readGitOverview(folder).then(
    value => { if (!hasGitOverview(folder)) publishGitOverview(folder, value); },
    () => { if (!hasGitOverview(folder)) publishGitOverview(folder, null); },
  );
}

/** Stable scope key for paginated commit history: resets automatically when repo, branch, HEAD, or base changes. */
export function historyScopeOf(overview: GitOverview): string {
  return JSON.stringify([overview.root, overview.head.branch, overview.head.oid, overview.history_base]);
}

export function publishGitOverview(folder: string | null, overview: GitOverview | null) {
  if (!folder) return;
  const serialized = JSON.stringify(overview);
  if (snapshots.get(folder) === serialized) return;
  snapshots.set(folder, serialized);
  setOverviews(prev => ({ ...prev, [folder]: overview }));
}

/** Combined layers for `overview`, top first: working tree and index, the upstream's commits HEAD lacks, then HEAD's own
 * with any offset-paged older ones. */
export function layersWithHistory(overview: GitOverview): { layers: GitLayer[]; more: boolean; capped: boolean } {
  const scope = historyScopeOf(overview);
  const extra = extraByScope()[scope];
  const layers = !overview.incoming.length ? overview.layers : [
    ...overview.layers.filter(l => l.key.kind !== "commit"),
    ...overview.incoming,
    ...overview.layers.filter(l => l.key.kind === "commit"),
  ];
  if (!extra) {
    const commitCount = overview.layers.filter(l => l.key.kind === "commit").length;
    const capped = commitCount >= MAX_LOADED_COMMITS;
    return { layers, more: overview.more_commits && !capped, capped };
  }
  return {
    layers: [...layers, ...extra.layers],
    more: extra.more && !extra.capped,
    capped: extra.capped,
  };
}

/** The graph and stack share one pending page for the active history. */
export async function loadMoreCommits(overview: GitOverview): Promise<void> {
  const scope = historyScopeOf(overview);
  if (pendingPage?.scope === scope) return;
  const existing = extraMirror.get(scope);
  if (existing && (!existing.more || existing.capped)) return;
  if (!existing && !overview.more_commits) return;

  const baseCommits = overview.layers.filter(l => l.key.kind === "commit");
  const allCommits = existing ? [...baseCommits, ...existing.layers] : baseCommits;
  if (allCommits.length >= MAX_LOADED_COMMITS) {
    const cappedState: ExtraHistory = { layers: existing?.layers ?? [], more: false, capped: true };
    extraMirror.set(scope, cappedState);
    setExtraByScope(prev => ({ ...prev, [scope]: cappedState }));
    return;
  }

  const head = overview.head.oid;
  if (!head) return;
  const remaining = MAX_LOADED_COMMITS - allCommits.length;
  const limit = Math.min(PAGE_SIZE, remaining);

  const ticket = { scope };
  pendingPage = ticket;
  setLoadingScope(() => scope);
  try {
    const page = await gitCommits(overview.root, head, overview.history_base, allCommits.length, limit);
    if (pendingPage !== ticket) return;
    const seen = new Set(allCommits.map(l => l.key.kind === "commit" ? l.key.oid : ""));
    const appended = page.layers.filter(l => l.key.kind === "commit" && !seen.has(l.key.oid));
    const nextExtraLayers = [...(existing?.layers ?? []), ...appended];
    const totalCommits = baseCommits.length + nextExtraLayers.length;
    const capped = totalCommits >= MAX_LOADED_COMMITS && page.more;
    const nextState: ExtraHistory = {
      layers: nextExtraLayers,
      more: page.more && !capped && appended.length > 0,
      capped,
    };
    // Evict stale scopes so memory stays strictly bounded across workspace/branch switches.
    if (!extraMirror.has(scope) && extraMirror.size >= 4) {
      const oldestKey = extraMirror.keys().next().value;
      if (oldestKey && oldestKey !== scope) extraMirror.delete(oldestKey);
    }
    extraMirror.set(scope, nextState);
    setExtraByScope(() => {
      const next: Record<string, ExtraHistory> = {};
      for (const [k, v] of extraMirror) next[k] = v;
      return next;
    });
  } catch {
    // Keep existing commits intact; user can retry scrolling.
  } finally {
    if (pendingPage === ticket) cancelHistoryPage();
  }
}

export function focusGitLayer(root: string, key: LayerKey) {
  setActiveLayer(() => ({ root, key }));
  setFocusedLayer(() => ({ root, key, seq: ++focusSeq }));
}

export function setActiveGitLayer(root: string, key: LayerKey) {
  setActiveLayer(() => ({ root, key }));
}

export function clearActiveGitLayer() {
  setActiveLayer(() => null);
}

export function requestBranchFrom(root: string, start: string) {
  setBranchFrom(() => ({ root, start, seq: ++branchSeq }));
}

export function requestGitCommitAction(root: string, kind: "checkout" | "set-base", oid: string) {
  setCommitAction(() => ({ root, kind, oid, seq: ++actionSeq }));
}
