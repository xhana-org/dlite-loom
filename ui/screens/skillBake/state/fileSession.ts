import { beforePageExit } from "../../../shared/state/pageExit";
import { createEffect, createSignal, onSettled } from "solid-js";
import { exportNode, exportProject, importNode, importProject } from "../../../services/files";
import type { Preset } from "../../../services/bake";
import { activeHost, watchRecord } from "../../../services/host";
import { quitApp, quitCancelled } from "../../../services/native";
import { applyPreset } from "../../../services/presets";
import { work as w } from "./workspaceStore";

// The preset is saved when an edit is committed: a text field losing focus, or any other change
// (graph actions, pickers) at once. Saves run one after another; each saves only if still behind.

/** What went wrong: a code, where it is (a schema error names its node or edge), and whether the preset was left unsaved. */
export type Problem = { code: string; at?: string; unsaved?: boolean };

const [saving, setSaving] = createSignal(false);
/** The nodes of the last save that reach agents untranslated. */
const [untranslated, setUntranslated] = createSignal<string[]>([]);
const [error, setError] = createSignal<Problem>();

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
  if (!activeHost.canNow("manage") || w.state.opening || !dirty()) return;
  const revision = w.state.revision;
  const generation = w.state.generation;
  setSaving(() => true);
  try {
    const result = await w.saveUserPreset();
    if (generation === w.state.generation) savedRevision = revision;
    setUntranslated(() => result);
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
    setUntranslated(() => []);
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

/** Points a workspace (null: every one that names none) at a preset (null: at none of its own). */
async function apply(key: string | null, workspace: string | null) {
  try { await applyPreset(key, workspace); } catch (failure) { setError(() => problem(failure)); }
}

const copyName = (preset: Preset) => `${preset.name || "이름 없음"} 사본`;

/** Runs what a file dialog asks for; a failure shows over the canvas. */
async function withFile(run: () => Promise<unknown>) {
  setError(() => undefined);
  try { await run(); }
  catch (failure) { setError(() => problem(failure)); }
}

/** Writes a copy of the pipeline as a folder. */
const exportPreset = () => withFile(() => exportProject(w.state.preset.name ?? "", w.capture()));
/** Writes one node to a file of its own. */
const exportOne = (path: string) => withFile(() => exportNode(w.capture(), path));
/** Adds the node of a file to the open preset. */
const importOne = () => withFile(async () => {
  const made = await importNode();
  if (made) w.addMade(made);
});

async function flushEdits() {
  await commit();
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

/** Attaches autosave and sync watchers to the current reactive owner. */
export function startFileSession() {
  onSettled(() => beforePageExit(flushEdits));
  createEffect(() => w.state.revision, () => {
    if (!textField(document.activeElement)) void commit().catch(() => {});
  });
  onSettled(() => {
    const left = (e: FocusEvent) => { if (textField(e.target)) void commit().catch(() => {}); };
    document.addEventListener("focusout", left, true);
    const stopPreset = watchRecord("presets-changed", refreshPreset);
    return () => {
      document.removeEventListener("focusout", left, true);
      stopPreset();
    };
  });
}

export const fileSession = {
  saving,
  untranslated,
  error,
  refreshPreset,
  exitWindow,
  openPreset,
  apply,
  duplicate: () => openNew(async () => w.capture(), copyName),
  importPreset: () => openNew(importProject, preset => preset.name || "가져온 구성"),
  exportPreset,
  exportNode: exportOne,
  importNode: importOne,
  newPipeline: () => openNew(w.shippedPreset, () => "새 구성"),
  fail(failure: unknown) { setError(() => problem(failure)); },
  clearError() { setError(() => undefined); },
};
