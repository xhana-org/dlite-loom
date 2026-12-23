import { createSignal, onSettled } from "solid-js";
import { watchRecord } from "../../services/host";
import { listLooms, type LoomEntry, type Looms } from "../../services/looms";

// Every loom and which workspaces follow it, as the host settled it. A session keeps the loom it started on.

const SHIPPED = "default";
const [looms, setLooms] = createSignal<Looms>({ default: SHIPPED, looms: [], own: [] });
export { looms };
/** The workspace on show, which the skill screen applies a loom to. */
export const [shownWorkspace, setShownWorkspace] = createSignal<{ id: string; name: string } | null>(null);

export const loomEntry = (key: string) => looms().looms.find(l => l.key === key);
/** The key of the loom new sessions of `workspace` follow. */
export const loomOf = (workspace: string | undefined) =>
  looms().looms.find(l => workspace !== undefined && l.workspaces.includes(workspace))?.key ?? looms().default;
/** What a loom goes by; one with no name shows its key. */
export const loomName = ({ key, name }: LoomEntry) => name === null ? `${key} (읽을 수 없음)` : name || key;

let ticket = 0;
async function refresh() {
  const now = ++ticket;
  try {
    const next = await listLooms();
    if (now === ticket) setLooms(() => next);
  } catch { /* the link's own notice says why; the list as last read stays */ }
}

/** Follows the host's looms and layout, for as long as the current owner lives. */
export function startLooms() {
  onSettled(() => {
    const stops = ["presets-changed", "workspaces-changed"].map(event => watchRecord(event, () => void refresh()));
    return () => { for (const stop of stops) stop(); };
  });
}
