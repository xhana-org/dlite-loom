import { loadLayout, saveLayout, type FileData, type Layout } from "../../../services/files";
import { can } from "../../../services/host";

type Positions = FileData["positions"];

/** Node positions this device moved, kept per preset (`preset:<key>`); `preset` names the one open. */
export function layoutSession(initial:Positions, preset:()=>string, failed:(reason:unknown)=>void) {
  const key = () => "preset:"+preset();
  let baseline = initial;
  let version:number|undefined;
  let pending = Promise.resolve();
  let epoch = 0;
  let queued:Layout|null|undefined;
  let writing = false;

  function persist(positions:Positions | null) {
    if (!can("manage")) return;
    epoch++;
    queued = positions ? {baseline,positions} : null;
    if (writing) return;
    writing = true;
    pending = (async () => {
      try {
        while (queued !== undefined) {
          const data = queued;
          queued = undefined;
          if (version === undefined) throw "BUSY";
          version = await saveLayout(key(),data,version);
        }
      } catch (error) {
        queued = undefined;
        failed(error);
      } finally { writing = false; }
    })();
  }

  async function restore(data:FileData, refresh=false, expected?:number) {
    if (refresh && expected !== undefined && expected === version) return false;
    const ticket = ++epoch;
    await pending;
    if (ticket !== epoch) return false;
    try {
      const [revision,saved] = await loadLayout(key());
      if (ticket !== epoch || (refresh && revision === version)) return false;
      if (!refresh) baseline = structuredClone(data.positions);
      version = revision;
      for (const [id,point] of Object.entries(baseline)) {
        if (!data.positions[id]) continue;
        const base = saved?.baseline[id], next = saved?.positions[id];
        if (base?.x === point.x && base.y === point.y && next &&
            Number.isFinite(next.x) && Number.isFinite(next.y)) data.positions[id] = next;
        else if (!saved) data.positions[id] = point;
      }
      return true;
    } catch (error) { failed(error); return false; }
  }

  return {persist,restore,flush:() => pending};
}
