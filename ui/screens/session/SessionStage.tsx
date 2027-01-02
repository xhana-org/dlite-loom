import ChevronLeft from "@lucide/solid/icons/chevron-left";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { openAgentLink } from "../../services/agents";
import { can } from "../../services/host";
import { openTarget } from "../../services/terminal";
import { Firewall } from "../../shared/components/Firewall";
import { dropArea, lifted, type DragItem, type Point } from "../../shared/interactions/drag";
import { canPullFrom, framePull, followHorizontalDrag, followVerticalDrag, settlesOpen } from "../../shared/interactions/horizontalPull";
import { offstage } from "../../shared/interactions/offstage";
import { PinPane } from "./preview/PinPane";
import { PreviewPane } from "./preview/PreviewPane";
import { TabCount } from "./preview/TabCount";
import { composerSlot } from "./state/composerSlot";
import { chatFileOverlay, closeChatFileOverlay } from "./state/chatFileOverlay";
import { firstSize, keepSizes, LIMITS, resize, sizes } from "./state/dockSizes";
import { barred, focusPin } from "./state/pinFocus";
import { takeBack } from "./state/terminalBack";
import { hiddenBottom, hiddenTop } from "../../shared/platform/visibleArea";
import { headerInset } from "./state/stageInsets";
import type { PaneSide, StageSide } from "../../services/workspaces";
import { pins } from "../../shared/state/pins";
import { vars } from "../../shared/tokens/theme.css";
import { allPins, bindScene, canPin, globalPreviews, pin, pinned, sessionLinkPreviews, showPins, startViews, unpin, viewOf, type SessionPreviews } from "./state/views";
import * as css from "./SessionStage.css";

/** A width this near a snap point (in %) lands on it. */
const SNAP = 2;
/** How near an edge of the chat (a share of its height) a dragged view is taken above it. */
const EDGE = 0.3;
/** With the right column not up, this much of the stage's width stands for it. */
const COLUMN_EDGE = 0.25;

/** A tab carried this far (px) out of the preview folds it; nearer, it is a tab dragged a little wide. */
const OUT = 24;
/** Anything carried this near (px) the right end of the stage opens the folded preview. */
const BACK = 24;

/** How far (px) off the line above the composer a dragged view is still taken there. */
const NEAR = 12;
/** How far (px) an upward pull at the bottom of the chat is absorbed before the column follows. */
const COLUMN_PULL = 92;

type Page = "chat" | "column" | "preview";
/** Desktop right dock: one shared slot occupied by either the preview or the pinned right column. */
type RightPane = "preview" | "sidebar_right";
/** `tabs`: back among the preview's tabs. */
type Landing = { side: PaneSide | "tabs"; at: number; box: DOMRect };

/** The chat of the shown session with everything around it: its preview, and the views pinned above it,
 * above its composer and in the right column, which stay as the sessions change. */
export function SessionStage(props: {
  /** The session tabs open in this run; the others stay out of sight, still running. */
  tabs: string[];
  shown: string | null;
  /** The workspace on show (null until it is read). */
  workspace: string | null;
  /** The stage is the screen on show. */
  active: boolean;
  compact: boolean;
  bindBack: (back: () => boolean) => void;
  isTerminal: (tab: string) => boolean;
  /** The role of the tab's session, by its path; none for a session without one. */
  roleOf: (tab: string) => string | undefined;
  folderOf: (tab: string) => string | null;
  /** Opens a browsed folder as a new workspace. */
  onAddWorkspace?: (path: string, name: string) => void;
  /** What a session tab shows. */
  children: (tab: string, previews: SessionPreviews) => JSX.Element;
  /** With no session shown. */
  empty?: JSX.Element;
}) {
  let root!: HTMLDivElement;
  onSettled(startViews);
  const home = () => props.shown === null ? null : props.folderOf(props.shown);
  bindScene(createMemo(() => {
    const session = props.shown;
    return {
      workspace: props.workspace,
      session,
      role: session === null ? undefined : props.roleOf(session),
      folder: home(),
    };
  }, { name: "SessionStage.shownScene" }));
  createEffect(() => ({ kept: pins(), manage: can("manage") }), ({ kept, manage }) => {
    showPins(kept, manage);
  });

  let previewBack = globalPreviews.hide;
  /** A tab was carried out of the preview: it makes way until the drag ends or comes to the right end. */
  const [aside, setAside] = createSignal(false);
  /** The drag itself opened the preview, at the right end: it folds again unless something was dropped in. */
  let opened = false;
  createEffect(lifted, item => {
    if (item) {
      if ((item.kind === "filePath" || item.kind === "folderPath") && props.compact && globalPreviews.visible()) setAside(() => true);
      return;
    }
    setAside(() => false);
    if (opened) globalPreviews.hide();
    opened = false;
  });
  const previewUp = () => !aside() && globalPreviews.visible();

  const column = createMemo(() => pinned("sidebar_right").map(v => v.id), { name: "SessionStage.column" });
  // In the order they were made, not where they are: a pane that moves must not move in the document.
  const panes = createMemo(() => allPins().filter(v => v.place !== "tab" && v.place.side !== "footer").map(v => v.id)
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))), { name: "SessionStage.panes" });

  // Compact pages.
  const [turned, setTurned] = createSignal(false);
  const terminal = () => props.shown !== null && props.isTerminal(props.shown);
  createEffect(() => props.shown, () => { setTurned(() => false); });
  const columnUp = () => props.compact && !terminal() && turned() && column().length > 0;
  const page = (): Page => previewUp() ? "preview" : columnUp() ? "column" : "chat";
  createEffect(() => props.compact && (previewUp() || columnUp()), away => {
    if (away) closeChatFileOverlay();
  });
  createEffect(() => props.compact ? chatFileOverlay() : null, overlay => {
    if (!overlay) return;
    if (globalPreviews.visible()) globalPreviews.hide();
    setTurned(() => false);
  });
  props.bindBack(() => {
    if (!props.active) return false;
    if (barred()) focusPin(null);
    else if (previewUp()) previewBack();
    else if (columnUp()) setTurned(() => false);
    else if (chatFileOverlay()) closeChatFileOverlay();
    else return takeBack();
    return true;
  });

  // Insets: top right bottom left. On desktop, the preview and the right column share one right dock;
  // the chat area (chat, header, composer) absorbs width deltas whenever the active dock occupant changes.
  const rightPane = createMemo((): RightPane | null =>
    props.compact ? null
    : previewUp() ? "preview"
    : column().length > 0 ? "sidebar_right"
    : null,
    { name: "SessionStage.rightPane" },
  );
  const rightWidth = createMemo(() => {
    const pane = rightPane();
    return pane ? sizes()[pane] : 0;
  }, { name: "SessionStage.rightWidth" });
  const chatRight = () => `${rightWidth()}%`;
  const dividerAt = () => `${rightWidth()}%`;
  const chatInset = () => `${headerInset()} ${chatRight()} 0% 0%`;
  /** The line above the composer (px in the stage), when `x`, `y` is on it or a little off it. */
  function composerLine(x: number, y: number) {
    const slot = composerSlot(), chat = root.querySelector<HTMLElement>(":scope > [data-page=chat]:not([hidden], :has([data-pin]))");
    if (!slot || !chat || page() !== "chat" && props.compact) return null;
    const bottom = chat.offsetTop + slot.y + slot.height, height = sizes().composer;
    return x >= slot.x && x <= slot.x + slot.width && y <= bottom + NEAR && y >= bottom - height - NEAR ? { x: slot.x, y: bottom - height, width: slot.width, height } : null;
  }
  function pinInset(id: string): string {
    const place = viewOf(id)?.place;
    if (!place || place === "tab") return "0%";
    if (place.side === "header") return `0% ${chatRight()} calc(100% - ${headerInset()}) 0%`;
    if (place.side === "composer") {
      const slot = composerSlot();
      return slot ? `calc(${headerInset()} + ${slot.y}px) calc(100% - ${slot.x + slot.width}px) calc(100% - ${headerInset()} - ${slot.y + slot.height}px) ${slot.x}px` : "0%";
    }
    const views = pinned("sidebar_right");
    const all = views.reduce((sum, v) => sum + v.weight, 0);
    const index = views.findIndex(v => v.id === id);
    if (index < 0) return "0%";
    const above = views.slice(0, index).reduce((sum, v) => sum + v.weight, 0) / all;
    const columnRight = !props.compact ? vars.size[4.5] : "0%";
    return `${100 * above}% ${columnRight} ${100 * (1 - above - views[index]!.weight / all)}% ${props.compact ? 0 : 100 - sizes().sidebar_right}%`;
  }

  // A pane that went out of sight has no user in it.
  const scene = createMemo(() => [props.active, page(), props.shown].join(), { name: "SessionStage.scene" });
  createEffect(scene, () => { focusPin(null); });

  function pinTo(id: string, side: PaneSide, at?: number) {
    pin(id, side, at);
    if (!props.compact) return;
    // Show the page it went to.
    globalPreviews.hide();
    setTurned(() => side === "sidebar_right");
  }
  function unpinTo(id: string, at?: number) {
    unpin(id, at);
  }

  // Dragging a view over the stage.
  function landingFor(item: DragItem, { x, y }: Point): Landing | null {
    const open = viewOf(item.id);
    if (!open) return null;
    const box = root.getBoundingClientRect();
    const part = (left: number, top: number, width: number, height: number) => new DOMRect(box.left + left, box.top + top, width, height);
    const across = (x - box.left) / box.width, down = (y - box.top) / box.height;
    if (across < 0 || across > 1 || down < 0 || down > 1) return null;
    if (!props.compact && !previewUp() && box.right - x <= BACK) {
      if (aside()) setAside(() => false);
      else { opened = true; globalPreviews.show(); }
      return null;
    }
    if (previewUp()) {
      // The preview's own area is the preview: its tabs stay in it, a pinned view joins them.
      const own = open.place === "tab";
      const edge = props.compact ? 0 : 1 - sizes().preview / 100;
      if (across >= edge) return own ? null : { side: "tabs", at: Infinity, box: part(edge * box.width, 0, (1 - edge) * box.width, box.height) };
      if (own || opened) {
        if ((edge - across) * box.width > OUT) setAside(() => true);
        return null;
      }
    }
    if (!canPin(open.view)) return null;
    const others = column().filter(id => id !== item.id);
    const shown = props.compact ? (page() === "chat" ? 0 : 1)
      : column().length ? sizes().sidebar_right / 100 : 0;
    if (!previewUp() && across > 1 - Math.max(shown, COLUMN_EDGE)) {
      const at = others.filter(id => {
        const pane = root.querySelector(`[data-pin="${id}"]`)!.getBoundingClientRect();
        return y > pane.top + pane.height / 2;
      }).length;
      const height = box.height / (others.length + 1), width = props.compact ? box.width : box.width * sizes().sidebar_right / 100;
      return { side: "sidebar_right", at, box: part(box.width - width, at * height, width, height) };
    }
    const line = composerLine(x - box.left, y - box.top);
    if (line) return { side: "composer", at: 0, box: part(line.x, line.y, line.width, line.height) };
    if (down < EDGE) return { side: "header", at: 0, box: part(0, 0, box.width * (1 - rightWidth() / 100), Math.min(sizes().header, box.height * 0.4)) };
    return null;
  }
  const area = {
    over: (item: DragItem, point: Point) => landingFor(item, point)?.box ?? null,
    drop(item: DragItem, point: Point) {
      const at = landingFor(item, point);
      if (at?.side === "tabs") { opened = false; unpinTo(item.id); }
      else if (at) pinTo(item.id, at.side, at.at);
    },
  };

  // The one line between the chat and the active right dock pane.
  const [resizing, setResizing] = createSignal(false);
  let drag: { pointer: number; origin: number; width: number; key: RightPane; start: number } | undefined;
  function startResize(e: PointerEvent) {
    const key = rightPane();
    if (drag || !key || e.button !== 0) return;
    drag = { pointer: e.pointerId, origin: e.clientX, width: Math.max(1, root.clientWidth), key, start: sizes()[key] };
    setResizing(() => true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function snapWidth(key: RightPane, next: number) {
    const [min, max] = LIMITS[key];
    const targets = key === "preview" && column().length ? [50, sizes().sidebar_right] : [50];
    let best = next, gap = SNAP;
    for (const target of targets) {
      if (target < min || target > max) continue;
      const dist = Math.abs(next - target);
      if (dist < gap) { best = target; gap = dist; }
    }
    return best;
  }
  function moveResize(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const next = drag.start - (e.clientX - drag.origin) * 100 / drag.width;
    resize(drag.key, snapWidth(drag.key, next));
  }
  function endResize(e: PointerEvent, cancel = false) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (cancel) resize(drag.key, drag.start);
    keepSizes();
    drag = undefined;
    setResizing(() => false);
  }
  function resizeKeyDown(e: KeyboardEvent) {
    const key = rightPane();
    const way = e.key === "ArrowLeft" ? 2 : e.key === "ArrowRight" ? -2 : 0;
    if (!key || !way) return;
    e.preventDefault();
    resize(key, sizes()[key] + way);
    keepSizes();
  }

  const slide = framePull();
  onSettled(() => () => slide.cancel());
  function boxes(name: Page) {
    return [...root.children].filter((el): el is HTMLElement =>
      el instanceof HTMLElement && el.dataset.page === name && !el.hidden && !el.hasAttribute("data-covered"));
  }
  function dragPins(e: TouchEvent, target: Element, surface: Element, opening: boolean) {
    const chat = target.closest("[data-chat-view]");
    if (opening && (!chat || !column().length)) return;
    const scrolls = new Set<Element>();
    if (opening && chat) scrolls.add(chat.querySelector("[data-chat-feed]:not([hidden])") ?? chat);
    for (let node: Element | null = target; node && node !== surface; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight && /auto|scroll/.test(getComputedStyle(node).overflowY)) scrolls.add(node);
    }
    const tab = props.shown;
    let height = 0;
    let moving: HTMLElement[] = [];
    let progress = opening ? 0 : 1;
    const paint = () => {
      const chat = `${-height * progress}px`, pins = `${height * (1 - progress)}px`;
      for (const el of moving) el.style.setProperty("--page-shift", el.dataset.page === "chat" ? chat : pins);
    };
    return followVerticalDrag(e, opening ? -1 : 1, {
      move(offset) {
        const first = !height;
        if (first) {
          height = root.clientHeight || 1;
          moving = [...boxes("chat"), ...boxes("column")];
        }
        progress = Math.min(1, Math.max(0, (opening ? 0 : 1) - offset / height));
        if (first) {
          paint();
          for (const el of moving) el.dataset.sliding = "vertical";
        } else {
          slide.schedule(paint);
        }
      },
      release(speed) {
        slide.cancel();
        for (const el of moving) delete el.dataset.sliding;
        if (props.active && props.shown === tab && page() === (opening ? "chat" : "column")) {
          setTurned(() => settlesOpen(progress, -speed));
        }
      },
    }, event => {
      if ("frameScrolled" in event && event.frameScrolled) return false;
      for (const node of scrolls) {
        if (opening ? node.scrollHeight - node.clientHeight - node.scrollTop > 2 : node.scrollTop > 2) return false;
      }
      return true;
    }, opening ? COLUMN_PULL : undefined);
  }
  let vertical: ReturnType<typeof followVerticalDrag> | undefined;
  let pageDrag: ReturnType<typeof followHorizontalDrag> | undefined;
  function moveDrag(e: TouchEvent) {
    pageDrag?.move(e);
    vertical?.move(e);
  }
  function endDrag(e: TouchEvent) {
    vertical?.end(e);
    vertical = undefined;
    pageDrag?.end(e);
    pageDrag = undefined;
  }
  function beginDrag(e: TouchEvent) {
    endDrag(e);
    if (!props.compact || !props.active || !(e.target instanceof Element)) return;
    const from = page();
    if (from === "chat" && terminal()) return;
    const surface = e.target.closest(`[data-page=${from}]`);
    if (!surface || !canPullFrom(e, surface, { allowButtons: true })) return;
    if (from !== "preview") vertical = dragPins(e, e.target, surface, from === "chat");
    if (from === "column") return;
    const under = columnUp();
    let moving: HTMLElement[] = [], width = 0, start = 0, progress = 0;
    const paint = () => {
      for (const el of moving) el.style.setProperty("--page-shift", `${-width * progress}px`);
    };
    pageDrag = followHorizontalDrag(e, from === "chat" ? -1 : 1, {
      move(offset) {
        if (!width) {
          width = root.clientWidth || 1;
          const pages = boxes("preview");
          start = 1 - (pages[0] ? (pages[0].getBoundingClientRect().left - root.getBoundingClientRect().left) / width : 1);
          moving = under ? pages : [...pages, ...boxes("chat")];
          for (const el of moving) el.dataset.sliding = "horizontal";
        }
        progress = Math.min(1, Math.max(0, start - offset / width));
        slide.schedule(paint);
      },
      release(speed) {
        slide.cancel();
        for (const el of moving) delete el.dataset.sliding;
        const open = settlesOpen(progress, -speed);
        if (open) globalPreviews.show();
        else globalPreviews.hide();
      },
    });
  }

  return <div ref={el => { root = el; dropArea(el, "stageSides", area); }} class={css.stage}
    data-resizing={resizing() ? "" : undefined}
    data-column={columnUp() ? "" : undefined} data-preview={props.compact && previewUp() ? "" : undefined}
    onTouchStart={beginDrag} onTouchMove={moveDrag} onTouchEnd={endDrag} onTouchCancel={endDrag}>
    <For each={props.tabs}>{tab =>
      <Room tab={tab} compact={props.compact} shown={tab === props.shown} page={page()}
        isTerminal={props.isTerminal(tab)} chatInset={chatInset()}>
        {room => props.children(tab, room)}
      </Room>}
    </For>
    <Show when={props.shown === null}><Box page="chat" compact={props.compact} inset={chatInset()}>{props.empty}</Box></Show>
    <PreviewBox compact={props.compact} covered={aside()} open={previewUp()}>
      <PreviewPane compact={props.compact} previews={globalPreviews} home={home()} shown={props.active && globalPreviews.visible()}
        bindBack={handler => { previewBack = handler; }}
        onPin={pinTo} onAddWorkspace={props.onAddWorkspace} />
    </PreviewBox>
    <For each={panes()}>{id => {
      const side = createMemo((): StageSide => { const place = viewOf(id)?.place; return place && place !== "tab" && place.side !== "footer" ? place.side : "sidebar_right"; });
      const on = (): Page => side() === "sidebar_right" ? "column" : "chat";
      /** On desktop, the right column yields the shared right dock to the preview while it is open. */
      const hiddenInDock = () => !props.compact && side() === "sidebar_right" && rightPane() === "preview";
      /** Pinned for another scene or under another view, or no chat on screen has the line it stands in. */
      const nowhere = () => !pinned(side()).some(v => v.id === id) || (side() === "composer" && !composerSlot());
      const away = () => nowhere() || (props.compact && page() !== on()) || hiddenInDock();
      return <Box page={on()} compact={props.compact} inset={pinInset(id)} covered={nowhere() || hiddenInDock()} away={away()}>
        <Firewall label="고정 패널">
          <PinPane id={id} side={side()} shown={props.active && !away()} home={home()}
            previews={globalPreviews} onUnpin={id => unpinTo(id)} onAddWorkspace={props.onAddWorkspace} />
        </Firewall>
      </Box>;
    }}</For>
    <Show when={!props.compact}>
      <ReopenHandle
        at={rightPane() === "preview" ? `${rightWidth()}%` : "0%"}
        open={previewUp()}
        label={`미리보기 펼치기, 열린 탭 ${globalPreviews.tabs().length}개`}
        onToggle={() => { if (previewUp()) globalPreviews.hide(); else globalPreviews.show(); }} />
    </Show>
    <Show when={rightPane()}>{pane =>
      <Divider at={dividerAt()} label={pane() === "preview" ? "미리보기 너비 조정" : "오른쪽 패널 너비 조정"} value={sizes()[pane()]} limits={LIMITS[pane()]} resizing={resizing()}
        onPointerDown={startResize} onPointerMove={moveResize} onPointerEnd={endResize}
        onLevel={() => { resize(pane(), firstSize(pane())); keepSizes(); }} onKeyDown={resizeKeyDown} />}
    </Show>
  </div>;
}

/** One box of the stage, at `inset`. `away`: not for the user now. */
function Box(props: {
  page: Page; compact: boolean; inset: string; hidden?: boolean; covered?: boolean; open?: boolean; away?: boolean; children: JSX.Element;
}) {
  let box!: HTMLDivElement;
  createEffect(() => props.inset, inset => { box.style.inset = inset; });
  // Compact pages slide as they go, each off the screen or hidden.
  offstage(() => box, () => props.compact && !!props.away);
  // The right-hand pages answer to their own drags, not the sidebar's.
  return <div ref={box} class={css.box} data-page={props.page} data-gesture={props.page === "chat" ? undefined : ""} hidden={props.hidden}
    data-covered={props.covered ? "" : undefined} data-open={props.open ? "" : undefined} inert={!props.compact && props.away}>{props.children}</div>;
}

function Divider(props: {
  at: string; label: string; value: number; limits: readonly [number, number]; resizing: boolean;
  onPointerDown: (e: PointerEvent) => void; onPointerMove: (e: PointerEvent) => void; onPointerEnd: (e: PointerEvent, cancel?: boolean) => void;
  onLevel: () => void; onKeyDown: (e: KeyboardEvent) => void;
}) {
  let handle!: HTMLButtonElement;
  createEffect(() => props.at, at => { handle.style.right = at; });
  return <button ref={handle} type="button" class={css.resizeHandle} role="separator" aria-orientation="vertical"
    aria-label={props.label} aria-valuemin={props.limits[0]} aria-valuemax={props.limits[1]} aria-valuenow={Math.round(props.value)}
    data-resizing={props.resizing ? "" : undefined}
    onPointerDown={e => props.onPointerDown(e)} onPointerMove={e => props.onPointerMove(e)} onPointerUp={e => props.onPointerEnd(e)}
    onPointerCancel={e => props.onPointerEnd(e, true)} onLostPointerCapture={e => props.onPointerEnd(e, true)}
    onDblClick={() => props.onLevel()} onKeyDown={e => props.onKeyDown(e)} />;
}

/** A session tab: its chat or terminal. */
function Room(props: {
  tab: string; compact: boolean; shown: boolean; page: Page; isTerminal: boolean;
  chatInset: string;
  children: (room: SessionPreviews) => JSX.Element;
}) {
  const tab = props.tab;
  const room = sessionLinkPreviews(target => props.isTerminal ? openTarget(tab, target) : openAgentLink(tab, target));
  const count = () => globalPreviews.tabs().length;
  const label = () => `미리보기 펼치기, 열린 탭 ${count()}개`;

  return <Box page="chat" compact={props.compact} inset={props.chatInset} hidden={!props.shown} away={props.compact && props.page !== "chat"}>
    <div class={css.chat}>{props.children(room)}</div>
    <Show when={props.compact && !chatFileOverlay()}>
      <div class={css.badge}><TabCount count={count()} label={label()} onClick={globalPreviews.show} /></div>
    </Show>
  </Box>;
}

function ReopenHandle(props: {
  at: string; open: boolean; label: string; onToggle: () => void;
}) {
  let button!: HTMLButtonElement;
  createEffect(() => props.at, at => { button.style.right = at; });
  return <button ref={button} type="button" class={css.reopen}
    data-open={props.open ? "" : undefined}
    aria-expanded={props.open ? "true" : "false"}
    aria-label={props.open ? "미리보기 접기" : props.label}
    data-tip={props.open ? "미리보기 접기" : "미리보기 펼치기"}
    onClick={() => props.onToggle()}>
    <ChevronLeft aria-hidden="true" />
  </button>;
}

function PreviewBox(props: { compact: boolean; covered: boolean; open: boolean; children: JSX.Element }) {
  return <Box page="preview" compact={props.compact} inset={props.compact ? `${hiddenTop} 0px ${hiddenBottom}` : `0% 0% 0% ${100 - sizes().preview}%`} covered={props.covered} open={props.open} away={!props.open}>{props.children}</Box>;
}
