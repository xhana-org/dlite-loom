import { createSignal } from "solid-js";

// The nodes of the preset built into the app (skill_bake's `extension_builder.toml`). They always work; this device shows them or not.

const KEY = "loom.systemNodes";
const read = () => { try { return localStorage.getItem(KEY) === "shown"; } catch { return false; } };
const [shown, setShown] = createSignal(read());

/** Whether the editor and the role list show them. */
export const systemShown = shown;
export function keepSystemShown(on: boolean) {
  setShown(() => on);
  try { if (on) localStorage.setItem(KEY, "shown"); else localStorage.removeItem(KEY); } catch { /* shown until the app restarts */ }
}

/** Whether `path` names one: no node of the user's has a `_` in its id. */
export const isSystemNode = (path: string) => /^[a-z]+\.system_/.test(path);
