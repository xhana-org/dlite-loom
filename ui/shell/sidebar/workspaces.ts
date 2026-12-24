import type { Layout, Tab, TabKind, WorkspaceEntry } from "../../services/workspaces";

// 사이드바 편집 — 레이아웃을 받아 새 레이아웃을 돌려주는 순수 함수들. 저장할 때 백엔드
// (modules/workspace Layout::normalized)가 같은 한도와 id 규칙으로 다시 정리한다.

/** modules/workspace의 MAX_WORKSPACES·MAX_TABS와 같은 값 — 넘는 추가는 버튼에서 막는다. */
export const MAX_WORKSPACES = 64;
export const MAX_TABS = 16;

/** A plain, short id (modules/workspace accepts letters, digits, '-' and '_' up to 64). */
export const newId = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);

export type Picked = { workspace:WorkspaceEntry; tab:Tab|null };

/** 지금 보이는 워크스페이스와 그 탭. */
export function current(layout:Layout): Picked|null {
  const workspace = layout.workspaces.find(w => w.id === layout.active) ?? layout.workspaces[0];
  if(!workspace)return null;
  return { workspace, tab:workspace.tabs.find(t => t.id === workspace.active) ?? null };
}

/** 탭이 실행하는 것 — kind가 없으면 에이전트. */
export const kindOf = (tab:Tab|undefined):TabKind => tab?.kind ?? "agent";

/** 레이아웃에서 탭 id로 찾은 탭. */
export function tabOf(layout:Layout, id:string) {
  return layout.workspaces.flatMap(w => w.tabs).find(t => t.id === id);
}

/** 탭 id가 든 워크스페이스. */
export function ownerOf(layout:Layout, tab:string) {
  return layout.workspaces.find(w => w.tabs.some(t => t.id === tab));
}

function edit(layout:Layout, id:string, change:(w:WorkspaceEntry)=>WorkspaceEntry): Layout {
  return { ...layout, workspaces:layout.workspaces.map(w => w.id === id ? change(w) : w) };
}

export const workspaceName = (workspace:WorkspaceEntry) => workspace.name || "홈 폴더";
export const terminalName = (tab:Tab) => tab.number ? `터미널 ${tab.number}` : "터미널";

/** 다른 터미널과 겹치지 않는 가장 작은 번호. 1이면 번호를 두지 않는다. */
function terminalNumber(tabs:Tab[]) {
  const taken = new Set(tabs.filter(t => kindOf(t) === "terminal").map(t => t.number ?? 1));
  let n = 1;
  while(taken.has(n)) n++;
  return n > 1 ? { number:n } : {};
}

export function addWorkspace(layout:Layout, id:string, tab:string, folder:{path:string; name:string}|null): Layout {
  if(layout.workspaces.length >= MAX_WORKSPACES)return layout;
  const workspace:WorkspaceEntry = {
    id, name:folder?.name ?? "", folder:folder?.path ?? null, collapsed:false,
    tabs:[{ id:tab, kind:"agent" }], active:tab,
  };
  return { ...layout, workspaces:[...layout.workspaces, workspace], active:id };
}

/** 새 탭: 에이전트(기본), 터미널, 또는 에이전트 탭 아래의 워커 에이전트. 터미널에는 워커가 붙지 않는다. */
export function addTab(layout:Layout, workspace:string, id:string, parent?:string, kind:TabKind = "agent"): Layout {
  const owner = layout.workspaces.find(w => w.id === workspace);
  if(!owner || owner.tabs.length >= MAX_TABS)return layout;
  if(parent && (kind !== "agent" || !owner.tabs.some(t => t.id === parent && !t.parent && kindOf(t) === "agent")))return layout;
  const tabs = owner.tabs.map(t => t.id === parent ? {...t, folded:false} : t);
  if(parent) {
    const last = tabs.reduce((at,t,i) => t.id === parent || t.parent === parent ? i : at, -1);
    tabs.splice(last + 1, 0, {id, kind, parent});
  } else tabs.push({id, kind, ...kind === "terminal" ? terminalNumber(owner.tabs) : {}});
  return { ...edit(layout, workspace, w => ({ ...w, collapsed:false, tabs, active:id })), active:workspace };
}

export function toggleWorkers(layout:Layout, parent:string):Layout {
  const owner = ownerOf(layout,parent);
  if(!owner?.tabs.some(t => t.parent === parent))return layout;
  return edit(layout,owner.id,w => ({...w, tabs:w.tabs.map(t => t.id === parent ? {...t,folded:!t.folded} : t)}));
}

export function visibleTabs(tabs:Tab[]) {
  return tabs.filter(t => !t.parent).flatMap(root => {
    const children = tabs.filter(t => t.parent === root.id);
    return [{tab:root,children}, ...root.folded ? [] : children.map(tab => ({tab,children:[] as Tab[]}))];
  });
}

export function selectWorkspace(layout:Layout, workspace:string): Layout {
  return layout.workspaces.some(w => w.id === workspace) ? { ...layout, active:workspace } : layout;
}

export function selectTab(layout:Layout, tab:string): Layout {
  const owner = ownerOf(layout, tab);
  return owner ? { ...edit(layout, owner.id, w => ({ ...w, active:tab })), active:owner.id } : layout;
}

/** 닫힌 탭(에이전트면 하위 워커 포함)을 제거하고, 활성 탭이 닫혔으면 다음(없으면 이전) 탭을 보인다. */
export function closeTab(layout:Layout, tab:string): Layout {
  const owner = ownerOf(layout, tab);
  if(!owner)return layout;
  return edit(layout, owner.id, w => {
    const at = w.tabs.findIndex(t => t.id === tab);
    const tabs = w.tabs.filter(t => t.id !== tab && t.parent !== tab);
    const active = w.active !== null && !tabs.some(t => t.id === w.active)
      ? (tabs[at] ?? tabs[at-1] ?? null)?.id ?? null
      : w.active;
    const parent = tabs.find(t => t.id === active)?.parent;
    return { ...w, tabs:tabs.map(t => t.id === parent ? {...t,folded:false} : t), active };
  });
}

/** 마지막 워크스페이스는 닫지 않는다 — 사이드바가 비지 않게. */
export function closeWorkspace(layout:Layout, workspace:string): Layout {
  const at = layout.workspaces.findIndex(w => w.id === workspace);
  if(at < 0 || layout.workspaces.length === 1)return layout;
  const workspaces = layout.workspaces.filter(w => w.id !== workspace);
  const active = layout.active === workspace ? (workspaces[at] ?? workspaces[at-1])!.id : layout.active;
  return { ...layout, workspaces, active };
}

export function toggleCollapsed(layout:Layout, workspace:string): Layout {
  return edit(layout, workspace, w => ({ ...w, collapsed:!w.collapsed }));
}

/** 워크스페이스 순서를 바꾼다. */
export function moveWorkspace(layout:Layout, id:string, toIndex:number): Layout {
  const from = layout.workspaces.findIndex(w => w.id === id);
  if(from < 0)return layout;
  const to = Math.max(0, Math.min(layout.workspaces.length - 1, toIndex));
  if(from === to)return layout;
  const workspaces = [...layout.workspaces];
  const [picked] = workspaces.splice(from, 1);
  workspaces.splice(to, 0, picked!);
  return { ...layout, workspaces };
}

/** 탭 순서를 바꾼다. 터미널/에이전트(루트)는 같은 워크스페이스 내 루트끼리, 워커는 같은 부모의 워커끼리만 이동한다. */
export function moveTab(layout:Layout, tabId:string, toIndex:number): Layout {
  const owner = ownerOf(layout, tabId);
  if(!owner)return layout;
  const target = owner.tabs.find(t => t.id === tabId);
  if(!target)return layout;

  if(target.parent) {
    const parentId = target.parent;
    const siblings = owner.tabs.filter(t => t.parent === parentId);
    const from = siblings.findIndex(t => t.id === tabId);
    const to = Math.max(0, Math.min(siblings.length - 1, toIndex));
    if(from < 0 || from === to)return layout;
    const nextSiblings = [...siblings];
    const [picked] = nextSiblings.splice(from, 1);
    nextSiblings.splice(to, 0, picked!);
    let cursor = 0;
    const tabs = owner.tabs.map(t => t.parent === parentId ? nextSiblings[cursor++]! : t);
    return edit(layout, owner.id, w => ({ ...w, tabs }));
  }

  const roots = owner.tabs.filter(t => !t.parent);
  const from = roots.findIndex(t => t.id === tabId);
  const to = Math.max(0, Math.min(roots.length - 1, toIndex));
  if(from < 0 || from === to)return layout;
  const nextRoots = [...roots];
  const [picked] = nextRoots.splice(from, 1);
  nextRoots.splice(to, 0, picked!);
  const tabs = nextRoots.flatMap(root => [root, ...owner.tabs.filter(t => t.parent === root.id)]);
  return edit(layout, owner.id, w => ({ ...w, tabs }));
}

/** 폴더는 그 뒤에 여는 탭의 셸부터 적용된다(이미 열린 셸은 그대로). */
export function setFolder(layout:Layout, workspace:string, folder:string|null): Layout {
  return edit(layout, workspace, w => ({ ...w, folder }));
}

/** 이번 실행에서 닫혀 세션을 끝내야 하는 탭 — 이전 레이아웃에만 있는 탭 id. */
export function removedTabs(before:Layout, after:Layout): string[] {
  const kept = new Set(after.workspaces.flatMap(w => w.tabs.map(t => t.id)));
  return before.workspaces.flatMap(w => w.tabs.map(t => t.id)).filter(id => !kept.has(id));
}

/** Reapply a confirmed close over intervening edits only if it still removes the same tabs. */
export function planClose(edit: (layout: Layout) => Layout, ids: string[], deleteSessions: boolean) {
  function apply(layout: Layout) {
    const next = edit(layout);
    const removed = removedTabs(layout, next);
    return removed.length === ids.length && removed.every(id => ids.includes(id)) ? next : null;
  }
  return { ids, deleteSessions, apply };
}

/** 탭 표시 점: 에이전트가 일하는 중, 허가를 묻는 중, 안 보는 사이에 끝남. */
export type TabActivity = "busy" | "choice" | "done";
/** 에이전트 세션이 알린 상태(busy/choice/null)로 탭의 점을 고른다. 안 보던 탭이 일을 마치면 done으로 남는다. */
export function nextActivity(before:TabActivity|undefined, reported:"busy"|"choice"|null, shown:boolean): TabActivity|undefined {
  if(reported)return reported;
  return before && before !== "done" && !shown ? "done" : shown ? undefined : before;
}
/** 접힌 워크스페이스에 보일 점 하나: 묻는 중 > 일하는 중 > 끝남. */
export function strongest(states:(TabActivity|undefined)[]): TabActivity|undefined {
  return (["choice", "busy", "done"] as const).find(s => states.includes(s));
}
