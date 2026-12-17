import { can } from "../../services/host";
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { pickWorkspaceFolder } from "../../shared/components/FolderPicker";
import type { Layout } from "../../services/workspaces";
import { openMenu } from "../../shared/interactions/contextMenu";
import { buildSidebarMenu, buildTabMenu, buildWorkspaceMenu, type SidebarMenuHandlers } from "../../shared/interactions/menus";
import * as ops from "./workspaces";
import * as css from "./Sidebar.css";

import Box from "@lucide/solid/icons/box";
import FolderPlus from "@lucide/solid/icons/folder-plus";
import Chevron from "@lucide/solid/icons/chevron-right";
import Plus from "@lucide/solid/icons/plus";
import SquareTerminal from "@lucide/solid/icons/square-terminal";
import Bot from "@lucide/solid/icons/bot";
import MessagesSquare from "@lucide/solid/icons/messages-square";
import type { TabKind } from "../../services/workspaces";

const newId = ops.newId;
const WARN_AFTER_MS = 5 * 60_000;
const STALE_AFTER_MS = 60 * 60_000;
const WIDTH_SCALE_KEY = "loom.sidebarScale";
const MIN_SCALE = 1;
const MAX_SCALE = 1.3;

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
  layout:Layout;
  change:(op:(layout:Layout)=>Layout, options?:{ deleteSessions?:boolean })=>void;
  /** Shows a tab (switches to the session screen). */
  openTab:(tab:string, keepDrawer?:boolean)=>void;
  dismissDrawer?:()=>void;
  /** Optional nav slot replacing the "Workspace" heading and divider line (used in compact/mobile mode). */
  headerNav?:JSX.Element;
  /** Optional footer actions aligned to the bottom-right (e.g. mobile settings). */
  footer?:JSX.Element;
  /** Activity dots by tab id. */
  activity:Record<string, ops.TabActivity>;
  /** Last response timestamps (epoch ms) by tab id. */
  answeredAt:Record<string, number>;
  setError:(text:string)=>void;
}) {
  const [clock, setClock] = createSignal(Date.now());
  createEffect(() => Object.keys(props.answeredAt).length > 0, hasAny => {
    if (!hasAny) return;
    setClock(() => Date.now());
    const id = window.setInterval(() => setClock(() => Date.now()), 15_000);
    return () => window.clearInterval(id);
  });
  function ledAge(tabId: string): "warn" | "stale" | undefined {
    const at = props.answeredAt[tabId];
    if (at == null) return undefined;
    const age = clock() - at;
    if (age >= STALE_AFTER_MS) return "stale";
    if (age >= WARN_AFTER_MS) return "warn";
    return undefined;
  }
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
    closeWorkspace:workspace => props.change(l => ops.closeWorkspace(l, workspace)),
    closeTab:tab => props.change(l => ops.closeTab(l, tab)),
    deleteTab:tab => props.change(l => ops.closeTab(l, tab), { deleteSessions:true }),
  };
  function addTab(workspace:string, parent?:string, kind:TabKind = "agent") {
    const tab = newId();
    props.change(l => ops.addTab(l, workspace, tab, parent, kind));
    props.openTab(tab, parent !== undefined);
  }
  const [revealed, setRevealed] = createSignal<string|null>(null);
  // Only newly mounted rows share a stagger, including workers deep in the list.
  let revealIndex = 0;
  function staggerRow(el:HTMLLIElement) {
    if(revealIndex === 0)queueMicrotask(() => { revealIndex = 0; });
    el.style.setProperty("--sidebar-row-order", String(revealIndex++));
  }
  let start:PointerEvent|undefined;
  let handled = false;
  type RowKind = "workspace" | "tab";
  function rowMenu(x:number, y:number, kind:RowKind, id:string) {
    if (!can("manage")) return;
    setRevealed(() => null);
    openMenu(x, y, kind === "workspace"
      ? buildWorkspaceMenu({ id, onlyOne:props.layout.workspaces.length === 1, handlers })
      : buildTabMenu({ id, terminal:ops.kindOf(ops.tabOf(props.layout, id)) === "terminal", handlers }));
  }
  function contextMenu(e:MouseEvent, kind:RowKind, id:string) {
    e.stopPropagation();
    e.preventDefault();
    if(handled || drag?.started || drag?.touchHeld)return;
    start = undefined;
    handled = true;
    rowMenu(e.clientX,e.clientY,kind,id);
  }
  function beginGesture(e:PointerEvent) {
    handled = false;
    start = undefined;
    if(e.pointerType !== "touch" || !e.isPrimary || !can("manage"))return;
    if((e.target as Element).closest("button[aria-label]"))return;
    start = e;
  }
  function endGesture(e:PointerEvent, tab:string) {
    if(!start || start.pointerId !== e.pointerId)return;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;
    start = undefined;
    if(Math.abs(dx) < (e.currentTarget as HTMLElement).clientHeight || Math.abs(dx) <= Math.abs(dy))return;
    handled = true;
    setRevealed(() => dx < 0 ? tab : null);
  }
  function emptyMenu(e:MouseEvent) {
    if (!can("manage")) return;
    const canAdd = props.layout.workspaces.length < ops.MAX_WORKSPACES;
    if(openMenu(e.clientX, e.clientY, buildSidebarMenu({ canAdd, handlers })))e.preventDefault();
  }

  let aside!: HTMLElement;
  const [widthScale, setWidthScale] = createSignal(readScale());
  let currentScale = widthScale();
  const [resizing, setResizing] = createSignal(false);
  let resizeDrag: { pointer: number; origin: number; baseWidth: number; startScale: number } | undefined;

  type DragSpec =
    | { kind: "workspace"; id: string }
    | { kind: "tab"; id: string; workspaceId: string }
    | { kind: "worker"; id: string; workspaceId: string; parentId: string };
  type DragBlock = { id: string; elements: HTMLElement[]; top: number; bottom: number; midY: number };
  type ActiveDrag = {
    spec: DragSpec;
    pointerId: number;
    isTouch: boolean;
    startX: number;
    startY: number;
    started: boolean;
    touchHeld: boolean;
    touchMoved: boolean;
    holdTimer: number | undefined;
    blocks: DragBlock[];
    fromIndex: number;
    targetIndex: number;
    step: number;
    originLeft: number;
    originTop: number;
    ghost: HTMLUListElement | null;
  };
  let drag: ActiveDrag | undefined;
  const DRAG_THRESHOLD = 6;
  const TOUCH_HOLD_MS = 380;
  const TOUCH_SLOP = 8;

  function preventTouchScroll(e: TouchEvent) {
    e.preventDefault();
  }

  function collectBlocks(spec: DragSpec): DragBlock[] {
    if (!aside) return [];
    const makeBlock = (id: string, elements: HTMLElement[]): DragBlock => {
      const first = elements[0]!.getBoundingClientRect();
      const last = elements[elements.length - 1]!.getBoundingClientRect();
      return { id, elements, top: first.top, bottom: last.bottom, midY: (first.top + last.bottom) / 2 };
    };
    if (spec.kind === "workspace") {
      return [...aside.querySelectorAll<HTMLElement>("li[data-ws-id]")]
        .map(el => makeBlock(el.dataset.wsId!, [el]));
    }
    const wsEl = [...aside.querySelectorAll<HTMLElement>("li[data-ws-id]")]
      .find(el => el.dataset.wsId === spec.workspaceId);
    if (!wsEl) return [];
    const items = [...wsEl.querySelectorAll<HTMLElement>("li[data-tab-id]")];
    if (spec.kind === "worker") {
      return items
        .filter(el => el.dataset.parentId === spec.parentId)
        .map(el => makeBlock(el.dataset.tabId!, [el]));
    }
    const blocks: DragBlock[] = [];
    for (let i = 0; i < items.length; i++) {
      const el = items[i]!;
      if (el.dataset.parentId) continue;
      const rootId = el.dataset.tabId!;
      const group: HTMLElement[] = [el];
      while (i + 1 < items.length && items[i + 1]!.dataset.parentId === rootId) {
        group.push(items[++i]!);
      }
      blocks.push(makeBlock(rootId, group));
    }
    return blocks;
  }

  function activateGhost(active: ActiveDrag): boolean {
    const blocks = collectBlocks(active.spec);
    const fromIndex = blocks.findIndex(b => b.id === active.spec.id);
    if (blocks.length < 2 || fromIndex < 0) return false;
    const fromBlock = blocks[fromIndex]!;
    const step = fromIndex < blocks.length - 1
      ? blocks[fromIndex + 1]!.top - fromBlock.top
      : fromBlock.bottom - blocks[fromIndex - 1]!.bottom;
    const anchor = fromBlock.elements[0]!.getBoundingClientRect();
    const ghost = document.createElement("ul");
    ghost.className = css.dragGhost;
    ghost.style.width = `${anchor.width}px`;
    ghost.style.transform = `translate3d(${anchor.left}px, ${fromBlock.top}px, 0) scale(1.015)`;
    for (const el of fromBlock.elements) {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.removeAttribute("data-drag-source");
      clone.style.transform = "";
      ghost.appendChild(clone);
    }
    aside.appendChild(ghost);
    for (const el of fromBlock.elements) el.setAttribute("data-drag-source", "");
    aside.setAttribute("data-dragging", "");

    active.started = true;
    active.blocks = blocks;
    active.fromIndex = fromIndex;
    active.targetIndex = fromIndex;
    active.step = step;
    active.originLeft = anchor.left;
    active.originTop = fromBlock.top;
    active.ghost = ghost;
    return true;
  }

  function applyShifts(active: ActiveDrag) {
    const { blocks, fromIndex, targetIndex, step } = active;
    const fromBlock = blocks[fromIndex]!;
    for (let i = 0; i < blocks.length; i++) {
      let shift = 0;
      if (i === fromIndex) {
        if (targetIndex > fromIndex) shift = blocks[targetIndex]!.bottom - fromBlock.bottom;
        else if (targetIndex < fromIndex) shift = blocks[targetIndex]!.top - fromBlock.top;
      } else if (fromIndex < targetIndex && i > fromIndex && i <= targetIndex) {
        shift = -step;
      } else if (fromIndex > targetIndex && i >= targetIndex && i < fromIndex) {
        shift = step;
      }
      const value = shift === 0 ? "" : `translate3d(0, ${shift}px, 0)`;
      for (const el of blocks[i]!.elements) el.style.transform = value;
    }
  }

  function finishDrag(commit: boolean) {
    const active = drag;
    if (!active) return;
    drag = undefined;
    if (active.holdTimer !== undefined) window.clearTimeout(active.holdTimer);
    window.removeEventListener("pointermove", onDragMove);
    window.removeEventListener("pointerup", onDragUp);
    window.removeEventListener("pointercancel", onDragCancel);
    window.removeEventListener("pointerdown", onDragOtherPointer, true);
    window.removeEventListener("keydown", onDragKeyDown);
    window.removeEventListener("touchmove", preventTouchScroll);

    if (active.started) {
      active.ghost?.remove();
      aside?.removeAttribute("data-dragging");
      for (const block of active.blocks) {
        for (const el of block.elements) {
          el.removeAttribute("data-drag-source");
          el.style.transform = "";
        }
      }
    }
    if (active.started || active.touchHeld) {
      handled = true;
      window.setTimeout(() => { handled = false; }, 0);
    }

    if (commit && active.started && active.targetIndex !== active.fromIndex) {
      const { spec, targetIndex } = active;
      if (spec.kind === "workspace") {
        props.change(l => ops.moveWorkspace(l, spec.id, targetIndex));
      } else {
        props.change(l => ops.moveTab(l, spec.id, targetIndex));
      }
    }
  }

  function onDragMove(e: PointerEvent) {
    const active = drag;
    if (!active || e.pointerId !== active.pointerId) return;
    const dx = e.clientX - active.startX;
    const dy = e.clientY - active.startY;

    if (active.isTouch) {
      if (!active.touchHeld) {
        if (Math.hypot(dx, dy) > TOUCH_SLOP) finishDrag(false);
        return;
      }
      if (!active.touchMoved && Math.hypot(dx, dy) >= DRAG_THRESHOLD) {
        active.touchMoved = true;
      }
      if (!active.started || !active.touchMoved) return;
    } else if (!active.started) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!activateGhost(active)) {
        finishDrag(false);
        return;
      }
    }

    e.preventDefault();
    active.ghost!.style.transform = `translate3d(${active.originLeft}px, ${active.originTop + dy}px, 0) scale(1.015)`;
    const fromBlock = active.blocks[active.fromIndex]!;
    const dragMidY = fromBlock.midY + dy;
    let next = active.fromIndex;
    if (dy > 0) {
      for (let i = active.fromIndex + 1; i < active.blocks.length; i++) {
        if (dragMidY > active.blocks[i]!.midY) next = i;
      }
    } else if (dy < 0) {
      for (let i = active.fromIndex - 1; i >= 0; i--) {
        if (dragMidY < active.blocks[i]!.midY) next = i;
      }
    }
    if (next !== active.targetIndex) {
      active.targetIndex = next;
      applyShifts(active);
    }
  }

  function onDragUp(e: PointerEvent) {
    const active = drag;
    if (!active || e.pointerId !== active.pointerId) return;
    if (active.isTouch && active.touchHeld && !active.touchMoved) {
      const { startX, startY, spec } = active;
      finishDrag(false);
      rowMenu(startX, startY, spec.kind === "workspace" ? "workspace" : "tab", spec.id);
      return;
    }
    finishDrag(true);
  }
  function onDragCancel(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    finishDrag(false);
  }
  function onDragOtherPointer(e: PointerEvent) {
    if (drag && e.pointerId !== drag.pointerId) finishDrag(false);
  }
  function onDragKeyDown(e: KeyboardEvent) {
    if (e.key === "Escape") finishDrag(false);
  }

  function beginDrag(e: PointerEvent, spec: DragSpec) {
    const isTouch = e.pointerType === "touch";
    if (!can("manage") || !e.isPrimary || (!isTouch && e.button !== 0)) return;
    if ((e.target as Element).closest("button[aria-label]")) return;
    finishDrag(false);
    const active: ActiveDrag = {
      spec,
      pointerId: e.pointerId,
      isTouch,
      startX: e.clientX,
      startY: e.clientY,
      started: false,
      touchHeld: false,
      touchMoved: false,
      holdTimer: undefined,
      blocks: [],
      fromIndex: -1,
      targetIndex: -1,
      step: 0,
      originLeft: 0,
      originTop: 0,
      ghost: null,
    };
    if (isTouch) {
      active.holdTimer = window.setTimeout(() => {
        if (drag !== active) return;
        active.holdTimer = undefined;
        active.touchHeld = true;
        start = undefined;
        handled = true;
        navigator.vibrate?.(12);
        window.addEventListener("touchmove", preventTouchScroll, { passive: false });
        activateGhost(active);
      }, TOUCH_HOLD_MS);
    }
    drag = active;
    window.addEventListener("pointermove", onDragMove);
    window.addEventListener("pointerup", onDragUp);
    window.addEventListener("pointercancel", onDragCancel);
    window.addEventListener("pointerdown", onDragOtherPointer, true);
    window.addEventListener("keydown", onDragKeyDown);
  }

  onCleanup(() => finishDrag(false));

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

  const headerNav = createMemo(() => props.headerNav);
  const footer = createMemo(() => props.footer);

  return <>
    <aside ref={el => { aside = el; el.style.setProperty("--sidebar-scale", String(currentScale)); }}
      id="workspace-list" class={css.sidebar} data-appearance="" aria-label="워크스페이스" onContextMenu={emptyMenu}>
    <header class={css.title} data-has-nav={headerNav() ? "" : undefined}>
      <Show when={headerNav()} fallback={<h2>Workspace</h2>}>
        {nav => nav()}
      </Show>
      <button class={css.icon} data-tip="폴더로 새 워크스페이스" aria-label="새 워크스페이스"
        disabled={!can("manage") || props.layout.workspaces.length >= ops.MAX_WORKSPACES}
        onClick={() => void handlers.addWorkspace(true)}><FolderPlus/></button>
    </header>
    <ul class={css.list}>
      <For each={props.layout.workspaces} keyed={w => w.id}>{w =>
        <li class={css.workspace} data-ws-id={w().id} data-active={w().id === props.layout.active ? "" : undefined}>
          <div class={css.row} data-kind="workspace" data-active={w().id === props.layout.active ? "" : undefined} data-gesture=""
            onPointerDown={e => { beginGesture(e); beginDrag(e, { kind: "workspace", id: w().id }); }}
            onPointerCancel={() => { start = undefined; }}
            onContextMenu={e => contextMenu(e,"workspace",w().id)}
            onClick={e => {
              if(handled && e.detail)return;
              const workspace = w();
              props.change(l => ops.toggleCollapsed(workspace.collapsed ? ops.selectWorkspace(l, workspace.id) : l, workspace.id));
            }}>
            <span class={css.fold} aria-hidden="true" data-expanded={!w().collapsed ? "" : undefined}><Chevron/></span>
            <span class={css.glyph} aria-hidden="true"><Box/></span>
            <button class={css.label} aria-expanded={w().collapsed ? "false" : "true"}
              title={w().folder ?? "홈 폴더"}>{w().name}</button>
            <Show when={w().collapsed}><Dot state={ops.strongest(w().tabs.map(t => props.activity[t.id]))}/></Show>
            <button class={css.icon} data-tip="새 터미널" aria-label="새 터미널" disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
              onClick={e => { e.stopPropagation(); addTab(w().id, undefined, "terminal"); }}><SquareTerminal/></button>
            <button class={css.icon} data-tip="새 에이전트" aria-label="새 에이전트" disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
              onClick={e => { e.stopPropagation(); addTab(w().id); }}><Plus/></button>
          </div>
          <Show when={!w().collapsed && w().tabs.length}>
            <ul class={css.children} aria-label={w().name + " 탭"}>
              <For each={ops.visibleTabs(w().tabs)} keyed={row => row.tab.id}>{row => {
                const t = () => row().tab;
                const children = () => row().children;
                const shown = () => w().id === props.layout.active && w().active === t().id;
                const terminal = () => ops.kindOf(t()) === "terminal";
                const foldedActive = () => t().folded && children().some(child => child.id === w().active);
                return <li ref={staggerRow} class={css.row} data-kind={t().parent ? "worker" : "tab"}
                  data-tab-id={t().id} data-parent-id={t().parent ?? ""} data-gesture=""
                  data-shown={shown() ? "" : undefined}
                  data-branch={foldedActive() && w().id === props.layout.active ? "" : undefined}
                  onPointerDown={e => {
                    const tab = t();
                    beginGesture(e);
                    beginDrag(e, tab.parent
                      ? { kind: "worker", id: tab.id, workspaceId: w().id, parentId: tab.parent }
                      : { kind: "tab", id: tab.id, workspaceId: w().id });
                  }}
                  onPointerUp={e => endGesture(e,t().id)}
                  onPointerCancel={() => { start = undefined; }}
                  onContextMenu={e => contextMenu(e,"tab",t().id)}
                  onClick={e => {
                    const tab = t();
                    if(handled && e.detail)return;
                    setRevealed(() => null);
                    props.openTab(tab.id, children().length > 0);
                  }}>
                  <Show when={children().length}>
                    <button class={css.fold} aria-expanded={t().folded ? "false" : "true"}
                      aria-label={t().name + (t().folded ? " 워커 펼치기" : " 워커 접기")}
                      onClick={e => {
                        e.stopPropagation();
                        setRevealed(() => null);
                        props.change(l => ops.toggleWorkers(l, t().id));
                      }}><Chevron/></button>
                  </Show>
                  <span class={css.glyph} aria-hidden="true">
                    <Show when={!t().parent} fallback={<Bot/>}><Show when={terminal()} fallback={<MessagesSquare/>}><SquareTerminal/></Show></Show>
                  </span>
                  <button class={css.label} aria-current={shown() ? "true" : undefined}>{t().name}</button>
                  <Dot state={t().folded ? ops.strongest([props.activity[t().id], ...children().map(child => props.activity[child.id])]) : props.activity[t().id]}/>
                  <Show when={!t().parent} fallback={<span class={css.workerLed} data-age={ledAge(t().id)} aria-hidden="true"/>}>
                    <Show when={shown() && props.dismissDrawer}>
                      <button class={css.icon} aria-label="사이드바 닫기"
                        onClick={e => { e.stopPropagation(); props.dismissDrawer?.(); }}><Chevron/></button>
                    </Show>
                    <Show when={!terminal()}>
                      <Show when={children().length}>
                        <span class={css.countSlot}>
                          <span class={css.count} aria-label={`워커 ${children().length}개`}>{children().length}</span>
                        </span>
                      </Show>
                      <button class={css.icon} aria-label={t().name + "에 워커 추가"} data-tip="하위 워커 에이전트 추가"
                        disabled={!can("manage") || w().tabs.length >= ops.MAX_TABS}
                        onClick={e => {
                          e.stopPropagation();
                          addTab(w().id,t().id);
                        }}><Plus/></button>
                    </Show>
                  </Show>
                  <Show when={can("manage") && revealed() === t().id}>
                    <button class={css.close} aria-label={t().name + (terminal() ? " 닫기 (셸 종료)" : " 닫기")}
                      onClick={e => { e.stopPropagation(); setRevealed(() => null); handlers.closeTab(t().id); }}>닫기</button>
                    <Show when={!terminal()}>
                      <button class={css.remove} aria-label={t().name + " 세션 삭제"}
                        onClick={e => { e.stopPropagation(); setRevealed(() => null); handlers.deleteTab(t().id); }}>삭제</button>
                    </Show>
                  </Show>
                </li>;
              }}</For>
            </ul>
          </Show>
        </li>}
      </For>
    </ul>
    <Show when={footer()}>
      {content => <footer class={css.footer}>{content()}</footer>}
    </Show>
  </aside>
  <button type="button" class={css.resizeHandle} role="separator" aria-orientation="vertical"
    aria-label="사이드바 너비 조정" aria-valuemin={100} aria-valuemax={130} aria-valuenow={Math.round(widthScale() * 100)}
    data-resizing={resizing() ? "" : undefined}
    onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={e => endResize(e)}
    onPointerCancel={e => endResize(e, true)} onLostPointerCapture={e => endResize(e, true)}
    onDblClick={() => applyScale(MIN_SCALE, true)} onKeyDown={resizeKeyDown} />
  </>;
}
