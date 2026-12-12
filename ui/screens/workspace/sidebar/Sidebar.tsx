import { createSignal, For, Show } from "solid-js";
import { pickWorkspaceFolder, type Layout, type WorkspaceEntry } from "../../../services/workspaces";
import { openMenu } from "../interactions/contextMenu";
import { buildSidebarMenu, buildTabMenu, buildWorkspaceMenu, type SidebarMenuHandlers } from "../interactions/menus";
import * as ops from "../state/workspaces";
import * as css from "./Sidebar.css";

const newId = ops.newId;

const glyph = { width:10, height:10, viewBox:"0 0 10 10", fill:"none", stroke:"currentColor", "stroke-width":1.5, "stroke-linecap":"round", "stroke-linejoin":"round", "aria-hidden":"true" } as const;
const Chevron = () => <svg {...glyph}><path d="M3.5 2 6.5 5 3.5 8"/></svg>;
const Plus = () => <svg {...glyph}><path d="M5 1.5v7M1.5 5h7"/></svg>;
const Cross = () => <svg {...glyph} width={8} height={8}><path d="M2 2l6 6M8 2 2 8"/></svg>;
const ACTIVITY_LABEL:Record<ops.TabActivity,string> = { busy:"작업 중", choice:"선택을 기다림", done:"새 출력" };
function Dot(props:{state:ops.TabActivity|undefined}) {
  return <Show when={props.state}>{state =>
    <span class={css.dot} data-state={state()} role="img" aria-label={ACTIVITY_LABEL[state()]} title={ACTIVITY_LABEL[state()]}/>}
  </Show>;
}

/** Workspaces (a working folder each) with their tabs as chips underneath. A tab is one shell. */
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
  /** A name that renames on double-click; a plain click bubbles to its row or chip. */
  function Name(p:{id:string; name:string; class:string; title?:string}) {
    return <Show when={editing() === p.id} fallback={
      <button class={p.class} title={p.title} onDblClick={() => setEditing(p.id)}>{p.name}</button>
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
    const entries = buildWorkspaceMenu({
      id:w.id, hasFolder:!!w.folder, collapsed:w.collapsed, canAddTab:w.tabs.length < ops.MAX_TABS,
      onlyOne:props.layout.workspaces.length === 1, tabs:w.tabs.length, handlers,
    });
    if(openMenu(e.clientX, e.clientY, entries))e.preventDefault();
  }
  function tabMenu(e:MouseEvent, w:WorkspaceEntry, tab:string) {
    e.stopPropagation();
    if(openMenu(e.clientX, e.clientY, buildTabMenu({ id:tab, hasOthers:w.tabs.length > 1, handlers })))e.preventDefault();
  }
  function emptyMenu(e:MouseEvent) {
    const canAdd = props.layout.workspaces.length < ops.MAX_WORKSPACES;
    if(openMenu(e.clientX, e.clientY, buildSidebarMenu({ canAdd, handlers })))e.preventDefault();
  }
  return <aside class={css.sidebar} aria-label="워크스페이스" onContextMenu={emptyMenu}>
    <header class={css.title}>
      <span>워크스페이스</span>
      <button class={css.icon} title="폴더로 새 워크스페이스" aria-label="새 워크스페이스"
        disabled={props.layout.workspaces.length >= ops.MAX_WORKSPACES}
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
              <button class={css.icon} title="새 탭" aria-label="새 탭" disabled={w().tabs.length >= ops.MAX_TABS}
                onClick={e => { e.stopPropagation(); handlers.addTab(w().id); }}><Plus/></button>
            </span>
          </div>
          <Show when={!w().collapsed && w().tabs.length}>
            <div class={css.chips} role="tablist" aria-label={w().name + " 탭"}>
              <For each={w().tabs} keyed={t => t.id}>{t =>
                <span class={css.chip} role="tab" aria-selected={w().active === t().id ? "true" : "false"}
                  data-shown={w().id === props.layout.active && w().active === t().id ? "" : undefined}
                  onContextMenu={e => tabMenu(e, w(), t().id)}
                  onClick={() => { if(editing() !== t().id)props.openTab(t().id); }}
                  onMouseDown={e => { if(e.button === 1)e.preventDefault(); }}
                  onMouseUp={e => { if(e.button === 1){ e.preventDefault(); handlers.closeTab(t().id); } }}>
                  <Dot state={props.activity[t().id]}/>
                  <Name id={t().id} name={t().name} class={css.chipName}/>
                  <button class={css.close} aria-label={t().name + " 닫기"} title="탭 닫기(셸 종료)"
                    onClick={e => { e.stopPropagation(); handlers.closeTab(t().id); }}><Cross/></button>
                </span>}
              </For>
            </div>
          </Show>
        </li>}
      </For>
    </ul>
  </aside>;
}
