import { createRoot, createSignal, onSettled, runWithOwner } from "solid-js";
import { activeHost, otherHosts, type Host } from "../../services/host";
import { setTargetRuntime, targets as knownTargets } from "../../services/host/easyTarget";
import { runtimeIdentity, runtimeTargets, connectRuntime } from "../../services/host/runtime";
import type { RuntimeIdentity } from "../../services/agents";
import { loadLayout, type Layout } from "../../services/workspaces";

const backgroundHosts = otherHosts();
/** Every desktop this page knows: its own first. */
export const hosts = [activeHost, ...backgroundHosts];

/** Directly authenticated connections only. Looking them up never opens a connection. */
export function connectedHosts() {
  return hosts.filter(host => host.canNow("view"));
}
const leases = new Map<Host, number>();
function retain(host:Host) {
  leases.set(host, (leases.get(host) ?? 0) + 1);
  host.startHost();
  return () => {
    const left = leases.get(host)! - 1;
    if (left) leases.set(host, left);
    else { leases.delete(host); host.stopHost(); }
  };
}

/** Runs `work` over a link to the desktop, signed in, and leaves it as it was. Rejects when there is none. */
export async function visit<T>(host:Host, work:()=>Promise<T>) {
  const release = host === activeHost ? () => {} : retain(host);
  try {
    let off = () => {};
    await new Promise<void>((resolve, reject) => {
      off = host.watchStatus(({ link, principal }) => {
        if (principal.kind !== "anonymous") resolve();
        else if (link !== "connecting" && link !== "outdated") reject("OFFLINE");
      });
    }).finally(() => off());
    return await work();
  } finally { release(); }
}

/** How long a desktop may take to put a release in its place and be back. */
const BACK_MS = 300_000;
/** Settles once the desktop says another version than it does now, or after `BACK_MS`. */
export function renewed(host:Host) {
  const { version } = host.currentStatus();
  return new Promise<void>(resolve => {
    const off = host.watchStatus(now => { if (now.version !== version) done(); });
    const timer = setTimeout(done, BACK_MS);
    function done() { clearTimeout(timer); off(); resolve(); }
  });
}

/** The desktop `runtime` was chosen on; undefined when it was not chosen here. */
const hostOf = (runtime:string) => knownTargets().find(t => t.runtime === runtime)?.host;

/** Only a device chosen here may carry a saved runtime's offers. */
export function rememberRuntime(runtime:string, host:Host) {
  setTargetRuntime(host.id, runtime);
}

/** Borrow the authenticated connection for signaling only. The two runtimes own the channel. */
function bootstrapExecution(host:Host, id:string, accepted:()=>void) {
  let disposed = false, busy = false;
  let retry: number | undefined;
  function schedule() {
    if (disposed) return;
    clearTimeout(retry);
    retry = window.setTimeout(connect, 5000);
  }
  async function connect() {
    if (disposed || busy || !host.canNow("manage") || !activeHost.canNow("manage")) return;
    const remote = host.currentStatus(), local = activeHost.currentStatus();
    const current = () => remote === host.currentStatus() && local === activeHost.currentStatus();
    clearTimeout(retry);
    busy = true;
    try {
      const identity = await runtimeIdentity(host);
      if (disposed || !current() || identity.id !== id) return;
      await connectRuntime(host, identity);
      if (!disposed && current()) accepted();
    } catch {
      schedule();
    } finally {
      busy = false;
      if (!disposed && !current()) void connect();
    }
  }
  const stop = host.watchStatus(() => void connect());
  const reset = activeHost.watchStatus(() => void connect());
  const release = retain(host);
  return () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(retry);
    stop();
    reset();
    release();
  };
}

export function followExecutions() {
  if (!activeHost.local || !hasOtherHosts) return;
  const pending = new Map<string, () => void>();
  let revision = 0;
  let retry: number | undefined;
  function release(id:string) {
    pending.get(id)?.();
    pending.delete(id);
  }
  async function refresh() {
    const stamp = ++revision;
    const targets = await runtimeTargets().catch(() => null);
    if (!targets || stamp !== revision) return;
    for (const id of pending.keys()) {
      if (!targets.includes(id)) release(id);
    }
    for (const id of targets) {
      if (pending.has(id)) continue;
      const key = hostOf(id);
      const host = backgroundHosts.find(h => h.viaEasy && h.id === key);
      if (host) pending.set(id, bootstrapExecution(host, id, () => release(id)));
    }
  }
  activeHost.watchRecord("agent-identity-changed", refresh);
  void activeHost.listen("presets-changed", refresh);
  void activeHost.listen<string>("runtime-link-ended", id => {
    if (!hostOf(id) || retry !== undefined) return;
    retry = window.setTimeout(() => { retry = undefined; void refresh(); }, 5000);
  });
}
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
  // The shared subscription outlives the component that first requested it.
  if (!dispose) runWithOwner(null, () => createRoot(stop => {
    dispose = stop;
    const rows = backgroundHosts.map(observeHost);
    onSettled(() => { setDirectory(() => rows); });
  }));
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
  const [runtime, setRuntime] = createSignal<RuntimeIdentity|null>(null);
  const [layout, setLayout] = createSignal<Layout|null>(null);
  onSettled(() => {
    let live = true, reading = false, invalid = false;
    async function refresh() {
      if (reading) { invalid = true; return; }
      reading = true;
      try {
        const snapshot = host.currentStatus();
        if (snapshot.link !== "open") return;
        const [, next] = await loadLayout(host);
        if (!live || host.currentStatus() !== snapshot) return;
        setLayout(() => next);
      } catch { /* A new connection refreshes the layout. */ }
      finally {
        reading = false;
        if (live && invalid) { invalid = false; void refresh(); }
      }
    }
    const stop = host.watchRecord("workspaces-changed", refresh);
    const off = host.watchStatus(s => {
      setRuntime(() => null);
      if (host.viaEasy && host.canNow("manage")) {
        void runtimeIdentity(host).then(id => {
          if (live && host.currentStatus() === s) setRuntime(() => id);
        }).catch(() => {});
      }
      if (s.link === "revoked" || s.link === "pairing") setLayout(() => null);
    });
    const release = retain(host);
    return () => { live = false; stop(); off(); release(); };
  });
  return { host, layout, runtime };
}
