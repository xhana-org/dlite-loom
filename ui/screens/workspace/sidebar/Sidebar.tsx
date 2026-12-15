import { can } from "../../../services/host";
import { createSignal, For, Show } from "solid-js";
import { pickWorkspaceFolder } from "../FolderPicker";
import type { Layout, WorkspaceEntry } from "../../../services/workspaces";
import { openMenu } from "../interactions/contextMenu";
import { buildSidebarMenu, buildTabMenu, buildWorkspaceMenu, type SidebarMenuHandlers } from "../interactions/menus";
import * as ops from "../state/workspaces";
import * as css from "./Sidebar.css";

import Chevron from "@lucide/solid/icons/chevron-right";
import Plus from "@lucide/solid/icons/plus";
import SquareTerminal from "@lucide/solid/icons/square-terminal";
import Bot from "@lucide/solid/icons/bot";
import Cross from "@lucide/solid/icons/x";

const newId = ops.newId;

const ACTIVITY_LABEL:Record<ops.TabActivity,string> = { busy:"작업 중", choice:"선택을 기다림", done:"새 출력" };
function Dot(props:{state:ops.TabActivity|undefined}) {
  return <Show when={props.state}>{state =>
    <span class={css.dot} data-state={state()} role="img" aria-label={ACTIVITY_LABEL[state()]} data-tip={ACTIVITY_LABEL[state()]}/>}
  </Show>;
}

/** Workspaces (a working folder each) with their terminals and workers. A tab is one shell. */
export function Sidebar(props:{
  layout:Layout;
  change:(op:(layout:Layout)=>Layout)=>void;
  /** Shows a tab's terminal (switches to the session screen). */
  openTab:(tab:string)=>void;
  /** Activity dots by tab id. */
  activity:Record<string, ops.TabActivity>;
  setError:(text:string)=>void;
}) {
  // Inline rename target: a workspace or tab id.
  const [editing,setEditingShown] = createSignal<string|null>(null);
  // The same target outside signals: Enter and the blur that follows must not both commit (SUI 1.1).
  let renaming:string|null = null;
  const setEditing = (id:string|null) => { renaming = id; setEditingShown(() => id); };
  async function pick() {
    try { return await pickWorkspaceFolder(); }
    catch { props.setError("폴더를 고르지 못했습니다."); return null; }
  }
  const handlers:SidebarMenuHandlers = {
    async addWorkspace(withFolder) {
      const folder = withFolder ? await pick() : null;
      if(withFolder && !folder)return;
      const tab = newId();
      props.change(l => ops.addWorkspace(l, newId(), tab, folder && { path:folder[0], name:folder[1] }));
      props.openTab(tab);
    },
    addTab(workspace) {
      const tab = newId();
      props.change(l => ops.addTab(l, workspace, tab));
      props.openTab(tab);
    },
    rename:id => setEditing(id),
    async chooseFolder(workspace) {
      const folder = await pick();
      if(folder)props.change(l => ops.setFolder(l, workspace, folder[0]));
    },
    clearFolder:workspace => props.change(l => ops.setFolder(l, workspace, null)),
    toggle:workspace => props.change(l => ops.toggleCollapsed(l, workspace)),
    closeWorkspace:workspace => props.change(l => ops.closeWorkspace(l, workspace)),
    closeTab:tab => props.change(l => ops.closeTab(l, tab)),
    closeOtherTabs:tab => props.change(l => ops.closeOtherTabs(l, tab)),
  };
  function commit(id:string, value:string) {
    if(renaming !== id)return;
    setEditing(null);
    props.change(l => ops.rename(l, id, value));
  }
  /** A name that renames on double-click; a plain click bubbles to its row. */
  function Name(p:{id:string; name:string; class:string; title?:string; current?:boolean}) {
    return <Show when={editing() === p.id} fallback={
      <button class={p.class} aria-current={p.current ? "true" : undefined} data-tip={p.title} onDblClick={() => can("manage") && setEditing(p.id)}>{p.name}</button>
    }>
      <input class={css.rename} value={p.name} aria-label="이름" maxlength={48}
        ref={el => requestAnimationFrame(() => { el.focus(); el.select(); })}
        onKeyDown={e => {
          e.stopPropagation();
          if(e.key === "Enter" && !e.isComposing)commit(p.id, e.currentTarget.value);
          if(e.key === "Escape")setEditing(null);
        }}
        onBlur={e => commit(p.id, e.currentTarget.value)}/>
    </Show>;
  }
  function workspaceMenu(e:MouseEvent, w:WorkspaceEntry) {
    e.stopPropagation();
    if (!can("manage")) return;
    const entries = buildWorkspaceMenu({
      id:w.id, hasFolder:!!w.folder, collapsed:w.collapsed, canAddTab:w.tabs.length < ops.MAX_TABS,
      onlyOne:props.layout.workspaces.length === 1, tabs:w.tabs.length, handlers,
    });
    if(openMenu(e.clientX, e.clientY, entries))e.preventDefault();
  }
  function tabMenu(e:MouseEvent, w:WorkspaceEntry, tab:string) {
    if (!can("manage")) return;
    e.stopPropagation();
    if(openMenu(e.clientX, e.clientY, buildTabMenu({ id:tab, hasOthers:w.tabs.length > 1, handlers })))e.preventDefault();
  }
  function emptyMenu(e:MouseEvent) {
    if (!can("manage")) return;
    const canAdd = props.layout.workspaces.length < ops.MAX_WORKSPACES;
    if(openMenu(e.clientX, e.clientY, buildSidebarMenu({ canAdd, handlers })))e.preventDefault();
  }
  return <aside id="workspace-list" class={css.sidebar} data-appearance="" aria-label="워크스페이스" onContextMenu={emptyMenu}>
    <header class={css.title}>
      <span>워크스페이스</span>
      <button class={css.icon} data-tip="폴더로 새 워크스페이스" aria-label="새 워크스페이스"
        disabled={!can("manage") || props.layout.workspaces.length >= ops.MAX_WORKSPACES}
        onClick={() => void handlers.addWorkspace(true)}><Plus/></button>
    </header>
    <ul class={css.list}>
      <For each={props.layout.workspaces} keyed={w => w.id}>{w =>
        <li class={css.workspace} data-active={w().id === props.layout.active ? "" : undefined}>
          <div class={css.head} onContextMenu={e => workspaceMenu(e, w())}
            onClick={() => { if(editing() !== w().id)props.change(l => ops.selectWorkspace(l, w().id)); }}>
            <button class={css.fold} aria-expanded={w().collapsed ? "false" : "true"} aria-label={w().collapsed ? "탭 펼치기" : "탭 접기"}
              onClick={e => { e.stopPropagation(); handlers.toggle(w().id); }}><Chevron/></button>
            <Name id={w().id} name={w().name} class={css.name} title={w().folder ?? "홈 폴더"}/>
            <span class={css.tail}>
              <span class={css.count}>
                <Show when={w().collapsed}><Dot state={ops.strongest(w().tabs.map(t => props.activity[t.id]))}/></Show>
                {w().tabs.length || ""}
              </span>
              <button class={css.icon} data-tip="새 터미널" aria-label="새 터미널" disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
                onClick={e => { e.stopPropagation(); handlers.addTab(w().id); }}><Plus/></button>
            </span>
          </div>
          <Show when={!w().collapsed && w().tabs.length}>
            <ul class={css.chips} aria-label={w().name + " 터미널"}>
              <For each={ops.visibleTabs(w().tabs)} keyed={row => row.tab.id}>{row => {
                const t = () => row().tab;
                const children = () => row().children;
                const shown = () => w().id === props.layout.active && w().active === t().id;
                const foldedActive = () => t().folded && children().some(child => child.id === w().active);
                return <li class={css.chip} data-worker={t().parent ? "" : undefined}
                  data-shown={shown() ? "" : undefined}
                  data-branch={foldedActive() && w().id === props.layout.active ? "" : undefined}
                  onContextMenu={e => tabMenu(e, w(), t().id)}
                  onClick={() => { if(editing() !== t().id)props.openTab(t().id); }}
                  onMouseDown={e => { if(e.button === 1)e.preventDefault(); }}
                  onMouseUp={e => { if(can("manage") && e.button === 1){ e.preventDefault(); handlers.closeTab(t().id); } }}>
                  <Show when={children().length} fallback={
                    <span class={css.glyph}><Show when={t().parent} fallback={<SquareTerminal/>}><Bot/></Show></span>
                  }>
                    <button class={css.fold} aria-expanded={t().folded ? "false" : "true"}
                      aria-label={t().name + (t().folded ? " 워커 펼치기" : " 워커 접기")}
                      data-tip={`워커 ${children().length}개 ${t().folded ? "펼치기" : "접기"}`}
                      onClick={e => { e.stopPropagation(); props.change(l => ops.toggleWorkers(l,t().id)); }}><Chevron/></button>
                  </Show>
                  <Name id={t().id} name={t().name} class={css.chipName} title={t().name} current={shown()}/>
                  <Dot state={t().folded ? ops.strongest([props.activity[t().id], ...children().map(child => props.activity[child.id])]) : props.activity[t().id]}/>
                  <Show when={!t().parent}>
                    <button class={css.icon} aria-label={t().name + "에 워커 추가"} data-tip="하위 워커 터미널 추가"
                      disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
                      onClick={e => {
                        e.stopPropagation();
                        const id = newId();
                        props.change(l => ops.addTab(l,w().id,id,t().id));
                        props.openTab(id);
                      }}><Plus/></button>
                  </Show>
                  <button disabled={!can("manage")} class={css.close} aria-label={t().name + " 닫기"} data-tip={children().length ? "터미널만 닫기 · 워커 유지" : "터미널 닫기(셸 종료)"}
                    onClick={e => { e.stopPropagation(); handlers.closeTab(t().id); }}><Cross/></button>
                </li>;
              }}</For>
            </ul>
          </Show>
        </li>}
      </For>
    </ul>
  </aside>;
}
