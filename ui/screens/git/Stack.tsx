import ArrowLeft from "@lucide/solid/icons/arrow-left";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import CircleCheckBig from "@lucide/solid/icons/circle-check-big";
import EyeOff from "@lucide/solid/icons/eye-off";
import GitCommitHorizontal from "@lucide/solid/icons/git-commit-horizontal";
import LoaderCircle from "@lucide/solid/icons/loader-circle";
import Minus from "@lucide/solid/icons/minus";
import Plus from "@lucide/solid/icons/plus";
import Undo2 from "@lucide/solid/icons/undo-2";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { confirmDanger } from "../../shared/components/DangerConfirm";
import { Diff } from "../../shared/components/Diff";
import { FileIcon } from "../../shared/components/FileIcon";
import { editLines } from "../../services/files";
import { activeHost, can } from "../../services/host";
import { stepFocus } from "../../shared/interactions/arrows";
import { openMenu } from "../../shared/interactions/contextMenu";
import { canPullFrom, followHorizontalDrag, framePull, settlesOpen } from "../../shared/interactions/horizontalPull";
import { buildGitCommitMenu } from "../../shared/interactions/menus";
import { press } from "../../shared/interactions/press";
import { register } from "../../shared/interactions/shortcuts";
import {
  clearActiveGitLayer,
  focusedGitLayer,
  historyScopeOf,
  layersWithHistory,
  requestBranchFrom,
  requestGitCommitAction,
  setActiveGitLayer,
} from "./gitState";
import { buildFileTree, type TreeEntry } from "./fileTree";
import { gitFiles, gitFolder, gitPatch, type GitFile, type GitLayer, type GitOverview, type GitPatch, type GitProblem, type LayerKey } from "../../services/git";
import { asProblem, CHANGE, layerId, problemText, when } from "../../shared/gitFormat";
import { postNotice } from "../../shared/interactions/notices";
import { gitNotices } from "./notices";
import * as css from "./Stack.css";

type Loaded<T> = T | GitProblem | "loading";
type Below = { files: GitFile[]; total: number; loading: boolean };
type Selection = { id: string; root: string; key: LayerKey; file: GitFile };

const DEFAULT_LIST_PCT = 36;
const MIN_LIST_PCT = 20;
const MAX_LIST_PCT = 65;
const clampListPct = (pct: number) => Math.min(MAX_LIST_PCT, Math.max(MIN_LIST_PCT, pct));

const isProblem = (v: unknown): v is GitProblem => !!v && typeof v === "object" && "code" in v;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const fileId = (key: LayerKey, f: GitFile) => layerId(key) + "\u0000" + (f.from ?? "") + "\u0000" + f.path;
const dirKey = (key: LayerKey, id: string) => layerId(key) + "\u0000" + id;

/** The selection as `layers` hold it now: a file staged or unstaged is followed to its new layer, a missing one is dropped. */
function followSelection(sel: Selection, layers: readonly GitLayer[]): Selection | null {
  const { key, file } = sel;
  if (key.kind === "commit") return layers.some(l => l.key.kind === "commit" && l.key.oid === key.oid) ? sel : null;
  const other: LayerKey = { kind: key.kind === "unstaged" ? "staged" : "unstaged" };
  for (const k of [key, other]) {
    const found = layers.find(l => l.key.kind === k.kind)?.files?.find(f => f.path === file.path && f.from === file.from);
    if (found) return k === key && same(found, file) ? sel : { id: fileId(k, found), root: sel.root, key: k, file: found };
  }
  // Picked in an opened folder, which the layer gives as one.
  if (layers.some(l => l.key.kind === key.kind && l.files?.some(f => f.inside != null && file.path.startsWith(f.path)))) return sel;
  return null;
}

function Counts(props: { added: number; removed: number }) {
  return <><span class={css.plus}>+{props.added}</span> <span class={css.minus}>−{props.removed}</span></>;
}

/**
 * Git change sets and single vertical diff viewer:
 * - Default center column shows Staged and Changes in a folder tree with per-folder +/- totals.
 * - Clicking a commit in the sidebar's Git Graph switches the center column to inspect that commit.
 * - Desktop: flat split list + vertical diff pane. Mobile: horizontal swipe drawer into diff.
 */
export function Stack(props: {
  overview: GitOverview;
  revision: number;
  compact: boolean;
  active: boolean;
  bindBack: (back: () => boolean) => void;
  /** Active stage/unstage request for skeleton progress feedback. */
  moving?: { to: "stage" | "unstage"; paths: string[] } | null;
  /** Stage or unstage files' paths (none: every change); absent where this device may not change the repository. */
  move?: (to: "stage" | "unstage", paths: string[]) => Promise<void>;
  /** Discards unstaged changes for paths (none: every unstaged change); absent where this device may not change the repository. */
  discard?: (paths: string[]) => Promise<void>;
  /** Adds an untracked folder to `.gitignore`; absent where this device may not change the repository. */
  ignore?: (path: string) => Promise<void>;
  /** Replaces the desktop right diff pane with the workspace terminal when open. */
  terminalOpen?: boolean;
  renderTerminal?: () => JSX.Element;
}) {
  const [open, setOpen] = createSignal<string[]>(["staged", "unstaged"]);
  const [collapsedDirs, setCollapsedDirs] = createSignal<Record<string, boolean>>({});
  const [selectedDir, setSelectedDir] = createSignal<string | null>(null);
  const [diffOpen, setDiffOpen] = createSignal(false);
  const [listFocused, setListFocused] = createSignal(false);
  const [commitFiles, setCommitFiles] = createSignal<Record<string, Loaded<GitFile[]>>>({});
  const [patches, setPatches] = createSignal<Record<string, Loaded<GitPatch>>>({});
  /** Plain mirrors outside signals so effect/async handlers never read signals untracked (UI 4-2, 4-6). */
  let currentSel: Selection | null = null;
  let patchCache: Record<string, Loaded<GitPatch>> = {};
  let commitFileCache: Record<string, Loaded<GitFile[]>> = {};
  let handledFocusSeq = 0;
  let repository = 0;
  let pendingPick: string | undefined;
  let listEl!: HTMLDivElement;

  const history = createMemo(() => layersWithHistory(props.overview), { name: "Stack.history" });
  /** Memos, so a refresh that keeps the repository or history scope does not re-run the resets below. */
  const root = createMemo(() => props.overview.root, { name: "Stack.root" });
  const scope = createMemo(() => historyScopeOf(props.overview), { name: "Stack.scope" });
  /** Picked by the user, then settled against each new overview in the same flush (UI 4-7).
   * The sources are read before `prev`: a run that skips them would not follow later overviews. */
  const [inspected, setInspected] = createSignal<{ root: string; oid: string } | null>(prev => {
    const at = root(), layers = history().layers;
    return prev && prev.root === at && layers.some(l => l.key.kind === "commit" && l.key.oid === prev.oid) ? prev : null;
  }, { name: "Stack.inspected" });
  const [selected, setSelected] = createSignal<Selection | null>(prev => {
    const at = root(), layers = history().layers;
    return prev && prev.root === at ? followSelection(prev, layers) : null;
  }, { name: "Stack.selected" });

  const workingLayers = createMemo<GitLayer[]>(() => {
    const all = history().layers;
    const staged = all.find(l => l.key.kind === "staged") ?? { key: { kind: "staged" as const }, commit: null, files: [] };
    const unstaged = all.find(l => l.key.kind === "unstaged") ?? { key: { kind: "unstaged" as const }, commit: null, files: [] };
    return [staged, unstaged];
  }, { name: "Stack.workingLayers" });

  const unstagedPaths = createMemo(() => {
    const files = workingLayers().find(l => l.key.kind === "unstaged")?.files ?? [];
    return new Set(files.map(f => f.path));
  }, { name: "Stack.unstagedPaths" });

  const inspectedCommit = createMemo<GitLayer | null>(() => {
    const oid = inspected()?.oid;
    if (!oid) return null;
    return history().layers.find(l => l.key.kind === "commit" && l.key.oid === oid) ?? null;
  }, { name: "Stack.inspectedCommit" });

  function putCommitFiles(oid: string, value: Loaded<GitFile[]>) {
    commitFileCache = { ...commitFileCache, [oid]: value };
    setCommitFiles(() => commitFileCache);
  }
  function clearCommitFiles() {
    commitFileCache = {};
    setCommitFiles(() => commitFileCache);
  }
  function putPatch(id: string, value: Loaded<GitPatch>) {
    patchCache = { ...patchCache, [id]: value };
    setPatches(() => patchCache);
  }
  function clearPatches() {
    patchCache = {};
    setPatches(() => patchCache);
  }

  props.bindBack(() => {
    if (!props.active || !props.compact || !diffOpen()) return false;
    setDiffOpen(() => false);
    return true;
  });

  function stepFile(by: number, compact: boolean) {
    if (!listEl) return;
    const items = [...listEl.querySelectorAll<HTMLElement>("[data-git-file]")];
    if (!items.length) return;
    if (!items.includes(document.activeElement as HTMLElement)) {
      items.find(el => el.getAttribute("aria-current") === "true")?.focus({ preventScroll: true });
    }
    stepFocus(items, by);
    const next = document.activeElement as HTMLElement | null;
    if (!next || !items.includes(next)) return;
    next.scrollIntoView({ block: "nearest" });
    if (!compact && next.getAttribute("aria-current") !== "true") next.click();
  }

  createEffect(
    () => ({ on: props.active && !(props.compact && diffOpen()) && listFocused(), compact: props.compact }),
    ({ on, compact }) => {
      if (!on) return;
      return register({
        ArrowUp: () => stepFile(-1, compact),
        ArrowDown: () => stepFile(1, compact),
      });
    },
  );

  // Reset mobile drawer, folders, & caches when switching repository.
  createEffect(root, () => {
    if (listEl) listEl.scrollTop = 0;
    setDiffOpen(() => false);
    setCollapsedDirs(() => ({}));
    setSelectedDir(() => null);
    clearCommitFiles();
    clearPatches();
    setOpen(() => ["staged", "unstaged"]);
    return () => { repository++; };
  });
  createEffect(() => [props.active, props.compact, scope()] as const, () => {
    pendingPick = undefined;
  });

  async function loadPatch(sel: Selection) {
    if (!sel.root || sel.file.binary || sel.file.change === "unmerged") return;
    let next: Loaded<GitPatch>;
    try {
      next = await gitPatch(sel.root, sel.key, {
        path: sel.file.path,
        from: sel.file.from,
        untracked: sel.file.change === "untracked",
      });
    } catch (error) {
      next = asProblem(error);
    }
    if (currentSel === sel && !same(patchCache[sel.id], next)) {
      putPatch(sel.id, next);
    }
  }

  async function loadCommit(root: string, oid: string) {
    const ticket = repository;
    putCommitFiles(oid, "loading");
    let next: Loaded<GitFile[]>;
    try { next = await gitFiles(root, { kind: "commit", oid }); }
    catch (error) { next = asProblem(error); }
    if (ticket !== repository) return;
    putCommitFiles(oid, next);
    if (pendingPick === oid && Array.isArray(next) && next[0]) {
      selectFile({ kind: "commit", oid }, next[0], root, false);
    }
  }

  // Sync when the user clicks a commit or working node in the Sidebar's GitGraph.
  createEffect(
    () => ({ focus: focusedGitLayer(), root: props.overview.root, allLayers: history().layers, compact: props.compact }),
    ({ focus, root, allLayers, compact }) => {
      if (!focus || focus.seq === handledFocusSeq || focus.root !== root) return;
      handledFocusSeq = focus.seq;
      if (focus.key.kind === "commit") {
        const oid = focus.key.oid;
        setInspected(() => ({ root, oid }));
        pendingPick = !compact ? oid : undefined;
        if (listEl) listEl.scrollTop = 0;
        const cached = commitFileCache[oid];
        if (!cached) {
          void loadCommit(root, oid);
        } else if (Array.isArray(cached) && cached[0] && !compact) {
          selectFile(focus.key, cached[0], root, compact);
        }
      } else {
        setInspected(() => null);
        pendingPick = undefined;
        const targetId = layerId(focus.key);
        setOpen(list => list.includes(targetId) ? list : [...list, targetId]);
        const target = allLayers.find(l => layerId(l.key) === targetId);
        if (target?.files?.[0] && !compact) {
          selectFile(focus.key, target.files[0], root, compact);
        }
      }
    },
  );

  // Load the selected file's patch: again on every refresh for the working tree and index, once for a commit.
  createEffect(
    () => ({ rev: props.revision, sel: selected() }),
    ({ sel }) => {
      const picked = sel !== currentSel;
      currentSel = sel;
      if (!sel) { setDiffOpen(() => false); return; }
      if (sel.key.kind === "commit") {
        const cached = patchCache[sel.id];
        if (!picked || (cached && cached !== "loading" && !isProblem(cached))) return;
      }
      void loadPatch(sel);
    },
  );

  function exitCommitInspection() {
    pendingPick = undefined;
    setInspected(() => null);
    setSelectedDir(() => null);
    if (selected()?.key.kind === "commit") setSelected(() => null);
    const all = history().layers;
    const nextWorking = all.find(l => l.key.kind === "staged") ?? all.find(l => l.key.kind === "unstaged");
    if (nextWorking) setActiveGitLayer(props.overview.root, nextWorking.key);
    else clearActiveGitLayer();
  }

  function toggleLayer(layer: GitLayer) {
    pendingPick = undefined;
    setSelectedDir(() => null);
    const id = layerId(layer.key);
    const opening = !open().includes(id);
    setOpen(list => opening ? [...list, id] : list.filter(x => x !== id));
    setActiveGitLayer(props.overview.root, layer.key);
  }

  function clickDir(key: LayerKey, folderId: string) {
    const k = dirKey(key, folderId);
    if (selectedDir() === k) {
      setCollapsedDirs(prev => ({ ...prev, [k]: !prev[k] }));
    } else {
      setSelectedDir(() => k);
    }
  }

  function selectFile(key: LayerKey, file: GitFile, root: string, compact: boolean) {
    pendingPick = undefined;
    // A folder given as one has no diff.
    if (file.inside != null) return;
    setSelectedDir(() => null);
    setSelected(() => ({ id: fileId(key, file), root, key, file }));
    setActiveGitLayer(root, key);
    if (compact) setDiffOpen(() => true);
  }

  function copyText(text: string) {
    void navigator.clipboard?.writeText(text).catch(() => {});
  }

  function openCommitMenu(x: number, y: number, layer: GitLayer) {
    if (layer.key.kind !== "commit" || !layer.commit) return;
    const root = props.overview.root;
    openMenu(x, y, buildGitCommitMenu({
      oid: layer.key.oid,
      short: layer.commit.short,
      subject: layer.commit.subject,
      canManage: activeHost.canNow("manage"),
      handlers: {
        copyShort: copyText,
        copyFull: copyText,
        copySubject: copyText,
        createBranchFrom: oid => requestBranchFrom(root, oid),
        setAsBase: oid => requestGitCommitAction(root, "set-base", oid),
        checkout: oid => requestGitCommitAction(root, "checkout", oid),
      },
    }));
  }

  const filesOf = (layer: GitLayer): Loaded<GitFile[]> =>
    layer.files ?? (layer.key.kind === "commit" ? commitFiles()[layer.key.oid] ?? "loading" : []);
  const total = (files: GitFile[]) => files.reduce(
    (sum, f) => ({ added: sum.added + (f.added ?? 0), removed: sum.removed + (f.removed ?? 0) }),
    { added: 0, removed: 0 },
  );

  // ── Desktop list <-> diff split resize handle ─────────────────────
  const [listPct, setListPct] = createSignal(DEFAULT_LIST_PCT);
  const [resizing, setResizing] = createSignal(false);
  let splitDrag: { pointerId: number; startX: number; startPct: number; width: number } | null = null;
  let listPctMirror = DEFAULT_LIST_PCT;

  createEffect(listPct, pct => {
    listPctMirror = pct;
    stageEl?.style.setProperty("--git-list-width", `${pct}%`);
  });

  function startSplit(e: PointerEvent) {
    if (props.compact || e.button !== 0) return;
    e.preventDefault();
    const target = e.currentTarget as HTMLButtonElement;
    target.setPointerCapture(e.pointerId);
    splitDrag = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startPct: listPctMirror,
      width: stageEl.clientWidth || 1,
    };
    setResizing(() => true);
  }

  function moveSplit(e: PointerEvent) {
    if (!splitDrag || e.pointerId !== splitDrag.pointerId) return;
    const deltaPct = ((e.clientX - splitDrag.startX) / splitDrag.width) * 100;
    setListPct(() => clampListPct(splitDrag!.startPct + deltaPct));
  }

  function endSplit(e: PointerEvent) {
    if (!splitDrag || e.pointerId !== splitDrag.pointerId) return;
    const target = e.currentTarget as HTMLButtonElement;
    if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId);
    splitDrag = null;
    setResizing(() => false);
  }

  function splitKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowLeft") { e.preventDefault(); setListPct(p => clampListPct(p - 2)); }
    else if (e.key === "ArrowRight") { e.preventDefault(); setListPct(p => clampListPct(p + 2)); }
    else if (e.key === "Home") { e.preventDefault(); setListPct(() => MIN_LIST_PCT); }
    else if (e.key === "End") { e.preventDefault(); setListPct(() => MAX_LIST_PCT); }
  }

  // ── Mobile horizontal swipe drawer (same primitives as SessionStage) ──
  let stageEl!: HTMLDivElement;
  let diffEl!: HTMLDivElement;
  const slide = framePull();
  onSettled(() => () => slide.cancel());
  let drag: ReturnType<typeof followHorizontalDrag> | undefined;

  function endDrag(e: TouchEvent) {
    drag?.end(e);
    drag = undefined;
  }

  function beginDrag(e: TouchEvent) {
    endDrag(e);
    if (!props.compact || !props.active || !(e.target instanceof Element)) return;
    const isDiff = diffOpen();
    if (!isDiff && !selected()) return;
    const surface = isDiff ? diffEl : listEl;
    if (!surface.contains(e.target) || !canPullFrom(e, surface)) return;
    let width = 0, start = 0, progress = 0;
    const pages = [listEl, diffEl];
    const paint = () => {
      const shift = `${-width * progress}px`;
      for (const el of pages) el.style.setProperty("--git-page-shift", shift);
    };
    drag = followHorizontalDrag(e, isDiff ? 1 : -1, {
      move(offset) {
        if (!width) {
          width = stageEl.clientWidth || 1;
          start = isDiff ? 1 : 0;
          for (const el of pages) el.dataset.sliding = "horizontal";
        }
        progress = Math.min(1, Math.max(0, start - offset / width));
        slide.schedule(paint);
      },
      release(speed) {
        slide.cancel();
        for (const el of pages) delete el.dataset.sliding;
        setDiffOpen(() => settlesOpen(progress, -speed));
      },
    });
  }

  const isSourceMoving = (kind: LayerKey["kind"]) => {
    const m = props.moving;
    if (!m) return false;
    return (kind === "unstaged" && m.to === "stage") || (kind === "staged" && m.to === "unstage");
  };
  const isDestMoving = (kind: LayerKey["kind"]) => {
    const m = props.moving;
    if (!m) return false;
    return (kind === "staged" && m.to === "stage") || (kind === "unstaged" && m.to === "unstage");
  };
  const matchesMove = (f: GitFile, paths: string[]) =>
    paths.length === 0 || paths.includes(f.path) || (!!f.from && paths.includes(f.from));

  const movingFiles = createMemo<GitFile[]>(() => {
    const m = props.moving;
    if (!m) return [];
    const srcKind = m.to === "stage" ? "unstaged" : "staged";
    const src = workingLayers().find(l => l.key.kind === srcKind)?.files ?? [];
    return src.filter(f => matchesMove(f, m.paths));
  }, { name: "Stack.movingFiles" });

  const isFolderAllPending = (entry: TreeEntry, pending: Set<string>): boolean => {
    if (entry.kind === "file") return pending.has(entry.file.path);
    return entry.children.length > 0 && entry.children.every(child => isFolderAllPending(child, pending));
  };

  const selectedMove = () => {
    const sel = selected();
    if (!sel || !props.move) return null;
    if (sel.key.kind === "unstaged") return { to: "stage" as const, label: "Stage" };
    if (sel.key.kind === "staged") return { to: "unstage" as const, label: "Unstage" };
    return null;
  };

  function TreeNodes(p: {
    entries: TreeEntry[];
    layerKey: LayerKey;
    direction: "stage" | "unstage" | null;
    pending: Set<string>;
    /** Rows of an opened folder: read it again after one of them was staged or ignored. */
    changed?: () => void;
  }) {
    return (
      <For each={p.entries} keyed={entry => entry.kind === "folder" ? "d:" + entry.id : "f:" + fileId(p.layerKey, entry.file)}>
        {entry => (
          <Show when={entry().kind === "folder"} fallback={(() => {
            const fileEntry = () => entry() as Extract<TreeEntry, { kind: "file" }>;
            const f = () => fileEntry().file;
            const fid = () => fileId(p.layerKey, f());
            const active = () => selected()?.id === fid();
            const isPending = () => p.pending.has(f().path);
            const isDirtyStaged = () => p.layerKey.kind === "staged" && unstagedPaths().has(f().path);
            const fullPath = () => f().from ? `${f().from} → ${f().path}` : f().path;
            const isFolder = () => f().inside != null;
            /** One level of a folder given as one, while it is open. */
            const [below, setBelow] = createSignal<Below | null>(null);
            let held: Below | null = null, ticket = 0;
            const show = (next: Below | null) => { held = next; setBelow(() => next); };
            async function read(files: GitFile[]) {
              const turn = ++ticket, before = held;
              show({ files, total: before?.total ?? 0, loading: true });
              try {
                const page = await gitFolder(props.overview.root, f().path, files.length);
                if (turn === ticket) show({ files: [...files, ...page.files], total: page.total, loading: false });
              } catch (error) {
                if (turn !== ticket) return;
                show(files.length && before ? { ...before, loading: false } : null);
                postNotice(gitNotices.problem(error));
              }
            }
            /** Folding also drops an answer still out. */
            const fold = () => { ticket++; show(null); };
            const pick = () => {
              if (isPending()) return;
              if (!isFolder()) selectFile(p.layerKey, f(), props.overview.root, props.compact);
              else if (held) fold();
              else void read([]);
            };
            return (<>
              <div class={css.fileRow} data-selected={active() ? "yes" : undefined}>
                <div
                  role="button"
                  tabindex={0}
                  class={css.file}
                  data-git-file={!isFolder() && !isPending() ? "" : undefined}
                  aria-current={active() ? "true" : undefined}
                  onKeyDown={e => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      pick();
                    }
                  }}
                  onClick={pick}
                  aria-expanded={isFolder() ? below() ? "true" : "false" : undefined}
                  data-tip={isFolder() ? "파일이 많아 묶어 두었어요. 눌러서 펼치기" : `${CHANGE[f().change][1]} · ${fullPath()}`}
                >
                  <Show when={isFolder()} fallback={
                    <>
                      <span class={[css.letter, css.letterTone[f().change]]}>{CHANGE[f().change][0]}</span>
                      <FileIcon path={f().path} class={css.fileIcon} />
                    </>
                  }>
                    <ChevronRight class={css.folderChevron} data-open={below() ? "yes" : undefined} aria-hidden="true" />
                    <span class={css.folderIcon} aria-hidden="true">
                      <FileIcon path={f().path.replace(/\/$/, "")} folder open={!!below()} />
                    </span>
                  </Show>
                  <span class={css.filePath} data-dirty={isDirtyStaged() ? "yes" : undefined}>
                    <span class={css.skeletonText} data-moving={isPending() ? "yes" : undefined}>{fileEntry().name}</span>
                  </span>
                  <span class={css.meta}>
                    {isFolder() ? below()?.loading ? "읽는 중…" : `파일 ${f().inside!.toLocaleString()}개` : f().binary ? "바이너리" : f().added === null ? "" : <Counts added={f().added ?? 0} removed={f().removed ?? 0} />}
                  </span>
                </div>
                <Show when={props.move && p.direction} keyed>{dir =>
                  <div class={css.rowActions} data-hidden={props.moving ? "yes" : undefined}>
                    <Show when={isFolder() && props.ignore}>
                      <button
                        type="button"
                        class={css.rowAction}
                        aria-label=".gitignore"
                        data-tip=".gitignore"
                        disabled={!!props.moving}
                        onClick={e => { e.stopPropagation(); void props.ignore?.(f().path).then(p.changed); }}
                      >
                        <EyeOff aria-hidden="true" />
                      </button>
                    </Show>
                    <Show when={dir === "stage" && props.discard}>
                      <button
                        type="button"
                        class={css.rowAction}
                        aria-label={isFolder() ? "폴더 변경 버리기" : "변경 버리기"}
                        data-tip="Discard"
                        disabled={!!props.moving}
                        onClick={e => {
                          e.stopPropagation();
                          const item = f();
                          const untrackedFolder = isFolder();
                          const untrackedFile = !untrackedFolder && item.change === "untracked";
                          void confirmDanger({
                            title: untrackedFolder
                              ? `${item.inside!.toLocaleString()}개 파일을 삭제할까요?`
                              : untrackedFile
                                ? "1개 파일을 삭제할까요?"
                                : "1개 변경을 버릴까요?",
                            description: untrackedFolder
                              ? "폴더와 안의 파일이 모두 삭제돼요."
                              : untrackedFile
                                ? "삭제하면 되돌릴 수 없어요."
                                : "수정한 내용이 사라져요.",
                            confirmLabel: untrackedFolder ? "폴더 삭제" : untrackedFile ? "파일 삭제" : "변경 버리기",
                          }).then(ok => {
                            if (!ok) return;
                            void props.discard?.(item.from ? [item.from, item.path] : [item.path]).then(p.changed);
                          });
                        }}
                      >
                        <Undo2 aria-hidden="true" />
                      </button>
                    </Show>
                    <button
                      type="button"
                      class={css.rowAction}
                      aria-label={dir === "stage" ? "Stage" : "Unstage"}
                      data-tip={dir === "stage" ? "Stage" : "Unstage"}
                      disabled={!!props.moving}
                      onClick={e => {
                        e.stopPropagation();
                        const item = f();
                        void props.move?.(dir, item.from ? [item.from, item.path] : [item.path]).then(p.changed);
                      }}
                    >
                      {dir === "stage" ? <Plus aria-hidden="true" /> : <Minus aria-hidden="true" />}
                    </button>
                  </div>}
                </Show>
              </div>
              <Show when={below()?.files.length ? below() : null}>{open =>
                <div class={css.treeBranch}>
                  <TreeNodes layerKey={p.layerKey} direction={p.direction} pending={p.pending} changed={() => { if (held) void read([]); }}
                    entries={open().files.map(file => ({ kind: "file", name: file.path.slice(f().path.length), file }))} />
                  <Show when={open().files.length < open().total}>
                    <button type="button" class={css.move} disabled={open().loading} onClick={() => { if (held) void read(held.files); }}>
                      더 보기 · {(open().total - open().files.length).toLocaleString()}개 남음
                    </button>
                  </Show>
                </div>}
              </Show>
            </>);
          })()}>
            {(() => {
              const folder = () => entry() as Extract<TreeEntry, { kind: "folder" }>;
              const dk = () => dirKey(p.layerKey, folder().id);
              const isOpen = () => !collapsedDirs()[dk()];
              const isDirSelected = () => selectedDir() === dk();
              const isPending = () => isFolderAllPending(folder(), p.pending);
              return (
                <div class={css.folderGroup}>
                  <div class={css.folderRow} data-selected={isDirSelected() ? "yes" : undefined}>
                    <div
                      role="button"
                      tabindex={0}
                      class={css.folder}
                      aria-expanded={isOpen() ? "true" : "false"}
                      onKeyDown={e => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          clickDir(p.layerKey, folder().id);
                        }
                      }}
                      onClick={() => clickDir(p.layerKey, folder().id)}
                      data-tip={`${folder().id} (${folder().fileCount}개)`}
                    >
                      <ChevronRight class={css.folderChevron} data-open={isOpen() ? "yes" : undefined} aria-hidden="true" />
                      <span class={css.folderIcon} aria-hidden="true">
                        <FileIcon path={folder().id} folder open={isOpen()} />
                      </span>
                      <span class={css.folderName}>
                        <span class={css.skeletonText} data-moving={isPending() ? "yes" : undefined}>{folder().name}</span>
                      </span>
                      <Show when={folder().hasStats}>
                        <span class={css.meta}><Counts added={folder().added} removed={folder().removed} /></span>
                      </Show>
                    </div>
                    <Show when={props.move && p.direction} keyed>{dir =>
                      <div class={css.rowActions} data-hidden={props.moving ? "yes" : undefined}>
                        <Show when={dir === "stage" && props.discard}>
                          <button
                            type="button"
                            class={css.rowAction}
                            aria-label="폴더 변경 버리기"
                            data-tip="Discard"
                            disabled={!!props.moving}
                            onClick={e => {
                              e.stopPropagation();
                              const targetFolder = folder();
                              void confirmDanger({
                                title: `${targetFolder.fileCount.toLocaleString()}개 변경을 버릴까요?`,
                                description: "폴더 안의 변경이 모두 사라져요.",
                                confirmLabel: "폴더 버리기",
                              }).then(ok => {
                                if (!ok) return;
                                void props.discard?.(targetFolder.paths);
                              });
                            }}
                          >
                            <Undo2 aria-hidden="true" />
                          </button>
                        </Show>
                        <button
                          type="button"
                          class={css.rowAction}
                          aria-label={dir === "stage" ? "폴더 Stage" : "폴더 Unstage"}
                          data-tip={dir === "stage" ? "Stage" : "Unstage"}
                          disabled={!!props.moving}
                          onClick={e => {
                            e.stopPropagation();
                            void props.move?.(dir, folder().paths);
                          }}
                        >
                          {dir === "stage" ? <Plus aria-hidden="true" /> : <Minus aria-hidden="true" />}
                        </button>
                      </div>}
                    </Show>
                  </div>
                  <Show when={isOpen()}>
                    <div class={css.treeBranch}>
                      <TreeNodes entries={folder().children} layerKey={p.layerKey} direction={p.direction} pending={p.pending} />
                    </div>
                  </Show>
                </div>
              );
            })()}
          </Show>
        )}
      </For>
    );
  }

  function LayerTreeBody(p: { layer: GitLayer; emptyText: string }) {
    const loaded = () => filesOf(p.layer);
    const direction = () =>
      p.layer.key.kind === "unstaged" ? "stage" as const : p.layer.key.kind === "staged" ? "unstage" as const : null;
    const view = createMemo(() => {
      const value = loaded();
      if (!Array.isArray(value)) return { entries: [] as TreeEntry[], pending: new Set<string>(), empty: false };
      const kind = p.layer.key.kind;
      const incoming = isDestMoving(kind) ? movingFiles() : [];
      const outgoing = isSourceMoving(kind) ? movingFiles() : [];

      let list = value;
      if (outgoing.length) {
        const outPaths = new Set(outgoing.map(f => f.path));
        list = value.filter(f => !outPaths.has(f.path));
      }
      const pending = new Set<string>();
      if (incoming.length) {
        const existingPaths = new Set(list.map(f => f.path));
        const merged = [...list];
        for (const f of incoming) {
          pending.add(f.path);
          if (!existingPaths.has(f.path)) merged.push(f);
        }
        list = merged;
      }
      return { entries: buildFileTree(list), pending, empty: list.length === 0 };
    }, { name: "Stack.LayerTreeBody.view" });

    return (
      <div class={css.files}>
        <Show when={loaded() === "loading"}><div class={css.note}>읽는 중…</div></Show>
        <Show when={isProblem(loaded()) ? loaded() as GitProblem : null}>{prob => <div class={css.note}>{problemText(prob())}</div>}</Show>
        <Show when={Array.isArray(loaded()) && view().empty}><div class={css.note}>{p.emptyText}</div></Show>
        <Show when={view().entries.length}>
          <TreeNodes entries={view().entries} layerKey={p.layer.key} direction={direction()} pending={view().pending} />
        </Show>
      </div>
    );
  }

  return (
    <div
      ref={el => { stageEl = el; }}
      class={css.stage}
      data-diff-open={props.compact && diffOpen() ? "" : undefined}
      onTouchStart={beginDrag}
      onTouchMove={e => drag?.move(e)}
      onTouchEnd={endDrag}
      onTouchCancel={endDrag}
    >
      <div
        ref={el => { listEl = el; }}
        class={css.listPane}
        tabindex={-1}
        inert={props.compact && diffOpen()}
        onFocusIn={() => setListFocused(() => true)}
        onFocusOut={e => {
          if (!listEl?.contains(e.relatedTarget as Node | null)) setListFocused(() => false);
        }}
      >
        <Show
          when={inspectedCommit()}
          fallback={
            <>
              <For each={workingLayers()} keyed={l => layerId(l.key)}>{layer => {
                const id = () => layerId(layer().key);
                const kind = () => layer().key.kind;
                const to = () => kind() === "unstaged" ? "stage" as const : kind() === "staged" ? "unstage" as const : null;
                const files = () => layer().files ?? [];
                const isOpen = () => open().includes(id()) || (isDestMoving(kind()) && movingFiles().length > 0);
                return (
                  <section class={css.section} data-layer-id={id()} data-open={isOpen() ? "yes" : undefined}>
                    <div
                      class={css.headRow}
                      data-open={isOpen() ? "yes" : undefined}
                      onClick={() => toggleLayer(layer())}
                    >
                      <div
                        role="button"
                        tabindex={0}
                        class={css.head}
                        aria-expanded={isOpen() ? "true" : "false"}
                        onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleLayer(layer()); } }}
                        onClick={e => { e.stopPropagation(); toggleLayer(layer()); }}
                      >
                        <ChevronDown class={css.chevron} aria-hidden="true" />
                        <span class={[css.mark, css.markTone[kind()]]}>
                          {kind() === "staged" ? <CircleCheckBig aria-hidden="true" /> : <LoaderCircle aria-hidden="true" />}
                        </span>
                        <span class={css.title}>{kind() === "staged" ? "Staged" : "Changes"}</span>
                        <span class={css.count}>{files().reduce((n, f) => n + (f.inside ?? 1), 0)}</span>
                      </div>
                      <Show when={props.discard && to() === "stage" && files().length > 0}>
                        <button
                          type="button"
                          class={css.headAction}
                          aria-label="Discard All"
                          data-tip="Discard All"
                          disabled={!!props.moving}
                          onClick={e => {
                            e.stopPropagation();
                            const count = files().reduce((n, f) => n + (f.inside ?? 1), 0);
                            void confirmDanger({
                              title: `${count.toLocaleString()}개 변경을 버릴까요?`,
                              description: "스테이징 전 변경이 모두 사라져요.",
                              confirmLabel: "모두 버리기",
                            }).then(ok => {
                              if (!ok) return;
                              void props.discard?.([]);
                            });
                          }}
                        >
                          <Undo2 aria-hidden="true" />
                        </button>
                      </Show>
                      <span class={css.spacer} />
                      <Show when={files().length > 0}>
                        <span class={css.meta}><Counts {...total(files())} /></span>
                      </Show>
                      <Show when={props.move && to() && files().length > 0}>
                        <button
                          type="button"
                          class={css.move}
                          disabled={!!props.moving}
                          onClick={e => { e.stopPropagation(); void props.move?.(to()!, []); }}
                        >
                          {to() === "stage" ? "Stage All" : "Unstage All"}
                        </button>
                      </Show>
                    </div>
                    <Show when={isOpen()}>
                      <LayerTreeBody
                        layer={layer()}
                        emptyText={kind() === "staged" ? "스테이징된 변경이 없어요." : "변경된 파일이 없어요."}
                      />
                    </Show>
                  </section>
                );
              }}</For>
            </>
          }
        >
          {commitLayer => {
            const loaded = () => filesOf(commitLayer());
            const stats = () => Array.isArray(loaded()) ? total(loaded() as GitFile[]) : null;
            const fileCount = () => Array.isArray(loaded()) ? (loaded() as GitFile[]).length : null;
            return (
              <section class={css.commitView} data-layer-id={layerId(commitLayer().key)}>
                <div class={css.commitBar}>
                  <button type="button" class={css.returnBtn} onClick={exitCommitInspection}>
                    <ArrowLeft aria-hidden="true" />
                    <span>Staged / Changes</span>
                  </button>
                  <Show when={fileCount() !== null}>
                    <span class={css.stat}>
                      <span class={css.count}>{fileCount()}</span>
                      <Show when={stats()}>{s => <span class={css.meta}><Counts {...s()} /></span>}</Show>
                    </span>
                  </Show>
                </div>
                <div
                  class={css.commitSummary}
                  onPointerDown={e => {
                    if (e.pointerType === "touch") {
                      press(e, { hold: (x, y) => openCommitMenu(x, y, commitLayer()) });
                    }
                  }}
                  onContextMenu={e => {
                    e.preventDefault();
                    e.stopPropagation();
                    openCommitMenu(e.clientX, e.clientY, commitLayer());
                  }}
                >
                  <span class={[css.mark, css.markTone.commit]}>
                    <GitCommitHorizontal aria-hidden="true" />
                  </span>
                  <span class={css.heading}>
                    <span class={css.commitTitle}>{commitLayer().commit?.subject || "(메시지 없음)"}</span>
                    <Show when={commitLayer().commit} keyed>{commit =>
                      <span class={css.sub}>
                        <span class={css.hash}>{commit.short}</span>
                        <span>{commit.author} · {when(commit.time)}</span>
                      </span>}
                    </Show>
                  </span>
                </div>
                <LayerTreeBody layer={commitLayer()} emptyText="바뀐 파일이 없어요." />
              </section>
            );
          }}
        </Show>
      </div>

      <Show when={!props.compact}>
        <button
          type="button"
          class={css.resizeHandle}
          role="separator"
          aria-orientation="vertical"
          aria-label="변경 목록 너비 조정"
          aria-valuemin={MIN_LIST_PCT}
          aria-valuemax={MAX_LIST_PCT}
          aria-valuenow={Math.round(listPct())}
          data-resizing={resizing() ? "" : undefined}
          onPointerDown={startSplit}
          onPointerMove={moveSplit}
          onPointerUp={endSplit}
          onPointerCancel={endSplit}
          onLostPointerCapture={endSplit}
          onDblClick={() => setListPct(() => DEFAULT_LIST_PCT)}
          onKeyDown={splitKeyDown}
        />
      </Show>

      <div
        ref={el => { diffEl = el; }}
        class={css.diffPane}
        data-gesture=""
        inert={props.compact && !diffOpen()}
        aria-label={!props.compact && props.terminalOpen ? "터미널" : "변경 내역 비교"}
      >
        <Show when={!props.compact && props.terminalOpen && props.renderTerminal ? props.renderTerminal : null} fallback={
        <Show when={selected()} fallback={
          <div class={css.diffEmpty}>
            {props.compact
              ? "목록에서 파일을 선택하면 세로 Diff가 열려요."
              : "왼쪽 목록에서 파일을 선택하면 여기에서 변경 내역을 세로로 비교할 수 있어요."}
          </div>
        }>
          {sel => {
            const f = () => sel().file;
            const patch = () => patches()[sel().id] ?? "loading";
            return <>
              <header class={css.diffHead}>
                <Show when={props.compact}>
                  <button type="button" class={css.backBtn} aria-label="목록으로 돌아가기" onClick={() => setDiffOpen(() => false)}>
                    <ChevronLeft aria-hidden="true" />
                  </button>
                </Show>
                <span class={[css.letter, css.letterTone[f().change]]}>{CHANGE[f().change][0]}</span>
                <span class={css.diffTitle} title={f().from ? f().from + " → " + f().path : f().path}>
                  {f().from ? f().from + " → " + f().path : f().path}
                </span>
                <span class={css.meta}>
                  {f().binary ? "바이너리" : f().added === null ? "" : <Counts added={f().added ?? 0} removed={f().removed ?? 0} />}
                </span>
                <Show when={selectedMove()}>{action =>
                  <button type="button" class={css.move}
                    disabled={!!props.moving}
                    onClick={() => {
                      const cur = selected();
                      if (!cur || !props.move) return;
                      const dir = cur.key.kind === "unstaged" ? "stage" : cur.key.kind === "staged" ? "unstage" : null;
                      if (dir) props.move(dir, cur.file.from ? [cur.file.from, cur.file.path] : [cur.file.path]);
                    }}>
                    {action().label}
                  </button>}
                </Show>
              </header>
              <div class={css.diffBody}>
                {f().binary ? <div class={css.note}>바이너리 파일이라 줄 단위로 보여줄 수 없어요.</div> :
                  f().change === "unmerged" ? <div class={css.note}>충돌 중인 파일이에요. 터미널이나 편집기에서 해결한 뒤 다시 보세요.</div> :
                    <>
                      <Show when={patch() === "loading"}><div class={css.note}>읽는 중…</div></Show>
                      <Show when={isProblem(patch()) ? patch() as GitProblem : null}>{p => <div class={css.note}>{problemText(p())}</div>}</Show>
                      <Show when={patch() !== "loading" && !isProblem(patch()) ? patch() as GitPatch : null}>{p =>
                        <Diff patch={p()} path={f().path}
                          edit={sel().key.kind === "unstaged" && can("manage")
                            ? (line, old, next) => editLines(`${sel().root}/${f().path}`, line, old, next) : undefined} />}
                      </Show>
                    </>}
              </div>
            </>;
          }}
        </Show>
        }>
          {render => render()()}
        </Show>
      </div>
    </div>
  );
}
