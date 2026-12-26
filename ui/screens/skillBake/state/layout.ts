import { loadLayout, saveLayout, type Layout, type Positions } from "../../../services/files";
import { activeHost } from "../../../services/host";

/** Node positions this device moved, kept per preset (`preset:<key>`); `preset` names the one open. */
export function layoutSession(initial:Positions, preset:()=>string, failed:(reason:unknown)=>void) {
  const key = (name: string) => "preset:"+name;
  let baseline = initial;
  let version:number|undefined;
  let pending: Promise<boolean> = Promise.resolve(true);
  let epoch = 0;
  let queued: { key: string; data: Layout } | undefined;
  let writing = false;

  function persist(name: string, positions: Positions) {
    epoch++;
    queued = { key: key(name), data: { baseline, positions } };
    if (writing) return;
    writing = true;
    pending = (async () => {
      try {
        while (queued !== undefined) {
          const write = queued;
          queued = undefined;
          if (!activeHost.canNow("manage")) break;
          if (version === undefined) throw "BUSY";
          version = await saveLayout(write.key,write.data,version);
        }
        return true;
      } catch (error) {
        queued = undefined;
        failed(error);
        return false;
      } finally { writing = false; }
    })();
  }

  /** Moves `positions` (the preset's, by path) to where this device left them; false when nothing was read. */
  async function restore(positions:Positions, refresh=false, expected?:number) {
    if (refresh && expected !== undefined && expected === version) return false;
    const ticket = ++epoch;
    await pending;
    if (ticket !== epoch) return false;
    try {
      const [revision,saved] = await loadLayout(key(preset()));
      if (ticket !== epoch || (refresh && revision === version)) return false;
      if (!refresh) baseline = structuredClone(positions);
      version = revision;
      for (const [id,point] of Object.entries(baseline)) {
        if (!positions[id]) continue;
        const base = saved?.baseline[id], next = saved?.positions[id];
        if (base?.[0] === point[0] && base[1] === point[1] && next) positions[id] = next;
        else if (!saved) positions[id] = point;
      }
      return true;
    } catch (error) { failed(error); return false; }
  }

  async function flush() {
    // Report a failed in-flight write to the caller as well as the editor.
    if (writing && !await pending) throw "LAYOUT_SAVE";
  }
  return {persist,restore,flush};
}
