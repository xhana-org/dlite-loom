import type { Layout, Tab, WorkspaceEntry } from "../../../services/workspaces";

// 사이드바 편집 — 레이아웃을 받아 새 레이아웃을 돌려주는 순수 함수들. 저장할 때 백엔드
// (modules/workspace Layout::normalized)가 같은 한도와 id 규칙으로 다시 정리한다.

/** modules/workspace의 MAX_WORKSPACES·MAX_TABS와 같은 값 — 넘는 추가는 버튼에서 막는다. */
export const MAX_WORKSPACES = 32;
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

/** 탭 id가 든 워크스페이스. */
export function ownerOf(layout:Layout, tab:string) {
  return layout.workspaces.find(w => w.tabs.some(t => t.id === tab));
}

function edit(layout:Layout, id:string, change:(w:WorkspaceEntry)=>WorkspaceEntry): Layout {
  return { ...layout, workspaces:layout.workspaces.map(w => w.id === id ? change(w) : w) };
}

/** 같은 이름이 없도록 "터미널 N"의 가장 작은 N. */
function freshName(taken:string[], stem:string) {
  for(let n = 1; ; n++) if(!taken.includes(`${stem} ${n}`)) return `${stem} ${n}`;
}

export function addWorkspace(layout:Layout, id:string, tab:string, folder:{path:string; name:string}|null): Layout {
  if(layout.workspaces.length >= MAX_WORKSPACES)return layout;
  const name = folder?.name || freshName(layout.workspaces.map(w => w.name), "작업");
  const workspace:WorkspaceEntry = {
    id, name, folder:folder?.path ?? null, collapsed:false,
    tabs:[{ id:tab, name:"터미널 1" }], active:tab,
  };
  return { workspaces:[...layout.workspaces, workspace], active:id };
}

export function addTab(layout:Layout, workspace:string, id:string, parent?:string): Layout {
  const owner = layout.workspaces.find(w => w.id === workspace);
  if(!owner || owner.tabs.length >= MAX_TABS)return layout;
  if(parent && !owner.tabs.some(t => t.id === parent && !t.parent))return layout;
  const name = freshName(owner.tabs.map(t => t.name), parent ? "워커" : "터미널");
  const tabs = owner.tabs.map(t => t.id === parent ? {...t, folded:false} : t);
  if(parent) {
    const last = tabs.reduce((at,t,i) => t.id === parent || t.parent === parent ? i : at, -1);
    tabs.splice(last + 1, 0, {id, name, parent});
  } else tabs.push({id, name});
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

/** 닫힌 탭 자리의 다음 탭(없으면 이전 탭)을 보인다. */
export function closeTab(layout:Layout, tab:string): Layout {
  const owner = ownerOf(layout, tab);
  if(!owner)return layout;
  return edit(layout, owner.id, w => {
    const at = w.tabs.findIndex(t => t.id === tab);
    const tabs = w.tabs.filter(t => t.id !== tab).map(t => t.parent === tab ? {id:t.id,name:t.name} : t);
    const active = w.active === tab ? (tabs[at] ?? tabs[at-1] ?? null)?.id ?? null : w.active;
    const parent = tabs.find(t => t.id === active)?.parent;
    return { ...w, tabs:tabs.map(t => t.id === parent ? {...t,folded:false} : t), active };
  });
}

export function closeOtherTabs(layout:Layout, tab:string): Layout {
  const owner = ownerOf(layout, tab);
  if(!owner)return layout;
  return edit(layout, owner.id, w => ({ ...w, tabs:w.tabs.filter(t => t.id === tab).map(({id,name}) => ({id,name})), active:tab }));
}

/** 마지막 워크스페이스는 닫지 않는다 — 사이드바가 비지 않게. */
export function closeWorkspace(layout:Layout, workspace:string): Layout {
  const at = layout.workspaces.findIndex(w => w.id === workspace);
  if(at < 0 || layout.workspaces.length === 1)return layout;
  const workspaces = layout.workspaces.filter(w => w.id !== workspace);
  const active = layout.active === workspace ? (workspaces[at] ?? workspaces[at-1])!.id : layout.active;
  return { workspaces, active };
}

/** 워크스페이스나 탭 이름. 빈 이름은 무시한다. */
export function rename(layout:Layout, id:string, name:string): Layout {
  const clean = name.replace(/\s+/g, " ").trim();
  if(!clean)return layout;
  return {
    ...layout,
    workspaces:layout.workspaces.map(w => w.id === id ? { ...w, name:clean }
      : w.tabs.some(t => t.id === id) ? { ...w, tabs:w.tabs.map(t => t.id === id ? { ...t, name:clean } : t) } : w),
  };
}

export function toggleCollapsed(layout:Layout, workspace:string): Layout {
  return edit(layout, workspace, w => ({ ...w, collapsed:!w.collapsed }));
}

/** 폴더는 그 뒤에 여는 탭의 셸부터 적용된다(이미 열린 셸은 그대로). */
export function setFolder(layout:Layout, workspace:string, folder:string|null): Layout {
  return edit(layout, workspace, w => ({ ...w, folder }));
}

/** 이번 실행에서 닫혀 셸을 끝내야 하는 탭 — 이전 레이아웃에만 있는 탭 id. */
export function removedTabs(before:Layout, after:Layout): string[] {
  const kept = new Set(after.workspaces.flatMap(w => w.tabs.map(t => t.id)));
  return before.workspaces.flatMap(w => w.tabs.map(t => t.id)).filter(id => !kept.has(id));
}

/** 탭 표시 점: 에이전트가 일하는 중, 선택을 묻는 중, 안 보는 사이에 끝남. */
export type TabActivity = "busy" | "choice" | "done";
/** 터미널이 알린 상태(busy/choice/null)로 탭의 점을 고른다. 안 보던 탭이 일을 마치면 done으로 남는다. */
export function nextActivity(before:TabActivity|undefined, reported:"busy"|"choice"|null, shown:boolean): TabActivity|undefined {
  if(reported)return reported;
  return before && before !== "done" && !shown ? "done" : shown ? undefined : before;
}
/** 접힌 워크스페이스에 보일 점 하나: 묻는 중 > 일하는 중 > 끝남. */
export function strongest(states:(TabActivity|undefined)[]): TabActivity|undefined {
  return (["choice", "busy", "done"] as const).find(s => states.includes(s));
}
