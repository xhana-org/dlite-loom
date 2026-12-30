import { createSignal, onCleanup, onSettled } from "solid-js";
import { watchRecord } from "../../services/host";
import { listPresets, type PresetEntry, type Presets } from "../../services/presets";

// Every preset and which workspaces follow it, as the host settled it. A session keeps the preset it started on.

const SHIPPED = "default";
const [presets, setPresets] = createSignal<Presets>({ default: SHIPPED, presets: [], own: [] });
export { presets };
/** The workspace on show, which the skill screen applies a preset to. */
type WorkspaceSource = () => { id: string; name: string; folder?: string | null } | null;
let workspaceSource: WorkspaceSource | undefined;
export const shownWorkspace = () => workspaceSource?.() ?? null;

export function bindShownWorkspace(source: WorkspaceSource) {
  workspaceSource = source;
  onCleanup(() => { if (workspaceSource === source) workspaceSource = undefined; });
}

export const presetEntry = (key: string) => presets().presets.find(l => l.key === key);
/** The key of the preset new sessions of `workspace` follow. */
export const presetOf = (workspace: string | undefined) =>
  presets().presets.find(l => workspace !== undefined && l.workspaces.includes(workspace))?.key ?? presets().default;
/** What a preset goes by; one with no name shows its key. */
export const presetName = ({ key, name }: PresetEntry) => name === null ? `${key} (읽을 수 없음)` : name || key;

let ticket = 0;
async function refresh() {
  const now = ++ticket;
  try {
    const next = await listPresets();
    if (now === ticket) setPresets(() => next);
  } catch { /* the link's own notice says why; the list as last read stays */ }
}

/** Follows the host's presets and layout, for as long as the current owner lives. */
export function startPresets() {
  onSettled(() => {
    const stops = ["presets-changed", "workspaces-changed"].map(event => watchRecord(event, () => void refresh()));
    return () => { for (const stop of stops) stop(); };
  });
}
