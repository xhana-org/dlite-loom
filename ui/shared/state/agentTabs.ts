import { createContext, createEffect, createMemo, createSignal, onSettled, useContext } from "solid-js";
import { agentActivities, agentIdentities, chatRoles, onAgentChanged, onAgentIdentityChanged, type Activity, type ChatRole, type OptionValue, type SessionIdentity } from "../../services/agents";
import { watchRecord, watchStatus } from "../../services/host";
import { agentLabel, STANDALONE } from "./agentLabels";

const LAST_PICK_KEY = "loom.lastAgentPick";
type SavedPick = { agent?: string; role?: string; picks?: Record<string, Record<string, OptionValue>> };
function readLastPick(): SavedPick {
  try {
    return JSON.parse(localStorage.getItem(LAST_PICK_KEY) || "{}") ?? {};
  } catch {
    return {};
  }
}

export const AgentTabs = createContext<ReturnType<typeof createAgentTabs>>();
export const useAgentTabs = () => useContext(AgentTabs);

/** Tab identity is independent of the conversation reader and survives switching screens. Every agent tab's
 * activity goes to `activity`, opened or not, as its session publishes and when the tab is first seen. */
export function createAgentTabs(preset: () => string, activity: (tab: string, now: Activity) => void) {
  const saved = readLastPick();
  let lastAgent = typeof saved.agent === "string" ? saved.agent : "";
  let lastRole = typeof saved.role === "string" ? saved.role : STANDALONE;
  const picks = new Map(Object.entries(saved.picks ?? {}));
  const [drafts, setDrafts] = createSignal(new Map<string, { role: string; agent?: string }>());
  const [identities, setIdentities] = createSignal(new Map<string, SessionIdentity>());
  const [catalog, setCatalog] = createSignal(new Map<string, ChatRole[]>());
  const [revision, bump] = createSignal(0);
  const presets = createMemo<Set<string>>(previous => {
    const keys = new Set([preset()]);
    for (const { seat } of identities().values()) if (seat) keys.add(seat.preset);
    return previous && previous.size === keys.size && [...keys].every(key => previous.has(key)) ? previous : keys;
  });
  createEffect(() => [presets(), revision()] as const, ([keys]) => {
    let live = true;
    setCatalog(old => new Map([...old].filter(([key]) => keys.has(key))));
    for (const key of keys) {
      void chatRoles(key).then(rows => {
        if (live) setCatalog(old => new Map(old).set(key, rows.filter(r => r.key !== STANDALONE)));
      }, () => {});
    }
    return () => { live = false; };
  });

  let tabs = new Set<string>();
  const readers = new Map<string, () => void>();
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
        const [result, activities] = await Promise.all([agentIdentities(batch).catch(() => null), agentActivities(batch).catch(() => null)]);
        if (disposed) continue;
        for (const [id, now] of Object.entries(activities ?? {})) if (tabs.has(id)) activity(id, now);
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
    setDrafts(old => new Map(ids.map(id => [id, old.get(id) ?? { role: lastRole }])));
    void read(added);
  }

  onSettled(() => {
    const stopRoles = watchRecord("presets-changed", () => bump(n => n + 1));
    let link = "";
    const stopLink = watchStatus(s => {
      const reconnect = link && link !== "open" && s.link === "open";
      link = s.link;
      if (reconnect) {
        void read(tabs);
        for (const refresh of readers.values()) refresh();
      }
    });
    const stopChanged = onAgentChanged(({ tab, activity: now }) => {
      readers.get(tab)?.();
      if (tabs.has(tab)) activity(tab, now);
    });
    const stopIdentity = onAgentIdentityChanged(id => void read([id]));
    return () => {
      disposed = true;
      stopRoles();
      stopLink();
      void stopChanged.then(stop => stop(), () => {});
      void stopIdentity.then(stop => stop(), () => {});
    };
  });

  const roles = () => catalog().get(preset()) ?? [];
  function role(id: string) {
    const key = drafts().get(id)?.role ?? lastRole;
    const rows = catalog().get(preset());
    return rows && !rows.some(row => row.key === key) ? STANDALONE : key;
  }
  function label(id: string, { showEmoji = true } = {}) {
    const identity = identities().get(id);
    if (!identity) return agentLabel(role(id));
    const { seat } = identity;
    return agentLabel(seat?.role ?? STANDALONE, seat?.address, showEmoji);
  }
  return {
    roles, role, label,
    sync,
    subscribe(id: string, refresh: () => void) {
      readers.set(id, refresh);
      return () => { readers.delete(id); };
    },
    pick: (id: string, role: string) => setDrafts(old => new Map(old).set(id, { ...old.get(id), role })),
    pickAgent: (id: string, agent: string) => setDrafts(old => {
      const draft = old.get(id);
      return draft ? new Map(old).set(id, { ...draft, agent }) : old;
    }),
    provider: (id: string) => identities().get(id)?.agent ?? drafts().get(id)?.agent,
    title: (id: string) => identities().get(id)?.title,
    lastAgent: () => lastAgent,
    lastPicks: () => ({ ...picks.get(lastAgent) }),
    started(id: string, agent: string, key: string, options: Record<string, OptionValue>) {
      lastAgent = agent;
      lastRole = key;
      picks.set(agent, options);
      try {
        localStorage.setItem(LAST_PICK_KEY, JSON.stringify({ agent, role: key, picks: Object.fromEntries(picks) }));
      } catch {}
      void read([id]);
    },
  };
}
