import { createRoot, createSignal, onSettled } from "solid-js";
import { otherHosts, type Host } from "../../services/host";
import { loadLayout, type Layout } from "../../services/workspaces";
import type { Activity } from "../../services/agents";
import { createSessionIndex } from "./sessionIndex";

const backgroundHosts = otherHosts();
export const hasOtherHosts = backgroundHosts.length > 0;
const IDLE_MS = 60_000;
const [directory, setDirectory] = createSignal<ReturnType<typeof observeHost>[]>([]);
export { directory };

let observers = 0;
let idle: number | undefined;
let dispose: (() => void) | undefined;

/** The first reader starts metadata subscriptions. Briefly keep them warm after the last reader. */
export function observeDirectory() {
  clearTimeout(idle);
  observers++;
  if (!dispose) createRoot(stop => {
    dispose = stop;
    const rows = backgroundHosts.map(observeHost);
    setDirectory(() => rows);
  });
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--observers) return;
    idle = window.setTimeout(() => {
      dispose?.();
      dispose = undefined;
      setDirectory(() => []);
    }, IDLE_MS);
  };
}

function observeHost(host:Host) {
  const [layout, setLayout] = createSignal<Layout|null>(null);
  const activity = new Map<string, ReturnType<typeof createSignal<Activity | undefined>>>();
  const index = createSessionIndex(host, (tab, now) => activity.get(tab)?.[1](() => now));
  onSettled(() => {
    let live = true, reading = false, invalid = false;
    async function refresh() {
      if (reading) { invalid = true; return; }
      reading = true;
      try {
        const [, next] = await loadLayout(host);
        if (!live || host.currentStatus().link !== "open") return;
        const keys = next.workspaces.flatMap(w => w.tabs.filter(t => t.kind !== "terminal").map(t => t.id));
        const kept = new Set(keys);
        for (const id of activity.keys()) if (!kept.has(id)) activity.delete(id);
        for (const id of keys) if (!activity.has(id)) activity.set(id, createSignal<Activity | undefined>(undefined));
        index.sync(keys);
        setLayout(() => next);
      } catch { /* A new connection refreshes the layout. */ }
      finally {
        reading = false;
        if (live && invalid) { invalid = false; void refresh(); }
      }
    }
    const stop = host.watchRecord("workspaces-changed", refresh);
    const off = host.watchStatus(s => {
      if (s.link === "revoked" || s.link === "pairing") {
        setLayout(() => null);
        index.sync([]);
        activity.clear();
      }
    });
    host.startHost();
    return () => { live = false; stop(); off(); host.stopHost(); };
  });
  return {
    host, layout,
    identity: (id:string) => index.identities().get(id),
    activity: (id:string) => activity.get(id)?.[0](),
  };
}
export type HostSummary = ReturnType<typeof observeHost>;
