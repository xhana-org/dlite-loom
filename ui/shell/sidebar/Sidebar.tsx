import { HostPicker } from "./HostPicker";
import { WorkspaceDeck } from "./WorkspaceDeck";
import { GitGraph } from "./GitGraph";
import { NodeCarousel } from "./NodeCarousel";
import type { Screen } from "../nav/ScreenNav";
import { gitOverviews, prefetchGitOverview } from "../../screens/git/gitState";
import { presetEntry, presetName, presetOf } from "../../shared/state/presets";
import { applyPreset } from "../../services/presets";
import { useAgentTabs } from "../../shared/state/agentTabs";
import { useTerminalTabs } from "../../shared/state/terminalTabs";
import { registry } from "../../shared/state/agentRegistry";
import { ProviderIcon } from "../../shared/components/ProviderIcon";
import { BRAND_LOGO_PATHS, BRAND_LOGO_VIEWBOX } from "../../shared/icons/brandLogo";
import { activeHost, can } from "../../services/host";
import { desktop, nativeWindowControls } from "../../services/native";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { pickWorkspaceFolder } from "../../shared/components/FolderPicker";
import type { Layout, Tab, TabKind, WorkspaceEntry } from "../../services/workspaces";
import { createRolePreview, showsIdentity } from "./rolePreview";
import { animation } from "../../shared/tokens/theme.css";
import { responsive } from "../../shared/tokens/responsive";
import { openMenu } from "../../shared/interactions/contextMenu";
import { isGestureClaimed } from "../../shared/interactions/gesture";
import { postNotice } from "../../shared/interactions/notices";
import { shellNotices } from "../notices";
import { dragSource, dropZone, type DragItem } from "../../shared/interactions/drag";
import { buildSidebarMenu, buildTabMenu, buildWorkspaceMenu, type SidebarMenuHandlers } from "../../shared/interactions/menus";
import * as ops from "./workspaces";
import catImg from "../xhanaRule/cat.webp";
import popImg from "../xhanaRule/pop.webp";
import popSound from "../xhanaRule/pop.mp3";
import * as css from "./Sidebar.css";

import Box from "@lucide/solid/icons/box";
import FolderPlus from "@lucide/solid/icons/folder-plus";
import Check from "@lucide/solid/icons/check";
import Chevron from "@lucide/solid/icons/chevron-right";
import GitBranch from "@lucide/solid/icons/git-branch";
import Layers from "@lucide/solid/icons/layers";
import PanelTopClose from "@lucide/solid/icons/panel-top-close";
import Plus from "@lucide/solid/icons/plus";
import SquareTerminal from "@lucide/solid/icons/square-terminal";
import Bot from "@lucide/solid/icons/bot";
import MessagesSquare from "@lucide/solid/icons/messages-square";

const newId = ops.newId;
const WARN_AFTER_MS = 5 * 60_000;
const STALE_AFTER_MS = 60 * 60_000;
const WIDTH_SCALE_KEY = "loom.sidebarScale";
const MIN_SCALE = 1;
const MAX_SCALE = 1.5;

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(value * 1000) / 1000));
}
function readScale(): number {
  try {
    const raw = localStorage.getItem(WIDTH_SCALE_KEY);
    if (raw == null) return MIN_SCALE;
    const value = Number(raw);
    return Number.isFinite(value) ? clampScale(value) : MIN_SCALE;
  } catch {
    return MIN_SCALE;
  }
}
function writeScale(value: number) {
  try { localStorage.setItem(WIDTH_SCALE_KEY, String(value)); } catch {}
}

const ACTIVITY_LABEL:Record<ops.TabActivity,string> = { busy:"작업 중", choice:"허가를 기다림", done:"새 응답" };
function Dot(props:{state:ops.TabActivity|undefined}) {
  return <Show when={props.state}>{state =>
    <span class={css.dot} data-state={state()} role="img" aria-label={ACTIVITY_LABEL[state()]} data-tip={ACTIVITY_LABEL[state()]}/>}
  </Show>;
}

/** Workspaces (a working folder each) with their agent tabs (and the workers under them) and terminal tabs. */
export function Sidebar(props:{
  screen:Screen;
  mobile:boolean;
  drawerOpen?:boolean;
  /** Desktop-only: whether the sidebar is collapsed off-screen. */
  collapsed?:boolean;
  /** Desktop-only: collapses the sidebar. */
  onCollapse?:()=>void;
  layout:Layout;
  change:(op:(layout:Layout)=>Layout, options?:{ deleteSessions?:boolean })=>void;
  /** Shows a tab (switches to the session screen). */
  openTab:(tab:string, drawer?: "keep" | "close")=>void;
  /** Screen navigation shown at the top of the sidebar. */
  nav?:JSX.Element;
  /** Footer actions aligned to the bottom-right (remote access, settings). */
  footer?:JSX.Element;
  /** Activity dots by tab id. */
  activity:Record<string, ops.TabActivity>;
  /** Last response timestamps (epoch ms) by tab id. */
  answeredAt:Record<string, number>;
}) {
  const agents = useAgentTabs();
  const terminals = useTerminalTabs();
  const [clock, setClock] = createSignal(Date.now());
  createEffect(() => Object.keys(props.answeredAt).length > 0, hasAny => {
    if (!hasAny) return;
    setClock(() => Date.now());
    const id = window.setInterval(() => setClock(() => Date.now()), 15_000);
    return () => window.clearInterval(id);
  });
  function ledAge(tabId: string): "fresh" | "warn" | "stale" | undefined {
    const at = props.answeredAt[tabId];
    if (at == null) return undefined;
    const age = clock() - at;
    if (age >= STALE_AFTER_MS) return "stale";
    if (age >= WARN_AFTER_MS) return "warn";
    return "fresh";
  }
  async function pick() {
    try { return await pickWorkspaceFolder(); }
    catch { postNotice(shellNotices.folderPickFailed()); return null; }
  }
  const handlers:SidebarMenuHandlers = {
    async addWorkspace(withFolder) {
      const folder = withFolder ? await pick() : null;
      if(withFolder && !folder)return;
      const tab = newId();
      props.change(l => ops.addWorkspace(l, newId(), tab, folder && { path:folder[0], name:folder[1] }));
      if (props.screen === "session") props.openTab(tab);
    },
    closeWorkspace:workspace => props.change(l => ops.closeWorkspace(l, workspace)),
    manageSessions:workspace => startManage(workspace),
    closeTab:tab => props.change(l => ops.closeTab(l, tab)),
    deleteTab:tab => props.change(l => ops.closeTab(l, tab), { deleteSessions:true }),
  };
  function addTab(workspace:string, parent?:string, kind:TabKind = "agent") {
    const tab = newId();
    props.change(l => ops.addTab(l, workspace, tab, parent, kind));
    props.openTab(tab);
  }
  const roles = createRolePreview(matchMedia(responsive.reducedMotion).matches ? 0 : animation.enter.duration);
  const [managingWorkspaces, setManagingWorkspaces] = createSignal<Set<string>>(new Set());
  function isManaging(workspaceId: string) {
    return can("manage") && managingWorkspaces().has(workspaceId);
  }
  function setManaging(workspaceId: string, on: boolean) {
    setManagingWorkspaces(prev => {
      if (prev.has(workspaceId) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(workspaceId);
      else next.delete(workspaceId);
      return next;
    });
  }
  function startManage(workspaceId: string) {
    roles.dismiss();
    if (props.layout.workspaces.find(w => w.id === workspaceId)?.collapsed) {
      props.change(l => ops.toggleCollapsed(l, workspaceId));
    }
    setManaging(workspaceId, true);
  }
  createEffect(() => props.mobile && !props.drawerOpen, closed => {
    if (closed) roles.dismiss();
  });
  createEffect(
    () => ({
      reset: props.screen !== "session" || !can("manage") || (props.mobile && !props.drawerOpen),
      valid: new Set(props.layout.workspaces.filter(w => w.tabs.length > 0).map(w => w.id)),
    }),
    ({ reset, valid }) => {
      setManagingWorkspaces(prev => {
        if (!prev.size) return prev;
        if (reset) return new Set<string>();
        let changed = false;
        const next = new Set<string>();
        for (const id of prev) {
          if (valid.has(id)) next.add(id);
          else changed = true;
        }
        return changed ? next : prev;
      });
    },
  );
  // 세션 정리는 잠깐 켜는 모드라, 정리 중인 워크스페이스 바깥을 누르면 끝난다.
  createEffect(() => managingWorkspaces().size > 0, any => {
    if (!any) return;
    const endOutside = (e: PointerEvent) => {
      const inside = (e.target as Element | null)?.closest?.<HTMLElement>("li[data-managing]")?.dataset.dragId;
      setManagingWorkspaces(prev => prev.size === 1 && inside && prev.has(inside) ? prev : new Set(inside && prev.has(inside) ? [inside] : []));
    };
    window.addEventListener("pointerdown", endOutside, true);
    return () => window.removeEventListener("pointerdown", endOutside, true);
  });
  // Only newly mounted rows share a stagger, including workers deep in the list.
  let revealIndex = 0;
  function staggerRow(el:HTMLLIElement) {
    if(revealIndex === 0)queueMicrotask(() => { revealIndex = 0; });
    el.style.setProperty("--sidebar-row-order", String(revealIndex++));
  }
  let swipe: ReturnType<typeof roles.swipe> | undefined;
  type RowKind = "workspace" | "tab";
  /** Whether tab `id` has a session to delete: an agent tab whose agent deletes its sessions, as its last
   * connection said (one not connected to yet is tried). */
  const deletes = (id:string) => {
    if (ops.kindOf(ops.tabOf(props.layout, id)) === "terminal") return false;
    const agent = agents.provider(id);
    return !agent || registry()?.deletes[agent] !== false;
  };
  function rowMenu(x:number, y:number, kind:RowKind, id:string) {
    if (!activeHost.canNow("manage")) return;
    roles.dismiss();
    openMenu(x, y, kind === "workspace"
      ? buildWorkspaceMenu({
        id, onlyOne:props.layout.workspaces.length === 1, handlers,
        manageable:!!props.layout.workspaces.find(w => w.id === id)?.tabs.length && !isManaging(id),
      })
      : buildTabMenu({ id, noDelete:!deletes(id), handlers }));
  }
  function contextMenu(e:MouseEvent, kind:RowKind, id:string) {
    e.stopPropagation();
    e.preventDefault();
    if (isGestureClaimed()) return;
    swipe = undefined;
    rowMenu(e.clientX,e.clientY,kind,id);
  }
  function beginSwipe(e: TouchEvent, workspaceId: string, item: Tab, track: HTMLElement, actions: HTMLElement, label: HTMLElement | null) {
    endSwipe(e);
    if (isManaging(workspaceId)) return;
    if (e.touches.length !== 1 || (e.target as Element).closest("button[aria-label]")) return;
    const actionsWidth = activeHost.canNow("manage") ? actions.getBoundingClientRect().width : 0;
    if (!label && !actionsWidth) return;
    const travel = actionsWidth || label?.clientWidth || 1;
    let active = false;
    const preview = roles.swipe(e, item, travel, progress => {
      if (!active) {
        active = true;
        if (actionsWidth > 0 && preview.target === item.id) {
          track.style.setProperty("--actions-width", `${actionsWidth}px`);
          track.dataset.swiping = "";
        }
      }
      aside.style.setProperty("--sidebar-role-drag", `${progress * 100}%`);
      if (actionsWidth > 0 && track.dataset.swiping !== undefined) {
        track.style.setProperty("--row-offset", `${progress * actionsWidth}px`);
      }
    }, () => {
      delete track.dataset.swiping;
    });
    swipe = preview;
  }
  function endSwipe(e: TouchEvent) {
    swipe?.end(e);
    swipe = undefined;
  }
  function emptyMenu(e:MouseEvent) {
    if (!activeHost.canNow("manage")) return;
    const canAdd = props.layout.workspaces.length < ops.MAX_WORKSPACES;
    if(openMenu(e.clientX, e.clientY, buildSidebarMenu({ canAdd, handlers })))e.preventDefault();
  }

  let aside!: HTMLElement;
  let currentScale = readScale();
  const [widthScale, setWidthScale] = createSignal(currentScale);
  const [resizing, setResizing] = createSignal(false);
  let resizeDrag: { pointer: number; origin: number; baseWidth: number; startScale: number } | undefined;

  // 끌어 옮기기는 공용 drag/: 행은 dragSource, 목록은 자리 셋(워크스페이스 > 탭 > 워커). 판정(어디로 갈 수 있나)은 accept 한 줄씩.
  function beginDrag(e: PointerEvent, item: DragItem, kind: RowKind) {
    if (!activeHost.canNow("manage") || !e.isPrimary) return;
    if ((e.target as Element).closest("button[aria-label]")) return;
    dragSource(e, item, {
      lift: () => { swipe = undefined; },
      hold: (x, y) => rowMenu(x, y, kind, item.id),
    });
  }
  const rowsOf = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(":scope > li[data-drag-id]")];
  function tabZones(list: HTMLElement) {
    // 탭은 제 워커 줄들을 달고 한 덩어리로 움직인다.
    dropZone(list, "tabList", {
      accept: (_, sameList) => sameList,
      blocks: () => rowsOf(list).reduce<HTMLElement[][]>((blocks, row) => {
        if (row.dataset.parentId) blocks.at(-1)?.push(row);
        else blocks.push([row]);
        return blocks;
      }, []),
      onDrop: (item, at) => props.change(l => ops.moveTab(l, item.id, at)),
    });
    // 워커는 같은 부모의 워커끼리만.
    dropZone(list, "workerList", {
      accept: (_, sameList) => sameList,
      blocks: item => {
        const parent = rowsOf(list).find(row => row.dataset.dragId === item.id)?.dataset.parentId;
        return rowsOf(list).filter(row => parent && row.dataset.parentId === parent).map(row => [row]);
      },
      onDrop: (item, at) => props.change(l => ops.moveTab(l, item.id, at)),
    });
  }

  function applyScale(next: number, persist = false) {
    currentScale = clampScale(next);
    setWidthScale(() => currentScale);
    aside?.style.setProperty("--sidebar-scale", String(currentScale));
    if (persist) writeScale(currentScale);
  }
  function startResize(e: PointerEvent) {
    if (resizeDrag || e.button !== 0 || !aside) return;
    const width = aside.getBoundingClientRect().width;
    if (width <= 0) return;
    resizeDrag = { pointer: e.pointerId, origin: e.clientX, baseWidth: width / currentScale, startScale: currentScale };
    setResizing(() => true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function moveResize(e: PointerEvent) {
    if (!resizeDrag || resizeDrag.pointer !== e.pointerId) return;
    applyScale(resizeDrag.startScale + (e.clientX - resizeDrag.origin) / resizeDrag.baseWidth);
  }
  function endResize(e: PointerEvent, cancel = false) {
    if (!resizeDrag || resizeDrag.pointer !== e.pointerId) return;
    if (cancel) applyScale(resizeDrag.startScale);
    else writeScale(currentScale);
    resizeDrag = undefined;
    setResizing(() => false);
  }
  function resizeKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowLeft") { e.preventDefault(); applyScale(currentScale - 0.05, true); }
    else if (e.key === "ArrowRight") { e.preventDefault(); applyScale(currentScale + 0.05, true); }
    else if (e.key === "Home") { e.preventDefault(); applyScale(MIN_SCALE, true); }
    else if (e.key === "End") { e.preventDefault(); applyScale(MAX_SCALE, true); }
  }

  const nav = createMemo(() => props.nav);
  const footer = createMemo(() => props.footer);

  // ── Git / Node 화면용 사이드바 데이터 (브랜치·그래프·프리셋) ─────────
  const activeWorkspace = createMemo(() =>
    props.layout.workspaces.find(w => w.id === props.layout.active) ?? props.layout.workspaces[0] ?? null,
    { name: "Sidebar.activeWorkspace" },
  );

  // The Git screen publishes the active folder for both views.
  createEffect(
    () => {
      if (props.screen !== "git" || !can("view")) return [];
      const active = activeWorkspace()?.folder;
      return props.layout.workspaces.map(w => w.folder).filter((f): f is string => !!f && f !== active);
    },
    folders => { for (const folder of new Set(folders)) prefetchGitOverview(folder); },
  );

  const activeGitOverview = createMemo(() => {
    const folder = activeWorkspace()?.folder;
    return folder && can("view") ? gitOverviews()[folder] : null;
  }, { name: "Sidebar.activeGitOverview" });

  function branchLabel(ws: WorkspaceEntry): string {
    if (!ws.folder) return "폴더 없음";
    const map = gitOverviews();
    if (!(ws.folder in map)) return "불러오는 중…";
    const ov = map[ws.folder];
    if (!ov) return "Git 없음";
    return ov.head.branch ?? ov.head.oid?.slice(0, 7) ?? "HEAD";
  }

  function presetLabel(ws: WorkspaceEntry): string {
    const key = presetOf(ws.id);
    const entry = presetEntry(key);
    return entry ? presetName(entry) : key;
  }

  function selectWorkspaceOnly(id: string) {
    props.change(l => ops.selectWorkspace(l, id));
  }

  function moveWorkspaceOnly(id: string, toIndex: number) {
    props.change(l => ops.moveWorkspace(l, id, toIndex));
  }

  // ── Hidden Popcat easter egg on top-right logo (5 clicks to summon, click to pop, 5s idle to hide) ──
  const [popcatShown, setPopcatShown] = createSignal(false);
  const [popcatOpen, setPopcatOpen] = createSignal(false);
  let logoClicks = 0;
  let popcatVisible = false;
  let logoHolding = false;
  let popAudio: HTMLAudioElement | undefined;
  let streakTimer: number | undefined;
  let hideTimer: number | undefined;
  let mouthTimer: number | undefined;

  function playPop() {
    popAudio ??= new Audio(popSound);
    popAudio.currentTime = 0;
    void popAudio.play().catch(() => {});
  }

  function clearPopcatTimers() {
    if (streakTimer !== undefined) { window.clearTimeout(streakTimer); streakTimer = undefined; }
    if (hideTimer !== undefined) { window.clearTimeout(hideTimer); hideTimer = undefined; }
    if (mouthTimer !== undefined) { window.clearTimeout(mouthTimer); mouthTimer = undefined; }
    window.removeEventListener("pointerup", releaseLogo, true);
    window.removeEventListener("pointercancel", releaseLogo, true);
  }
  onCleanup(clearPopcatTimers);

  function armPopcatHide() {
    if (hideTimer !== undefined) window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      hideTimer = undefined;
      if (mouthTimer !== undefined) window.clearTimeout(mouthTimer);
      // 뻐끔뻐끔 170ms 간격으로 2번 후 하강
      let step = 0;
      const chatter = () => {
        if (step < 4) {
          const open = step % 2 === 0;
          setPopcatOpen(() => open);
          if (open) playPop();
          step += 1;
          mouthTimer = window.setTimeout(chatter, 170);
          return;
        }
        mouthTimer = undefined;
        popcatVisible = false;
        logoClicks = 0;
        setPopcatOpen(() => false);
        setPopcatShown(() => false);
      };
      chatter();
    }, 5_000);
  }

  function releaseLogo() {
    if (!logoHolding) return;
    logoHolding = false;
    window.removeEventListener("pointerup", releaseLogo, true);
    window.removeEventListener("pointercancel", releaseLogo, true);
    setPopcatOpen(() => false);
    if (popcatVisible) armPopcatHide();
  }

  function pressLogo(e: PointerEvent) {
    if (e.button !== 0) return;
    if (popcatVisible) {
      if (mouthTimer !== undefined) { window.clearTimeout(mouthTimer); mouthTimer = undefined; }
      if (hideTimer !== undefined) { window.clearTimeout(hideTimer); hideTimer = undefined; }
      logoHolding = true;
      setPopcatOpen(() => true);
      playPop();
      window.addEventListener("pointerup", releaseLogo, true);
      window.addEventListener("pointercancel", releaseLogo, true);
      return;
    }
    logoClicks += 1;
    if (streakTimer !== undefined) window.clearTimeout(streakTimer);
    if (logoClicks >= 5) {
      logoClicks = 0;
      streakTimer = undefined;
      popcatVisible = true;
      setPopcatShown(() => true);
      setPopcatOpen(() => false);
      armPopcatHide();
    } else {
      streakTimer = window.setTimeout(() => {
        streakTimer = undefined;
        logoClicks = 0;
      }, 2_000);
    }
  }

  return <>
    <aside ref={el => { aside = el; el.style.setProperty("--sidebar-scale", String(currentScale)); }}
      id="workspace-list" class={css.sidebar} data-appearance="" aria-label="워크스페이스"
      inert={props.collapsed && !props.mobile ? true : undefined}
      onContextMenu={emptyMenu}>
    <svg class={css.logoMark} viewBox={BRAND_LOGO_VIEWBOX} aria-hidden="true">
      <path d={BRAND_LOGO_PATHS[0]} onPointerDown={pressLogo} />
      <path d={BRAND_LOGO_PATHS[1]} onPointerDown={pressLogo} />
    </svg>
    <Show when={desktop}>
      <div data-tauri-drag-region class={css.windowTop} data-native-controls={nativeWindowControls ? "" : undefined} />
    </Show>
    <Show when={nav()}>
      {content => <div class={css.navRow}>
        {content()}
        <Show when={!props.mobile && props.onCollapse}>{collapse =>
          <button type="button" class={css.collapseBtn} aria-label="사이드바 접기" data-tip="사이드바 접기"
            onClick={() => collapse()()}><PanelTopClose /></button>
        }</Show>
      </div>}
    </Show>
    <header class={css.title}>
      <h2><HostPicker /></h2>
      <button class={css.icon} data-tip="새 워크스페이스" aria-label="새 워크스페이스"
        disabled={!can("manage") || props.layout.workspaces.length >= ops.MAX_WORKSPACES}
        onClick={() => void handlers.addWorkspace(true)}><FolderPlus/></button>
    </header>
    <Show when={props.screen === "session"}>
    <ul class={css.list} ref={el => dropZone(el, "workspaceList", {
      onDrop: (item, at) => props.change(l => ops.moveWorkspace(l, item.id, at)),
    })}>
      <For each={props.layout.workspaces} keyed={w => w.id}>{w => {
        const managing = () => isManaging(w().id);
        return <li class={css.workspace} data-drag-id={w().id} data-active={w().id === props.layout.active ? "" : undefined}
          data-managing={managing() ? "" : undefined}>
          <div class={css.row} data-kind="workspace" data-active={w().id === props.layout.active ? "" : undefined}
            onPointerDown={e => beginDrag(e, { kind: "workspace", id: w().id }, "workspace")}
            onContextMenu={e => contextMenu(e,"workspace",w().id)}
            onClick={() => {
              roles.dismiss();
              const workspace = w();
              if (props.layout.active === workspace.id && !workspace.collapsed) {
                setManaging(workspace.id, false);
              }
              props.change(l => {
                if (l.active === workspace.id) return ops.toggleCollapsed(l, workspace.id);
                const selected = ops.selectWorkspace(l, workspace.id);
                return workspace.collapsed ? ops.toggleCollapsed(selected, workspace.id) : selected;
              });
            }}>
            <span class={css.fold} aria-hidden="true" data-expanded={!w().collapsed ? "" : undefined}><Chevron/></span>
            <span class={css.glyph} aria-hidden="true"><Box/></span>
            <button class={css.label} aria-expanded={w().collapsed ? "false" : "true"}
              title={w().folder ?? "홈 폴더"}>{ops.workspaceName(w())}</button>
            <Show when={w().collapsed}><Dot state={ops.strongest(w().tabs.map(t => props.activity[t.id]))}/></Show>
            <Show when={managing()} fallback={<>
              <button class={css.icon} data-tip="새 터미널" aria-label="새 터미널" disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
                onClick={e => { e.stopPropagation(); addTab(w().id, undefined, "terminal"); }}><SquareTerminal/></button>
              <button class={css.icon} data-tip="새 에이전트" aria-label="새 에이전트" disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
                onClick={e => { e.stopPropagation(); addTab(w().id); }}><Plus/></button>
            </>}>
              <button class={css.done} aria-label="세션 정리 마치기"
                onClick={e => { e.stopPropagation(); setManaging(w().id, false); }}><Check/>완료</button>
            </Show>
          </div>
          <Show when={!w().collapsed && w().tabs.length}>
            <ul class={css.children} aria-label={ops.workspaceName(w()) + " 탭"} ref={tabZones}>
              <For each={ops.visibleTabs(w().tabs)} keyed={row => row.tab.id}>{row => {
                const t = () => row().tab;
                const children = () => row().children;
                const shown = () => w().id === props.layout.active && w().active === t().id;
                const terminal = () => ops.kindOf(t()) === "terminal";
                const provider = createMemo(() => agents.provider(t().id));
                const identity = () => agents.label(t().id, { addressFirst: true });
                const title = () => terminal() ? terminals.title(t().id) : agents.title(t().id);
                const peekText = () => terminal() ? terminals.shell(t().id) : title() ? identity() : undefined;
                const tabLabel = () => terminal() ? title() || ops.terminalName(t()) : title() || identity();
                const preview = () => roles.visible(t());
                const canPeek = () => !!peekText() || children().some(child => !!agents.title(child.id));
                const foldedActive = () => t().folded && children().some(child => child.id === w().active);
                const open = () => managing() || roles.peeked() === t().id;
                const peekedGroup = () => showsIdentity(t(), roles.peeked());
                let track!: HTMLDivElement, actions!: HTMLDivElement, label!: HTMLSpanElement;
                createEffect(managing, active => {
                  if (!active || !track || !actions) return;
                  const width = actions.getBoundingClientRect().width;
                  if (width > 0) track.style.setProperty("--actions-width", `${width}px`);
                });
                return <li ref={staggerRow} class={css.row} data-kind={t().parent ? "worker" : "tab"}
                  data-drag-id={t().id} data-parent-id={t().parent ?? ""}
                  data-gesture={peekedGroup() ? "" : undefined}
                  data-shown={shown() ? "" : undefined}
                  data-branch={foldedActive() && w().id === props.layout.active ? "" : undefined}
                  onPointerDown={e => {
                    const tab = t();
                    beginDrag(e, { kind: tab.parent ? "worker" : "tab", id: tab.id }, "tab");
                  }}
                  onTouchStart={e => beginSwipe(e, w().id, t(), track, actions, canPeek() ? label : null)}
                  onTouchMove={e => swipe?.move(e)}
                  onTouchEnd={endSwipe} onTouchCancel={endSwipe}
                  onContextMenu={e => contextMenu(e,"tab",t().id)}
                  onClick={() => {
                    const tab = t();
                    roles.dismiss();
                    if (shown() && children().length) {
                      props.change(l => ops.toggleWorkers(l, tab.id));
                      return;
                    }
                    props.openTab(tab.id, children().length ? "keep" : "close");
                    if (children().length && tab.folded) {
                      props.change(l => ops.toggleWorkers(l, tab.id));
                    }
                  }}>
                  <div class={css.swipeClip}>
                    <div ref={track} class={css.swipeTrack} data-open={open() ? "" : undefined}>
                      <div class={css.rowContent}>
                        <Show when={children().length}>
                          <button class={css.fold} aria-expanded={t().folded ? "false" : "true"}
                            aria-label={tabLabel() + (t().folded ? " 워커 펼치기" : " 워커 접기")}
                            onClick={e => {
                              e.stopPropagation();
                              roles.dismiss();
                              props.change(l => ops.toggleWorkers(l, t().id));
                            }}><Chevron/></button>
                        </Show>
                        <span class={css.glyph} aria-hidden="true"
                          onPointerEnter={e => { if (e.pointerType !== "touch" && canPeek()) roles.hover(t().id); }}
                          onPointerLeave={e => { if (e.pointerType !== "touch") roles.hover(null); }}>
                          <Show when={!terminal()} fallback={<SquareTerminal/>}>
                            <Show when={!children().length} fallback={<MessagesSquare/>}>
                              <ProviderIcon provider={provider()} name={registry()?.agents.find(a => a.key === provider())?.name}
                                fallback={<Show when={t().parent} fallback={<MessagesSquare/>}><Bot/></Show>} />
                            </Show>
                          </Show>
                        </span>
                        <button class={css.label} aria-current={shown() ? "true" : undefined}>
                          <span ref={label} class={css.labelClip} data-preview={peekText() && preview() ? "" : undefined}
                            data-sliding={peekText() && roles.dragging(t()) ? "" : undefined}>
                            <span class={css.labelHit}>
                              <span class={css.labelText} aria-hidden={peekText() && preview() ? "true" : "false"}>{tabLabel()}</span>
                            </span>
                            <Show when={peekText()}>{peek =>
                              <span class={css.roleText} aria-hidden={preview() ? "false" : "true"}>{peek()}</span>
                            }</Show>
                          </span>
                        </button>
                        <Dot state={t().folded ? ops.strongest([props.activity[t().id], ...children().map(child => props.activity[child.id])]) : props.activity[t().id]}/>
                        <Show when={!t().parent} fallback={
                          <Show when={ledAge(t().id)}>{age =>
                            <span class={css.workerLed} data-age={age()} aria-hidden="true"/>
                          }</Show>
                        }>
                          <Show when={!terminal()}>
                            <Show when={children().length}>
                              <span class={css.countSlot}>
                                <span class={css.count} aria-label={`워커 ${children().length}개`}>{children().length}</span>
                              </span>
                            </Show>
                            <button class={css.icon} aria-label={tabLabel() + "에 워커 추가"} data-tip="하위 워커 에이전트 추가"
                              disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
                              onClick={e => {
                                e.stopPropagation();
                                addTab(w().id,t().id);
                              }}><Plus/></button>
                          </Show>
                        </Show>
                      </div>
                      <div ref={actions} class={css.actions} inert={!open()}>
                        <Show when={can("manage")}>
                          <Show when={deletes(t().id)}>
                            <button class={css.remove} aria-label={tabLabel() + " 세션 삭제"}
                              onClick={e => { e.stopPropagation(); roles.dismiss(); handlers.deleteTab(t().id); }}>삭제</button>
                          </Show>
                          <button class={css.close} aria-label={tabLabel() + (terminal() ? " 닫기 (셸 종료)" : " 닫기")}
                            onClick={e => { e.stopPropagation(); roles.dismiss(); handlers.closeTab(t().id); }}>닫기</button>
                        </Show>
                      </div>
                    </div>
                  </div>
                </li>;
              }}</For>
            </ul>
          </Show>
        </li>;
      }}</For>
    </ul>
    </Show>
    <Show when={props.screen === "git"}>
      <WorkspaceDeck
        workspaces={props.layout.workspaces}
        activeId={props.layout.active}
        mobile={props.mobile}
        subtitle={branchLabel}
        subtitleIcon={() => <GitBranch />}
        onSelect={selectWorkspaceOnly}
        onMove={moveWorkspaceOnly}
        onHold={(x, y, id) => rowMenu(x, y, "workspace", id)}
        onContextMenu={(e, id) => contextMenu(e, "workspace", id)}
      />
      <GitGraph
        overview={activeGitOverview() ?? null}
        loading={activeGitOverview() === undefined}
        canManage={can("manage")}
        folder={activeWorkspace()?.folder ?? null}
      />
    </Show>
    <Show when={props.screen === "bake"}>
      <WorkspaceDeck
        workspaces={props.layout.workspaces}
        activeId={props.layout.active}
        mobile={props.mobile}
        subtitle={presetLabel}
        subtitleIcon={() => <Layers />}
        onSelect={selectWorkspaceOnly}
        onMove={moveWorkspaceOnly}
        onDropPreset={(presetKey, workspaceId) => void applyPreset(presetKey, workspaceId)}
        onHold={(x, y, id) => rowMenu(x, y, "workspace", id)}
        onContextMenu={(e, id) => contextMenu(e, "workspace", id)}
      />
      <NodeCarousel mobile={props.mobile} />
    </Show>
    <Show when={footer()}>
      {content => <footer class={css.footer} data-plain={props.screen === "bake" ? "" : undefined}>{content()}</footer>}
    </Show>
    <div class={css.popcat} data-shown={popcatShown() ? "" : undefined} aria-hidden="true">
      <img class={css.popcatImg} src={popcatOpen() ? popImg : catImg} alt="" draggable={false} />
    </div>
  </aside>
  <button type="button" class={css.resizeHandle} role="separator" aria-orientation="vertical"
    aria-label="사이드바 너비 조정" aria-valuemin={Math.round(MIN_SCALE * 100)} aria-valuemax={Math.round(MAX_SCALE * 100)} aria-valuenow={Math.round(widthScale() * 100)}
    aria-hidden={props.collapsed && !props.mobile ? "true" : undefined}
    tabindex={props.collapsed && !props.mobile ? -1 : undefined}
    data-resizing={resizing() ? "" : undefined}
    onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={e => endResize(e)}
    onPointerCancel={e => endResize(e, true)} onLostPointerCapture={e => endResize(e, true)}
    onDblClick={() => applyScale(MIN_SCALE, true)} onKeyDown={resizeKeyDown} />
  </>;
}
