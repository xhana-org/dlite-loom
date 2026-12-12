import { loadLayout, saveLayout, type FileData } from "../../../services/files";
import { native } from "../../../services/external";
import { presetId } from "./routingSample";

type Positions = FileData["positions"];
const identity = (path?:string) => path ? "file:"+path : "preset:"+presetId;

export function layoutSession(initial:Positions, failed:()=>void) {
  let key = identity();
  let baseline = initial;
  let pending = Promise.resolve();
  let epoch = 0;

  function persist(positions:Positions | null) {
    if (!native) return;
    epoch++;
    const dataset = key;
    const data = positions ? {baseline,positions} : null;
    pending = pending.then(() => saveLayout(dataset,data)).catch(failed);
  }

  async function restore(data:FileData, path?:string) {
    const original = structuredClone(data.positions);
    const dataset = identity(path);
    const ticket = ++epoch;
    await pending;
    const saved = native ? await loadLayout(dataset).catch(() => { failed(); return null; }) : null;
    if (ticket !== epoch) return false;
    key = dataset;
    baseline = original;
    if (saved) {
      for (const [id,point] of Object.entries(original)) {
        const base = saved.baseline[id], next = saved.positions[id];
        if (base?.x === point.x && base.y === point.y && next &&
            Number.isFinite(next.x) && Number.isFinite(next.y)) data.positions[id] = next;
      }
    }
    return true;
  }

  function saved(path:string, positions:Positions, moved?:Positions) {
    key = identity(path);
    baseline = positions;
    persist(moved ?? null);
  }
  return {persist,restore,saved,flush:() => pending};
}
