import { can, watchRecord } from "../../services/host";
import { FolderPicker } from "./FolderPicker";
import { responsive } from "../../shared/tokens/responsive";
import { TitleBar, type Screen } from "./TitleBar";
import { Git } from "./git/Git";
import { StatusBar } from "./quota/StatusBar";
import { createDivider, Divider } from "./Divider";
import { Graph } from "./graph/Graph";
import { Scripts } from "./inspector/Scripts";
import { Inspector } from "./inspector/Inspector";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { ExportDialog } from "./exportDialog/ExportDialog";
import type { FileData } from "../../services/files";
import { importDocuments, watchDropZone } from "../../services/external";
import { loadLayout, saveLayout, type Layout } from "../../services/workspaces";
import { close as closeSession } from "../../services/terminal";
import * as tabs from "./state/workspaces";
import { Sidebar } from "./sidebar/Sidebar";
import { work as w } from "./state/workspaceStore";
import { Firewall } from "../../shared/components/Firewall";
import { FileBar } from "./FileBar";
import { Document } from "./document/Document";
import * as css from "./Workspace.css";

import { Terminal } from "./terminal/Terminal";
import { followDrawerDrag, type DrawerPull } from "./interactions/drawerPull";
import { ContextMenu } from "./contextMenu/ContextMenu";
import { Dialog } from "./dialog/Dialog";
import { openSettings } from "./settings/openSettings";
import { openRemote } from "./remote/openRemote";
import { offerInstall } from "./install/offerInstall";
import { setting, startSettings } from "./state/settings";

function Board(props:{edit:(id:string)=>void}) {
  const split = createDivider(true);
  return <div class={css.board}>
    <section class={css.graph}><Firewall label="그래프"><Graph edit={props.edit}/></Firewall></section>
    <Divider control={split}/>
    <aside class={css.side} inert={!!split.edge()} aria-label="속성 패널">
      <div class={css.sideScroll}>
        <Firewall label="속성"><Inspector collapse={split.collapse}/></Firewall>
      </div>
    </aside>
  </div>;
}

/** Shown when workspaces.json cannot be read; nothing is saved then (the host owns the real starter). */
const PREVIEW_LAYOUT: Layout = {
  workspaces:[{ id:"w1", name:"작업 1", folder:null, collapsed:false, tabs:[{ id:"t1", name:"터미널 1" }], active:"t1" }],
  active:"w1",
};

import { Tooltip } from "./Tooltip";

export function Workspace() {
  const [snapshot, setSnapshot] = createSignal<FileData | null>(null);
  const [screen, setScreen] = createSignal<Screen>("session");
  const compact = window.matchMedia(responsive.compact);
  const [mobile,setMobile] = createSignal(compact.matches);
  const [drawer,setDrawer] = createSignal(false);
  const dismiss = () => setDrawer(() => false);
  // A finger holds the drawer, out of the chat page or back from the open drawer; `--pull` on the panes is how far, 0–1 of its width.
  const [pulling, setPulling] = createSignal(false);
  let panes!: HTMLDivElement;
  let drawerWidth = 0, pullStart = 0, pulled = 0;
  const pullDrawer: DrawerPull = {
    move(offset) {
      if (!pulling()) {
        drawerWidth = document.getElementById("workspace-list")?.offsetWidth || window.innerWidth;
        pullStart = drawer() ? 1 : 0;
        setPulling(() => true);
      }
      pulled = Math.min(1, Math.max(0, pullStart + offset / drawerWidth));
      panes.style.setProperty("--pull", String(pulled));
    },
    release(speed) {
      if (!pulling()) return;
      setPulling(() => false);
      setDrawer(() => speed > 0.3 || (speed > -0.3 && pulled > 0.5));
    },
  };
  // The closing drag starts on the shade or on blank drawer space; controls and rows with their own gestures keep the touch.
  let closeDrag: ReturnType<typeof followDrawerDrag> | undefined;
  function beginCloseDrag(e: TouchEvent) {
    closeDrag?.end(e);
    const blank = !(e.target as Element).closest("button,input,textarea,[data-gesture]");
    closeDrag = drawer() && mobile() && blank && e.touches.length === 1 ? followDrawerDrag(e, -1, pullDrawer) : undefined;
  }
  onSettled(() => {
    const resize = () => {
      setMobile(() => compact.matches);
      dismiss();
    };
    compact.addEventListener("change", resize);
    return () => compact.removeEventListener("change", resize);
  });
  // Sidebar layout. `latest` is the same value outside signals, so edits chain without reading back (SUI 1.1).
  const [layout, setLayout] = createSignal<Layout | null>(null);
  let latest: Layout | null = null;
  // Tabs whose terminal was shown in this run: restored tabs start their shell when first opened.
  const [opened, setOpened] = createSignal<string[]>([]);
  const picked = createMemo(() => { const l = layout(); return l ? tabs.current(l) : null; }, { name:"Workspace.picked" });
  const [connection,setConnection] = createSignal({tab:"",status:""});
  const shownTab = () => picked()?.tab?.id ?? null;
  // Sidebar dots by tab; `dots` is the same value outside signals (SUI 1.1).
  const [activity, setActivity] = createSignal<Record<string, tabs.TabActivity>>({});
  let dots: Record<string, tabs.TabActivity> = {};
  function setDots(next: Record<string, tabs.TabActivity>) { dots = next; setActivity(() => next); }
  function dot(tab: string, state: tabs.TabActivity | undefined) {
    if (dots[tab] === state) return;
    const next = { ...dots };
    if (state) next[tab] = state; else delete next[tab];
    setDots(next);
  }
  function report(tab: string, state: "busy" | "choice" | null) {
    const shown = screen() === "session" && tab === (latest && tabs.current(latest)?.tab?.id);
    dot(tab, tabs.nextActivity(dots[tab], state, shown));
  }
  let revision:number|undefined;
  let committed:Layout|null = null;
  let writing = false, reading = false, invalid = false;
  let queued:Layout|null = null;
  let disposed = false;
  function show(next: Layout, removed: string[]) {
    latest = next;
    setLayout(() => next);
    const tab = tabs.current(next)?.tab?.id;
    for (const id of removed) dot(id, undefined);
    if (tab && dots[tab] === "done") dot(tab, undefined);
    setOpened(list => {
      const kept = list.filter(id => !removed.includes(id));
      return tab && !kept.includes(tab) ? [...kept, tab] : kept;
    });
  }
  function reportFailure(error:unknown) {
    const text = error === "STALE" ? "다른 기기가 먼저 변경해 최신 워크스페이스를 다시 불러옵니다."
      : error === "DENIED" ? "워크스페이스를 변경하려면 완전 권한이 필요합니다."
      : error === "OFFLINE" ? "PC 연결이 끊어졌습니다. 연결되면 다시 불러옵니다."
      : error === "BUSY" ? "PC가 사용 중입니다. 잠시 후 다시 시도하세요."
      : "PC의 워크스페이스를 읽거나 저장할 수 없습니다.";
    setNotice(() => text);
  }
  async function refresh(version?:number) {
    if (disposed || (version !== undefined && version === revision)) return;
    if (writing || reading) { invalid = true; return; }
    reading = true;
    try {
      const [next, data] = await loadLayout();
      if (disposed || writing || (revision !== undefined && next <= revision)) return;
      committed = data;
      revision = next;
      show(data, latest ? tabs.removedTabs(latest, data) : []);
    } catch (error) {
      reportFailure(error);
      if (!latest) show(PREVIEW_LAYOUT, []);
    } finally {
      reading = false;
      if (invalid && !writing) { invalid = false; void refresh(); }
    }
  }
  // At most one in-flight write and one replacement snapshot.
  async function flush() {
    if (writing) return;
    writing = true;
    try {
      while (queued && revision !== undefined && !disposed) {
        const next:Layout = queued;
        queued = null;
        revision = await saveLayout(next,revision);
        if (committed) for (const id of tabs.removedTabs(committed,next)) {
          void closeSession(id).catch(reportFailure);
        }
        committed = next;
      }
    } catch (error) {
      queued = null;
      if (committed && latest) show(committed,tabs.removedTabs(latest,committed));
      reportFailure(error);
      invalid = true;
    } finally {
      writing = false;
      if (invalid) { invalid = false; void refresh(); }
    }
  }
  function change(op: (layout: Layout) => Layout) {
    if (!latest) return;
    const next = op(latest);
    if (next === latest) return;
    show(next, tabs.removedTabs(latest,next));
    if (!can("manage") || revision === undefined) return;
    queued = next;
    void flush();
  }
  function newTab(workspace: string) {
    const id = tabs.newId();
    change(l => tabs.addTab(l, workspace, id));
    return id;
  }
  function openTab(tab: string, keepDrawer = false) {
    if (!keepDrawer) dismiss();
    change(l => tabs.selectTab(l, tab));
    if (dots[tab] === "done") dot(tab, undefined);
    setScreen(() => "session");
  }
  /** A project folder picked in a terminal's start screen: a new workspace on it, its first tab shown. */
  function openProject(path: string, name: string) {
    if (latest && latest.workspaces.length >= tabs.MAX_WORKSPACES) {
      setNotice(() => `워크스페이스가 ${tabs.MAX_WORKSPACES}개를 넘어 새로 열 수 없습니다. 사용하지 않는 워크스페이스를 정리한 뒤 다시 시작하세요.`);
      return;
    }
    const tab = tabs.newId();
    change(l => tabs.addWorkspace(l, tabs.newId(), tab, { path, name }));
    openTab(tab);
  }
  /** A tab's starting folder, read when its shell starts. */
  const folderOf = (tab: string) => { const l = layout(); return (l && tabs.ownerOf(l, tab)?.folder) ?? null; };
  onSettled(() => {
    const stop = watchRecord("workspaces-changed", refresh);
    return () => { disposed = true; stop(); };
  });
  const editing = () => screen() === "bake";
  onSettled(() => startSettings());
  onSettled(() => offerInstall());
  const [notice, setNotice] = createSignal("");
  function failed() {
    setNotice(() => "UTF-8 문서를 확인하세요. 한 번에 최대 32개, 합계 2 MiB까지 가능합니다.");
  }
  function receive(files: [string,string][]) {
    if (w.state.opening || snapshot()) return;
    if (!files.length) return;
    w.importDocuments(files);
    setScreen(() => "bake");
    setNotice(() => files.length + "개 문서를 추가했습니다. 같은 이름은 번호로 구분합니다.");
  }
  let terminalBox!: HTMLDivElement;
  // Drops on the visible terminal type paths there (Terminal handles them); elsewhere they import documents.
  onSettled(() => watchDropZone({
    over() {},
    leave() {},
    async drop(paths, point) {
      if (!paths.some(path => /\.(md|ya?ml)$/i.test(path))) return;
      const hit = document.elementFromPoint(point.x, point.y);
      if (screen() === "session" && hit && terminalBox.contains(hit)) return;
      const generation = w.state.generation;
      try {
        const files = await importDocuments(paths);
        if (generation === w.state.generation) receive(files);
      } catch { failed(); }
    },
  }, failed));
  async function importFiles(files: File[]) {
    const docs = files.filter(f => /\.(md|ya?ml)$/i.test(f.name));
    if (files.length > 32 || docs.reduce((sum,f) => sum + f.size,0) > 2097152) return failed();
    const generation = w.state.generation;
    try {
      const data = await Promise.all(docs.map(async (f): Promise<[string,string]> =>
        [f.name, new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(await f.arrayBuffer())]));
      if (generation === w.state.generation) receive(data);
    } catch { failed(); }
  }
  let studio!: HTMLDivElement;
  function editDocument(id: string) {
    w.send({type:"select",id});
    w.send({type:"edit"});
    requestAnimationFrame(() => {
      const paper = studio.querySelector<HTMLElement>('[role="textbox"]');
      paper?.scrollIntoView({block:"nearest"});
      paper?.focus({preventScroll:true});
    });
  }
  // The text-size step sits on the root with the theme, so dialogs and portals outside this tree follow it too.
  createEffect(() => setting("appearance.textSize"), level => {
    document.documentElement.dataset.textSize = String(level);
  });
  return <div class={css.layout} onKeyDown={e=>{
    if(drawer() && e.key==="Escape" && !e.defaultPrevented && !(e.target as Element).closest("dialog,input,[role=menu]")){
      e.preventDefault();
      dismiss();
    }
  }}
    data-contrast={setting("appearance.highContrast")?"yes":undefined}
    data-reduce={setting("appearance.reduceMotion")?"yes":undefined} onDragOver={e => e.preventDefault()} onDrop={e => {
    e.preventDefault();
    if (can("manage") && e.dataTransfer) void importFiles(Array.from(e.dataTransfer.files));
  }}>
    <TitleBar status={mobile() && screen()==="session" && connection().tab===shownTab() ? connection().status : ""}
      screen={screen()} drawer={drawer()} toggleDrawer={()=>setDrawer(open=>!open)}
      select={value => { dismiss(); setScreen(() => value); }} openSettings={openSettings} openRemote={openRemote}/>
    <div hidden={!editing()}>
      <Firewall label="프로젝트"><FileBar active={editing()} onExport={() => setSnapshot(() => w.capture())}/></Firewall>
    </div>
    <Show when={notice()}><button role="status" onClick={() => setNotice(() => "")}>{notice()}　×</button></Show>
    <Show when={snapshot()} keyed>{data =>
      <Firewall label="내보내기"><ExportDialog data={data} close={() => setSnapshot(() => null)}/></Firewall>}
    </Show>
    <div ref={panes} class={css.panes} data-drawer={drawer()?"open":undefined} data-pull={pulling()?"":undefined}
      onTouchStart={beginCloseDrag} onTouchMove={e => closeDrag?.move(e)} onTouchEnd={e => closeDrag?.end(e)} onTouchCancel={e => closeDrag?.end(e)}>
    <Show when={drawer() || pulling()}><div class={css.shade} onClick={dismiss}/></Show>
    <Show when={layout() && (!editing() || mobile()) ? layout() : null}>{current =>
      <Firewall label="워크스페이스"><Sidebar layout={current()} change={change} openTab={openTab}
        dismissDrawer={mobile() ? dismiss : undefined} activity={activity()} setError={text => setNotice(() => text)}/></Firewall>}
    </Show>
    <div inert={w.state.opening || drawer()} class={css.scroll}>
      <div ref={terminalBox} hidden={screen() !== "session"} class={css.sessionPane}>
        <For each={opened()}>{tab =>
          <div hidden={tab !== shownTab()} class={css.tabPane}>
            <Firewall label="터미널"><Terminal tab={tab} directory={folderOf(tab)} active={screen() === "session" && tab === shownTab()}
              compact={mobile()} pullDrawer={pullDrawer} onStatus={status=>setConnection(()=>({tab,status}))}
              onActivity={state => report(tab, state)} openProject={openProject}/></Firewall>
          </div>}
        </For>
        <Show when={layout() && !shownTab()}>
          <div class={css.noTab}>
            <p>{picked()?.workspace.name}에 열린 탭이 없어요.</p>
            <button disabled={!can("manage")} onClick={() => { const w = picked()?.workspace; if (w) openTab(newTab(w.id)); }}>＋ 새 탭</button>
          </div>
        </Show>
      </div>
      <div hidden={screen() !== "git"} class={css.sessionPane}>
        <Firewall label="Git"><Git active={screen() === "git"} folder={picked()?.workspace.folder ?? null} workspace={picked()?.workspace.name ?? ""}
          chooseFolder={folder => { const w = picked()?.workspace; if (w) change(l => tabs.setFolder(l, w.id, folder)); }}/></Firewall>
      </div>
      <Show when={editing()}>
        <Show when={w.state.generation+1} keyed>{(_generation) =>
          <div ref={studio} class={css.studio} inert={!can("manage")}>
            <Board edit={editDocument}/>
            <Divider/>
            <section class={css.editor}><Firewall label="문서"><Show when={w.node?.kind === "Script"} fallback={<Document/>}><div class={css.scroll}><Scripts/></div></Show></Firewall></section>
          </div>}
        </Show>
      </Show>
    </div>
    </div>
    <Firewall label="사용량"><StatusBar/></Firewall>
    <Firewall label="다이얼로그"><Dialog/></Firewall>
    <FolderPicker/>
    <Tooltip/>
    <ContextMenu/>
  </div>;
}
