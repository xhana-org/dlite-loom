import { beforePageExit } from "../../../shared/state/pageExit";
import { createEffect, createSignal, onSettled } from "solid-js";
import { exportProject, importProject } from "../../../services/files";
import type { Preset } from "../../../services/bake";
import { activeHost, watchRecord } from "../../../services/host";
import { quitApp, quitCancelled } from "../../../services/native";
import { applyPreset } from "../../../services/presets";
import { closeDialog, openDialog } from "../../../shared/interactions/dialog";
import { buildFinishDialog } from "../../../shared/interactions/dialogs";
import { layoutSession } from "./layout";
import { work as w } from "./workspaceStore";

// The preset is saved when an edit is committed: a text field losing focus, or any other change
// (graph actions, pickers) at once. Saves run one after another; each saves only if still behind.

/** What went wrong: a code, where it is (a schema error names its node or edge), and whether the preset was left unsaved. */
export type Problem = { code: string; at?: string; unsaved?: boolean };

const [saving, setSaving] = createSignal(false);
/** What agents would read of the last save: the nodes that reach them untranslated, or null when it cannot be finished. */
const [served, setServed] = createSignal<string[] | null>([]);
const [error, setError] = createSignal<Problem>();

/** The revision last stored. A load starts at revision 0; `-1` marks loaded content not stored yet. */
let savedRevision = 0;
let chain = Promise.resolve();
let exiting = false;

const FINISH = "finish-preset";

const dirty = () => w.state.revision !== savedRevision;

function problem(failure: unknown, unsaved = false): Problem {
  if (typeof failure === "string") return { code: failure, unsaved };
  if (failure && typeof failure === "object" && "code" in failure && typeof failure.code === "string")
    return { code: failure.code, at: "at" in failure && typeof failure.at === "string" ? failure.at : undefined, unsaved };
  return { code: "IPC", unsaved };
}

/** A text field, whose edit is committed when it loses focus. */
const textField = (el: unknown) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable);

async function save() {
  if (!activeHost.canNow("manage") || w.state.opening || !dirty()) return;
  const revision = w.state.revision;
  const generation = w.state.generation;
  setSaving(() => true);
  try {
    const result = await w.saveUserPreset();
    if (generation === w.state.generation) savedRevision = revision;
    setServed(() => result);
    setError(() => undefined);
  } catch (failure) {
    setError(() => problem(failure, true));
    throw failure;
  } finally {
    setSaving(() => false);
  }
}

/** Queues a save behind the one running. */
function commit() {
  const run = chain.then(save);
  chain = run.catch(() => {});
  return run;
}

const layouts = layoutSession(w.positions(), w.presetKey, failure => {
  setError(() => problem(failure === "STALE" ? "LAYOUT_STALE" : failure));
  if (failure === "STALE") void refreshLayout();
});

async function refreshLayout(version?: number, initial = false) {
  if (w.state.opening) return;
  const positions = w.positions();
  const generation = w.state.generation;
  if (await layouts.restore(positions, !initial, version) && generation === w.state.generation)
    w.restorePositions(positions);
}

/** Loads the stored preset when another device saved it; `discard` drops unsaved edits here. */
async function refreshPreset(version?: number, discard = false) {
  const generation = w.state.generation;
  const revision = w.state.revision;
  try {
    const loaded = await w.loadUserPreset(
      () => !w.state.opening && generation === w.state.generation && revision === w.state.revision && (discard || !dirty()),
      version,
    );
    if (loaded) {
      savedRevision = 0;
      setError(() => undefined);
      await refreshLayout(undefined, true);
    }
  } catch (failure) {
    setError(() => problem(failure));
  }
}

/** Opens another preset in the editor once the open one is stored. If that save fails, nothing opens and the save's error
 * says where. `open` answers whether there was one. */
async function turnTo(open: () => Promise<boolean>) {
  if (w.state.opening) return;
  try { await commit(); } catch { return; }
  setError(() => undefined);
  w.opening(true);
  try {
    if (!await open()) return;
    setServed(() => []);
    await layouts.restore(w.positions());
  } catch (failure) {
    setError(() => problem(failure));
  } finally {
    w.opening(false);
  }
}

/** Opens `next` as a preset of its own, called `name`. No workspace follows it until it is applied. */
async function openNew(next: () => Promise<Preset | null>, name: (preset: Preset) => string) {
  if (!activeHost.canNow("manage")) return;
  await turnTo(async () => {
    const data = await next();
    if (!data) return false;
    await w.openPreset(await w.createPreset({ ...data, name: name(data) }));
    savedRevision = 0;
    return true;
  });
}

/** Opens preset `key` to look at or edit. */
const openPreset = (key: string) => key === w.presetKey() ? Promise.resolve() : turnTo(async () => {
  await w.openPreset(key);
  savedRevision = 0;
  return true;
});

/** Points a workspace (null: every one that names none) at a preset as last finished (null: at none of its own). */
async function apply(key: string | null, workspace: string | null) {
  try { await applyPreset(key, workspace); } catch (failure) { setError(() => problem(failure)); }
}

const copyName = (preset: Preset) => `${preset.name || "이름 없음"} 사본`;

/** The user is done editing: agents read the edits from here on, as this preset, or `asNew` as one of its own. */
async function finish(asNew: boolean) {
  try { await commit(); } catch { return; }
  try {
    const key = await w.finish(asNew ? copyName(w.capture()) : undefined);
    if (key) await openPreset(key);
  } catch (failure) { setError(() => problem(failure)); }
}

/** Finishes at once a preset nobody follows; else asks first, saying how many workspaces do. */
function askFinish(workspaces: number) {
  if (!workspaces) return void finish(false);
  const close = () => closeDialog(FINISH);
  openDialog(FINISH, () => buildFinishDialog({
    name: w.state.preset.name ?? "",
    workspaces,
    overwrite: () => { close(); void finish(false); },
    create: () => { close(); void finish(true); },
    cancel: close,
  }));
}

/** Writes a `.toml` copy of the pipeline. */
async function exportPreset() {
  setError(() => undefined);
  try { await exportProject(w.capture()); }
  catch (failure) { setError(() => problem(failure)); }
}

async function flushEdits() {
  await Promise.all([commit(), layouts.flush()]);
}

async function exitWindow() {
  if (exiting) return;
  exiting = true;
  try {
    await flushEdits();
    await quitApp();
  } catch {
    void quitCancelled().catch(() => {});
  } finally {
    exiting = false;
  }
}

/** Attaches autosave, layout persistence and sync watchers to the current reactive owner. */
export function startFileSession() {
  onSettled(() => beforePageExit(flushEdits));
  createEffect((previous: { revision: number } | undefined) => {
    const revision = w.state.layoutRevision;
    // Only a completed move needs a snapshot. Permission and preset changes alone are not edits.
    const move = previous && previous.revision !== revision && activeHost.canNow("manage")
      ? { preset: w.presetKey(), positions: w.positions() }
      : undefined;
    return { revision, move };
  }, ({ move }) => {
    if (move) layouts.persist(move.preset, move.positions);
  });
  createEffect(() => w.state.revision, () => {
    if (!textField(document.activeElement)) void commit().catch(() => {});
  });
  onSettled(() => {
    const left = (e: FocusEvent) => { if (textField(e.target)) void commit().catch(() => {}); };
    document.addEventListener("focusout", left, true);
    const stopLayout = watchRecord("layouts-changed", refreshLayout);
    const stopPreset = watchRecord("presets-changed", refreshPreset);
    return () => {
      document.removeEventListener("focusout", left, true);
      stopLayout();
      stopPreset();
    };
  });
}

export const fileSession = {
  saving,
  served,
  error,
  refreshPreset,
  exitWindow,
  openPreset,
  apply,
  askFinish,
  duplicate: () => openNew(async () => w.capture(), copyName),
  importPreset: () => openNew(importProject, preset => preset.name || "가져온 구성"),
  exportPreset,
  newPipeline: () => openNew(w.shippedPreset, () => "새 구성"),
  fail(failure: unknown) { setError(() => problem(failure)); },
  clearError() { setError(() => undefined); },
};
