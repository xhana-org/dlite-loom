import { createSignal, onSettled } from "solid-js";
import { sessionSummaries, type Activity, type SessionIdentity } from "../../services/agents";
import type { Host } from "../../services/host";

/** One host's tab metadata. No conversation readers are required to follow activity. */
export function createSessionIndex(host:Host, activity:(tab:string, now:Activity)=>void) {
  const { agentActivities, agentIdentities, onActivityChanged, onAgentIdentityChanged } = sessionSummaries(host);
  const [identities, setIdentities] = createSignal(new Map<string, SessionIdentity>());
  let tabs = new Set<string>();
  // Events received during a snapshot read supersede that snapshot.
  const newer = new Set<string>();
  let known = new Map<string, SessionIdentity>();
  const pending = new Set<string>();
  let busy = false, disposed = false;
  async function read(ids: Iterable<string>) {
    for (const id of ids) if (tabs.has(id)) pending.add(id);
    if (busy) return;
    busy = true;
    try {
      while (pending.size && !disposed) {
        const batch = [...pending];
        pending.clear();
        newer.clear();
        const [result, activities] = await Promise.all([agentIdentities(batch).catch(() => null), agentActivities(batch).catch(() => null)]);
        if (disposed) continue;
        for (const [id, now] of Object.entries(activities ?? {})) if (tabs.has(id) && !newer.has(id)) activity(id, now);
        if (!result) continue;
        const next = new Map(known);
        for (const id of batch) {
          if (!tabs.has(id)) continue;
          if (Object.hasOwn(result, id)) next.set(id, result[id]!);
          else next.delete(id);
        }
        known = next;
        setIdentities(() => next);
      }
    } finally {
      busy = false;
    }
  }

  function sync(ids: string[]) {
    const added = ids.filter(id => !tabs.has(id));
    if (!added.length && tabs.size === ids.length) return;

    tabs = new Set(ids);
    for (const id of pending) if (!tabs.has(id)) pending.delete(id);
    known = new Map([...known].filter(([id]) => tabs.has(id)));
    setIdentities(() => known);

    void read(added);
    return true;
  }

  onSettled(() => {
    let link = "";
    const stopLink = host.watchStatus(s => {
      const reconnect = link && link !== "open" && s.link === "open";
      link = s.link;
      if (reconnect) {
        void read(tabs);
      }
    });
    const stopChanged = onActivityChanged(({ tab, activity: now }) => {
      if (busy && tabs.has(tab)) newer.add(tab);
      if (tabs.has(tab)) activity(tab, now);
    });
    const stopIdentity = onAgentIdentityChanged(id => void read([id]));
    return () => {
      disposed = true;
      stopLink();
      void stopChanged.then(stop => stop(), () => {});
      void stopIdentity.then(stop => stop(), () => {});
    };
  });

  return { identities, sync };
}
