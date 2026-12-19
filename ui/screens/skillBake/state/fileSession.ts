import { createEffect, createSignal, onSettled } from "solid-js";
import { exportProject, importProject, type FileData } from "../../../services/files";
import { can, watchRecord } from "../../../services/host";
import { quitApp, quitCancelled } from "../../../services/native";
import { layoutSession } from "./layout";
import { work as w } from "./workspaceStore";

// The preset is saved when an edit is committed: a text field losing focus, or any other change
// (graph actions, pickers) at once. Saves run one after another; each saves only if still behind.

/** What went wrong: a code, where it is (a schema error names its node, script or edge), and whether the preset was left unsaved. */
export type Problem = { code: string; at?: string; unsaved?: boolean };

const [saving, setSaving] = createSignal(false);
/** What agents read of the last save: the nodes that reach them untranslated, or null when that save did not pass. */
const [served, setServed] = createSignal<string[] | null>([]);
const [error, setError] = createSignal<Problem>();
const [exportData, setExportData] = createSignal<FileData | null>(null);

/** The revision last stored. A load starts at revision 0; `-1` marks loaded content not stored yet. */
let savedRevision = 0;
let chain = Promise.resolve();
let exiting = false;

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
  if (!can("manage") || w.state.opening || !dirty()) return;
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
  const data = w.capture();
  const generation = w.state.generation;
  if (await layouts.restore(data, !initial, version) && generation === w.state.generation)
    w.restorePositions(data.positions);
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

/** Opens `next` (a `.loom` copy or the bundled pipeline) as a new preset once the open one is stored.
 * If that save fails, nothing opens and the save's error says where. */
async function openNew(next: () => Promise<FileData | null>) {
  if (!can("manage") || w.state.opening) return;
  try { await commit(); } catch { return; }
  setError(() => undefined);
  w.opening(true);
  try {
    const data = await next();
    if (!data) return;
    w.openNewPreset(data);
    await layouts.restore(w.capture());
    savedRevision = -1;
  } catch (failure) {
    setError(() => problem(failure));
    return;
  } finally {
    w.opening(false);
  }
  await commit().catch(() => {});
}

/** Writes a `.loom` copy of the pipeline. */
async function exportLoom() {
  setError(() => undefined);
  try { await exportProject(w.capture()); }
  catch (failure) { setError(() => problem(failure)); }
}

/** Quits once pending edits are stored; a failed save keeps the window open with its error shown. */
async function exitWindow() {
  if (exiting) return;
  exiting = true;
  try {
    await commit();
    await layouts.flush();
    await quitApp();
  } catch {
    void quitCancelled().catch(() => {});
  } finally {
    exiting = false;
  }
}

/** Attaches autosave, layout persistence and sync watchers to the current reactive owner. */
export function startFileSession() {
  let lastLayout = w.state.layoutRevision;
  createEffect(() => w.state.layoutRevision, revision => {
    if (lastLayout === revision) return;
    lastLayout = revision;
    layouts.persist(w.positions());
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
  exportData,
  refreshPreset,
  exitWindow,
  importLoom: () => openNew(importProject),
  exportLoom,
  newPipeline: () => openNew(w.shippedPreset),
  fail(failure: unknown) { setError(() => problem(failure)); },
  clearError() { setError(() => undefined); },
  openExport() { setExportData(() => w.capture()); },
  closeExport() { setExportData(() => null); },
};
