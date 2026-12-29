import { createContext, createSignal, onSettled, useContext } from "solid-js";
import { activeHost } from "../../services/host";
import {
  onTerminalIdentityChanged,
  terminalIdentities,
  type TerminalIdentity,
} from "../../services/terminal";

export const TerminalTabs = createContext<ReturnType<typeof createTerminalTabs>>();
export const useTerminalTabs = () => useContext(TerminalTabs);

/** Running terminal metadata (shell name and last entered command) by tab id, synced across devices. */
export function createTerminalTabs() {
  const [identities, setIdentities] = createSignal(new Map<string, TerminalIdentity>());
  let tabs = new Set<string>();
  let known = new Map<string, TerminalIdentity>();
  const pending = new Set<string>();
  let busy = false;
  let disposed = false;

  async function read(ids: Iterable<string>) {
    for (const id of ids) if (tabs.has(id)) pending.add(id);
    if (busy || !pending.size) return;
    busy = true;
    try {
      while (pending.size && !disposed) {
        const batch = [...pending];
        pending.clear();
        const result = await terminalIdentities(batch).catch(() => null);
        if (disposed || !result) continue;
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
  }

  onSettled(() => {
    let link = "";
    const stopLink = activeHost.watchStatus(s => {
      const reconnect = link && link !== "open" && s.link === "open";
      link = s.link;
      if (reconnect) void read(tabs);
    });
    const stopChanged = onTerminalIdentityChanged(id => { void read([id]); });
    return () => {
      disposed = true;
      stopLink();
      void stopChanged.then(stop => stop(), () => {});
    };
  });

  return {
    sync,
    title: (id: string) => identities().get(id)?.last_command || undefined,
    shell: (id: string) => identities().get(id)?.shell || undefined,
  };
}
