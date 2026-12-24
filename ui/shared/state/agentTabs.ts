import { createContext, createEffect, createMemo, createSignal, onSettled, useContext } from "solid-js";
import { agentActivities, agentIdentities, chatRoles, onAgentChanged, onAgentIdentityChanged, type Activity, type ChatRole, type SessionIdentity } from "../../services/agents";
import { watchRecord, watchStatus } from "../../services/host";
import { agentLabel, STANDALONE } from "./agentLabels";
import { registry } from "./agentRegistry";
import { isSystemNode, systemShown } from "./systemNodes";

const DRAFT_PREFIX = "loom.draft.";
export const reloadDraftKey = (id: string) => DRAFT_PREFIX + id;

/** A host reload can leave drafts for tabs removed on another device. */
export function pruneReloadDrafts(ids: string[]) {
  const kept = new Set(ids);
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(DRAFT_PREFIX) && !kept.has(key.slice(DRAFT_PREFIX.length))) sessionStorage.removeItem(key);
    }
  } catch { /* Browser storage is optional. */ }
}

export const AgentTabs = createContext<ReturnType<typeof createAgentTabs>>();
export const useAgentTabs = () => useContext(AgentTabs);

/** Tab identity is independent of the conversation reader and survives switching screens. Every agent tab's
 * activity goes to `activity`, opened or not, as its session publishes and when the tab is first seen. */
/** `presetOf`: the preset a tab's session follows once it starts. */
export function createAgentTabs(presetOf: (tab: string) => string, activity: (tab: string, now: Activity) => void) {
  const [drafts, setDrafts] = createSignal(new Map<string, { role?: string; agent?: string }>());
  const [identities, setIdentities] = createSignal(new Map<string, SessionIdentity>());
  const [catalog, setCatalog] = createSignal(new Map<string, ChatRole[]>());
  const [revision, bump] = createSignal(0);
  const presets = createMemo<Set<string>>(previous => {
    const keys = new Set([...drafts().keys()].map(presetOf));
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
    if (tabs.size + added.length > ids.length) pruneReloadDrafts(ids);
    tabs = new Set(ids);
    for (const id of pending) if (!tabs.has(id)) pending.delete(id);
    known = new Map([...known].filter(([id]) => tabs.has(id)));
    setIdentities(() => known);
    setDrafts(old => new Map(ids.map(id => [id, old.get(id) ?? {}])));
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

  /** The roles a new session can take; the system one only while this device shows them. */
  const roles = (id: string) => (catalog().get(presetOf(id)) ?? []).filter(row => systemShown() || !isSystemNode(row.key));
  /** The role a new session takes: as picked, else the one last started with. None before the user's first start, or
   * when its preset has no such role: theirs to pick. */
  function role(id: string): string | undefined {
    const key = drafts().get(id)?.role ?? registry()?.last_used.role ?? undefined;
    return key === STANDALONE || !catalog().has(presetOf(id)) || roles(id).some(row => row.key === key) ? key : undefined;
  }
  function label(id: string, { showEmoji = true } = {}) {
    const identity = identities().get(id);
    if (!identity) return agentLabel(role(id));
    const { seat } = identity;
    return agentLabel(seat?.role ?? STANDALONE, seat?.address, showEmoji);
  }
  /** The path of the role the session in tab `id` has, or will once it starts; none for one that stands alone or has none picked yet. */
  function roleOf(id: string): string | undefined {
    const identity = identities().get(id);
    const key = identity ? identity.seat?.role : role(id);
    return key === STANDALONE ? undefined : key;
  }
  return {
    roles, role, roleOf, label,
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
  };
}
