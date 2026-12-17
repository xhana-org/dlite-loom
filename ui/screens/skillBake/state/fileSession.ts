import { action, createEffect, createMemo, createRoot, createSignal } from "solid-js";
import { openProject, saveProject, type FileData, type Target } from "../../../services/files";
import { watchRecord } from "../../../services/host";
import { native, quitApp, quitCancelled } from "../../../services/native";
import { layoutSession } from "./layout";
import { routingSample } from "./routingSample";
import { work as w } from "./workspaceStore";

export type Replacement = "open" | "routing";
export type Operation = Replacement | "save" | "saveAs";

const write = action(function* (
  token: string | null,
  data: ReturnType<typeof w.capture>,
) {
  return (yield saveProject(token, data)) as Target | null;
});

const [target, setTarget] = createSignal<Target | null>(null);
const [saved, setSaved] = createSignal(0);
const [savedLayout, setSavedLayout] = createSignal(0);
const [busy, setBusy] = createSignal(false);
const [confirm, setConfirm] = createSignal<Replacement | null>(null);
const [error, setError] = createSignal<unknown>();
const [exportData, setExportData] = createSignal<FileData | null>(null);
const dirty = createMemo(() => w.state.revision !== saved(), {
  name: "fileSession.dirty",
});

let locked = false;
let stopSession: (() => void) | undefined;

const layouts = layoutSession(w.positions(), reason => {
  setError(() => reason === "STALE" ? "LAYOUT_STALE" : reason);
  if (reason === "STALE") void refreshLayout();
});

async function refreshLayout(version?: number, initial = false) {
  if (w.state.opening) return;
  const data = w.capture();
  const generation = w.state.generation;
  if (await layouts.restore(data, target()?.path, !initial, version) && generation === w.state.generation)
    w.restorePositions(data.positions);
}

async function refreshPreset(version?: number, discard = false) {
  const generation = w.state.generation;
  if (target()) return;
  const revision = w.state.revision;
  try {
    const loaded = await w.loadUserPreset(
      () => !target() && !w.state.opening &&
        generation === w.state.generation && revision === w.state.revision && (discard || !dirty()),
      version,
    );
    if (loaded) {
      setSaved(() => 0);
      setError(() => undefined);
      await refreshLayout(undefined, true);
    }
  } catch (reason) {
    setError(() => reason);
  }
}

async function exitWindow() {
  await layouts.flush();
  await quitApp();
}

const stay = () => void quitCancelled().catch(() => {});

async function run(op: Operation, approved = false, exit = false) {
  if (locked || (!native && op !== "routing")) return;
  setError(() => undefined);
  if (op !== "save" && op !== "saveAs" && dirty() && !approved) {
    setConfirm(() => op);
    return;
  }
  setConfirm(() => null);
  locked = true;
  setBusy(() => true);
  const revision = w.state.revision;
  try {
    if (op === "routing") {
      w.opening(true);
      const data = routingSample();
      if (!await layouts.restore(data)) return;
      w.load(data);
      setSavedLayout(() => w.state.layoutRevision);
      setTarget(() => null);
      setSaved(() => 0);
    } else if (op === "open") {
      w.opening(true);
      const result = await openProject();
      if (!result) return;
      if (revision !== w.state.revision) {
        setError(() => "CONFLICT");
        return;
      }
      if (!await layouts.restore(result.data, result.path)) return;
      w.load(result.data);
      setSavedLayout(() => w.state.layoutRevision);
      setTarget(() => ({ path: result.path, token: result.token }));
      setSaved(() => 0);
    } else {
      const data = w.capture();
      const layoutRevision = w.state.layoutRevision;
      const result = await write(
        op === "save" ? (target()?.token ?? null) : null,
        data,
      );
      if (!result) { if (exit) stay(); return; }
      await layouts.saved(
        result.path,
        data.positions,
        layoutRevision === w.state.layoutRevision ? undefined : w.positions(),
      );
      setTarget(() => result);
      setSaved(() => revision);
      setSavedLayout(() => layoutRevision);
      if (exit && revision === w.state.revision) await exitWindow();
    }
  } catch (reason) {
    if (exit) stay();
    setError(() => (typeof reason === "string" ? reason : "IPC"));
  } finally {
    if (op === "open" || op === "routing") w.opening(false);
    locked = false;
    setBusy(() => false);
  }
}

function saveUserPreset() {
  const revision = w.state.revision;
  setBusy(() => true);
  setError(() => undefined);
  void w.saveUserPreset()
    .then(() => setSaved(() => revision), reason => setError(() => reason))
    .finally(() => setBusy(() => false));
}

/** Starts layout/preset persistence and sync watchers for the skillBake project session. */
export function startFileSession() {
  if (stopSession) return stopSession;
  let lastLayout = w.state.layoutRevision;
  stopSession = createRoot(dispose => {
    createEffect(() => w.state.layoutRevision, revision => {
      if (lastLayout === revision) return;
      lastLayout = revision;
      layouts.persist(w.positions());
    });
    const stopLayout = watchRecord("layouts-changed", refreshLayout);
    const stopPreset = watchRecord("presets-changed", refreshPreset);
    return () => {
      stopLayout();
      stopPreset();
      dispose();
      stopSession = undefined;
    };
  });
  return stopSession;
}

export const fileSession = {
  target,
  saved,
  savedLayout,
  busy,
  confirm,
  error,
  dirty,
  exportData,
  locked: () => locked,
  run,
  saveUserPreset,
  refreshPreset,
  exitWindow,
  stay,
  fail(reason: unknown) { setError(() => reason); },
  clearError() { setError(() => undefined); },
  setConfirm(next: Replacement | null) { setConfirm(() => next); },
  openExport() { setExportData(() => w.capture()); },
  closeExport() { setExportData(() => null); },
};
