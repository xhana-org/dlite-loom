import { createSessionIndex } from "./sessionIndex";
import { activeHost, watchRecord } from "../../services/host";
import { createContext, createEffect, createMemo, createSignal, onSettled, useContext } from "solid-js";
import { chatRoles, type Activity, type ChatRole } from "../../services/agents";
import { agentLabel, STANDALONE } from "./agentLabels";
import { registry } from "./agentRegistry";
import { isSystemNode, systemShown } from "./systemNodes";

const DRAFT_PREFIX = "loom.draft." + activeHost.id + ".";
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
  const { identities, sync:syncTabs } = createSessionIndex(activeHost, activity);
  function sync(ids:string[]) {
    if (!syncTabs(ids)) return;
    pruneReloadDrafts(ids);
    setDrafts(old => new Map(ids.map(id => [id, old.get(id) ?? {}])));
  }
  onSettled(() => watchRecord("presets-changed", () => bump(n => n + 1)));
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
    const member = identity.membership ?? identity.seat;
    return located(id, agentLabel(member?.role ?? STANDALONE, member?.address, showEmoji));
  }
  function located(id: string, text: string) {
    const identity = identities().get(id);
    if (!identity) return text;
    const { seat, membership, execution } = identity;
    if (!membership || membership.owner.id === execution.runtime.id) return text;
    const host = seat ? execution.runtime : membership.owner;
    const location = identity.agent === null ? "오프라인" : seat ? "실행" : "그룹";
    return `${location} ${host.platform}@${host.id.slice(0, 8)} · ${text}`;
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
    pick: (id: string, role: string) => setDrafts(old => new Map(old).set(id, { ...old.get(id), role })),
    pickAgent: (id: string, agent: string) => setDrafts(old => {
      const draft = old.get(id);
      return draft ? new Map(old).set(id, { ...draft, agent }) : old;
    }),
    provider: (id: string) => identities().get(id)?.agent ?? drafts().get(id)?.agent,
    title: (id: string) => {
      const text = identities().get(id)?.title;
      return text && located(id, text);
    },
  };
}
