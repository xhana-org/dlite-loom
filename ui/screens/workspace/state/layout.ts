import { loadLayout, saveLayout, type FileData, type Layout } from "../../../services/files";
import { can } from "../../../services/host";
import { presetId } from "./routingSample";

type Positions = FileData["positions"];
const identity = (path?:string) => path ? "file:"+path : "preset:"+presetId;

export function layoutSession(initial:Positions, failed:(reason:unknown)=>void) {
  let key = identity();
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
          version = await saveLayout(key,data,version);
        }
      } catch (error) {
        queued = undefined;
        failed(error);
      } finally { writing = false; }
    })();
  }

  async function restore(data:FileData, path?:string, refresh=false, expected?:number) {
    const dataset = identity(path);
    if (refresh && expected !== undefined && expected === version) return false;
    const ticket = ++epoch;
    await pending;
    if (ticket !== epoch || (refresh && dataset !== key)) return false;
    try {
      const [revision,saved] = await loadLayout(dataset);
      if (ticket !== epoch || (refresh && revision === version)) return false;
      if (!refresh) baseline = structuredClone(data.positions);
      key = dataset;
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

  async function saved(path:string, positions:Positions, moved?:Positions) {
    await pending;
    if (key !== identity(path)) {
      const [revision] = await loadLayout(identity(path));
      version = revision;
    }
    key = identity(path);
    baseline = positions;
    persist(moved ?? null);
  }
  return {persist,restore,saved,flush:() => pending};
}
