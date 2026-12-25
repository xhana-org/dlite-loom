import ChevronLeft from "@lucide/solid/icons/chevron-left";
import type { JSX } from "@solidjs/web";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { openAgentLink } from "../../services/agents";
import { openTarget } from "../../services/terminal";
import { Firewall } from "../../shared/components/Firewall";
import { dropArea, lifted, type DragItem, type Point } from "../../shared/interactions/drag";
import { canPullFrom, framePull, followHorizontalDrag, followVerticalDrag, settlesOpen } from "../../shared/interactions/horizontalPull";
import { shouldReduceMotion } from "../../shared/state/settings";
import { animation } from "../../shared/tokens/theme.css";
import { PinHandle } from "./preview/PinHandle";
import { PinPane } from "./preview/PinPane";
import { PreviewPane } from "./preview/PreviewPane";
import { TabCount } from "./preview/TabCount";
import { composerSlot } from "./state/composerSlot";
import { firstSize, keepSizes, LIMITS, resize, sizes } from "./state/dockSizes";
import { barred, focusPin } from "./state/pinFocus";
import { takeBack } from "./state/terminalBack";
import { footerInset, headerInset } from "./state/stageInsets";
import type { PaneSide } from "../../services/workspaces";
import { pins } from "../../shared/state/pins";
import { allPins, canPin, keepPinsFor, pin, pinned, sessionPreviews, setScene, showPins, startViews, unpin, viewOf, type SessionPreviews } from "./state/views";
import * as css from "./SessionStage.css";

/** A width this near the even split (in %) lands on it. */
const SNAP = 3;
/** How near an edge of the chat (a share of its height) a dragged view is taken above or below it. */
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

type StageRoom = SessionPreviews & { back: () => void };
type Page = "chat" | "column" | "preview";
/** `tabs`: back among the preview's tabs. */
type Landing = { side: PaneSide | "tabs"; at: number; inset: string };

/** The chat of the shown session with everything around it: its preview, and the views pinned above it,
 * below it and in the right column, which stay as the sessions change. */
export function SessionStage(props: {
  /** The session tabs open in this run; the others stay out of sight, still running. */
  tabs: string[];
  shown: string | null;
  /** The workspace on show, and all of them (null until they are read). */
  workspace: string | null;
  workspaces: readonly { id: string; tabs: readonly { id: string }[] }[] | null;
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
  createEffect(() => ({ workspace: props.workspace, session: props.shown, role: props.shown === null ? undefined : props.roleOf(props.shown) }), setScene);
  createEffect(() => props.workspaces, all => { if (all) keepPinsFor(all); });
  createEffect(pins, showPins);

  const rooms = new Map<string, StageRoom>();
  const [known, setKnown] = createSignal(0);
  /** The shown session's tabs. */
  const previews = () => { known(); return props.shown === null ? null : rooms.get(props.shown) ?? null; };
  /** A tab was carried out of the preview: it makes way until the drag ends or comes to the right end. */
  const [aside, setAside] = createSignal(false);
  /** The drag itself opened the preview, at the right end: it folds again unless something was dropped in. */
  let opened = false;
  createEffect(lifted, item => {
    if (item) return;
    setAside(() => false);
    if (opened) previews()?.hide();
    opened = false;
  });
  const previewUp = () => !aside() && (previews()?.visible() ?? false);

  const column = createMemo(() => pinned("sidebar_right").map(v => v.id), { name: "SessionStage.column" });
  // In the order they were made, not where they are: a pane that moves must not move in the document.
  const panes = createMemo(() => allPins().map(v => v.id)
    .sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))), { name: "SessionStage.panes" });

  // Compact pages.
  const [turned, setTurned] = createSignal(false);
  const terminal = () => props.shown !== null && props.isTerminal(props.shown);
  createEffect(() => props.shown, () => { setTurned(() => false); });
  const columnUp = () => props.compact && !terminal() && turned() && column().length > 0;
  const page = (): Page => previewUp() ? "preview" : columnUp() ? "column" : "chat";
  props.bindBack(() => {
    if (!props.active) return false;
    if (barred()) focusPin(null);
    else if (previewUp()) previews()?.back();
    else if (columnUp()) setTurned(() => false);
    else return takeBack();
    return true;
  });
  /** Compact: the keyboard is up for the chat, so the pane below it makes way. */
  const [typing, setTyping] = createSignal(false);
  const bottom = () => props.compact && typing() ? "0px" : footerInset();

  // Insets: top right bottom left.
  const right = () => props.compact ? "0%" : previewUp() ? `${sizes().preview}%` : column().length ? `${sizes().sidebar_right}%` : "0%";
  const chatInset = () => `${headerInset()} ${right()} ${bottom()} 0%`;
  /** The line above the composer at `height`, growing up from the composer. */
  function composerInset(height: number): string {
    const slot = composerSlot();
    if (!slot) return "0%";
    const bottom = slot.y + slot.height;
    return `calc(${headerInset()} + ${bottom - height}px) calc(100% - ${slot.x + slot.width}px) calc(100% - ${headerInset()} - ${bottom}px) ${slot.x}px`;
  }
  /** Whether `x`, `y` (px in the stage) is on that line, or a little off it. */
  function onComposerLine(x: number, y: number) {
    const slot = composerSlot(), chat = root.querySelector<HTMLElement>(":scope > [data-page=chat]:not([hidden], :has([data-pin]))");
    if (!slot || !chat || page() !== "chat" && props.compact) return false;
    const bottom = chat.offsetTop + slot.y + slot.height;
    return x >= slot.x && x <= slot.x + slot.width && y <= bottom + NEAR && y >= bottom - sizes().composer - NEAR;
  }
  function pinInset(id: string): string {
    const place = viewOf(id)?.place;
    if (!place || !("side" in place)) return "0%";
    if (place.side === "header") return `0% ${right()} calc(100% - ${headerInset()}) 0%`;
    if (place.side === "footer") return `calc(100% - ${footerInset()}) ${right()} 0% 0%`;
    if (place.side === "composer") return composerInset(composerSlot()?.height ?? 0);
    const views = pinned("sidebar_right");
    const all = views.reduce((sum, v) => sum + v.weight, 0);
    const index = views.findIndex(v => v.id === id);
    if (index < 0) return "0%";
    const above = views.slice(0, index).reduce((sum, v) => sum + v.weight, 0) / all;
    return `${100 * above}% 0% ${100 * (1 - above - views[index]!.weight / all)}% ${props.compact ? 0 : 100 - sizes().sidebar_right}%`;
  }

  // A pane that went out of sight has no user in it.
  const scene = createMemo(() => [props.active, page(), props.shown].join(), { name: "SessionStage.scene" });
  createEffect(scene, () => { focusPin(null); });

  function pinTo(id: string, side: PaneSide, at?: number) {
    pin(id, side, at);
    if (!props.compact) return;
    // Show the page it went to.
    previews()?.hide();
    setTurned(() => side === "sidebar_right");
  }
  function unpinTo(id: string, at?: number) {
    if (props.shown !== null) unpin(id, props.shown, at);
  }

  // Dragging a view over the stage.
  const [landing, setLanding] = createSignal<Landing | null>(null);
  function landingFor(item: DragItem, { x, y }: Point): Landing | null {
    const open = viewOf(item.id);
    if (!open) return null;
    const box = root.getBoundingClientRect();
    const across = (x - box.left) / box.width, down = (y - box.top) / box.height;
    if (across < 0 || across > 1 || down < 0 || down > 1) return null;
    if (!props.compact && !previewUp() && previews() && box.right - x <= BACK) {
      if (aside()) setAside(() => false);
      else { opened = true; previews()!.show(); }
      return null;
    }
    if (previewUp()) {
      // The preview's own area is the preview: its tabs stay in it, a pinned view joins them.
      const own = "session" in open.place;
      const edge = props.compact ? 0 : 1 - sizes().preview / 100;
      if (across >= edge) return own ? null : { side: "tabs", at: Infinity, inset: `0% 0% 0% ${100 * edge}%` };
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
      const part = 100 / (others.length + 1);
      return { side: "sidebar_right", at, inset: `${at * part}% 0% ${100 - (at + 1) * part}% ${props.compact ? 0 : 100 - sizes().sidebar_right}%` };
    }
    if (onComposerLine(x - box.left, y - box.top)) return { side: "composer", at: 0, inset: composerInset(sizes().composer) };
    if (down < EDGE) return { side: "header", at: 0, inset: `0% ${right()} calc(100% - min(${sizes().header}px, 40%)) 0%` };
    if (down > 1 - EDGE) return { side: "footer", at: 0, inset: `calc(100% - min(${sizes().footer}px, 40%)) ${right()} 0% 0%` };
    return null;
  }
  const area = {
    over(item: DragItem, point: Point) {
      const next = landingFor(item, point);
      setLanding(() => next);
      return next !== null;
    },
    leave: () => setLanding(() => null),
    drop(item: DragItem, point: Point) {
      const at = landingFor(item, point);
      if (at?.side === "tabs") { opened = false; unpinTo(item.id); }
      else if (at) pinTo(item.id, at.side, at.at);
    },
  };

  // The one line between the chat and what is right of it: the preview, or the column.
  const wide = () => previewUp() ? "preview" as const : "sidebar_right" as const;
  const [resizing, setResizing] = createSignal(false);
  let drag: { pointer: number; origin: number; width: number; key: "preview" | "sidebar_right"; start: number } | undefined;
  function startResize(e: PointerEvent) {
    if (drag || e.button !== 0) return;
    drag = { pointer: e.pointerId, origin: e.clientX, width: Math.max(1, root.clientWidth), key: wide(), start: sizes()[wide()] };
    setResizing(() => true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function moveResize(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const next = drag.start - (e.clientX - drag.origin) * 100 / drag.width;
    resize(drag.key, Math.abs(next - 50) < SNAP ? 50 : next);
  }
  function endResize(e: PointerEvent, cancel = false) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (cancel) resize(drag.key, drag.start);
    keepSizes();
    drag = undefined;
    setResizing(() => false);
  }
  function resizeKeyDown(e: KeyboardEvent) {
    const way = e.key === "ArrowLeft" ? 2 : e.key === "ArrowRight" ? -2 : 0;
    if (!way) return;
    e.preventDefault();
    resize(wide(), sizes()[wide()] + way);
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
        if (!height) {
          height = root.clientHeight || 1;
          moving = [...boxes("chat"), ...boxes("column")];
          for (const el of moving) el.dataset.sliding = "vertical";
        }
        progress = Math.min(1, Math.max(0, (opening ? 0 : 1) - offset / height));
        slide.schedule(paint);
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
        if (opening ? node.scrollHeight - node.clientHeight - node.scrollTop > 2 : node.scrollTop > 0) return false;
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
    if (!props.compact || !props.active || !previews() || !(e.target instanceof Element)) return;
    const from = page();
    if (from === "chat" && terminal()) return;
    const surface = e.target.closest(`[data-page=${from}]`);
    if (!surface || !canPullFrom(e, surface)) return;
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
        if (open) previews()?.show();
        else previews()?.hide();
      },
    });
  }

  return <div ref={el => { root = el; dropArea(el, "stageSides", area); }} class={css.stage}
    data-resizing={resizing() ? "" : undefined}
    data-column={columnUp() ? "" : undefined} data-preview={props.compact && previewUp() ? "" : undefined}
    onTouchStart={beginDrag} onTouchMove={moveDrag} onTouchEnd={endDrag} onTouchCancel={endDrag}>
    <For each={props.tabs}>{tab =>
      <Room tab={tab} compact={props.compact} shown={tab === props.shown} active={props.active} page={page()} aside={aside()}
        isTerminal={props.isTerminal(tab)} home={props.folderOf(tab)} chatInset={chatInset()}
        enter={room => { rooms.set(tab, room); setKnown(n => n + 1); }}
        leave={() => { rooms.delete(tab); }}
        onTyping={on => setTyping(() => on)} onPin={pinTo} onAddWorkspace={props.onAddWorkspace}>
        {room => props.children(tab, room)}
      </Room>}
    </For>
    <Show when={props.shown === null}><Box page="chat" inset={chatInset()}>{props.empty}</Box></Show>
    <For each={panes()}>{id => {
      const side = createMemo((): PaneSide => { const place = viewOf(id)?.place; return place && "side" in place ? place.side : "sidebar_right"; });
      const on = (): Page => side() === "sidebar_right" ? "column" : "chat";
      const covered = () => !props.compact && side() === "sidebar_right" && previewUp();
      /** Pinned for another scene or under another view, or no chat on screen has the line it stands in. */
      const nowhere = () => !pinned(side()).some(v => v.id === id) || (side() === "composer" && !composerSlot());
      const away = () => nowhere() || props.compact && ((side() === "footer" && typing()) || page() !== on());
      return <Box page={on()} inset={pinInset(id)} covered={covered() || nowhere() || (props.compact && side() === "footer" && typing())} inert={away()}>
        <Firewall label="고정 패널">
          <PinPane id={id} side={side()} shown={props.active && !covered() && !away()} home={props.shown === null ? null : props.folderOf(props.shown)}
            previews={previews()} onUnpin={id => unpinTo(id)} onAddWorkspace={props.onAddWorkspace} />
        </Firewall>
      </Box>;
    }}</For>
    <Show when={!props.compact && (previewUp() || column().length)}>
      <Divider at={right()} label={previewUp() ? "미리보기 너비 조정" : "오른쪽 패널 너비 조정"} value={sizes()[wide()]} limits={LIMITS[wide()]} resizing={resizing()}
        onPointerDown={startResize} onPointerMove={moveResize} onPointerEnd={endResize}
        onLevel={() => { resize(wide(), firstSize(wide())); keepSizes(); }} onKeyDown={resizeKeyDown} />
    </Show>
    <Show when={landing()}>{at => <Landed inset={at().inset} />}</Show>
    <Show when={props.active}><PinHandle /></Show>
  </div>;
}

/** One box of the stage, at `inset`. */
function Box(props: {
  page: Page; inset: string; hidden?: boolean; covered?: boolean; inert?: boolean; children: JSX.Element;
  onFocusIn?: (e: FocusEvent) => void; onFocusOut?: (e: FocusEvent) => void;
}) {
  let box!: HTMLDivElement;
  createEffect(() => props.inset, inset => { box.style.inset = inset; });
  // The right-hand pages answer to their own drags, not the sidebar's.
  return <div ref={box} class={css.box} data-page={props.page} data-gesture={props.page === "chat" ? undefined : ""} hidden={props.hidden}
    data-covered={props.covered ? "" : undefined} inert={props.inert}
    onFocusIn={e => props.onFocusIn?.(e)} onFocusOut={e => props.onFocusOut?.(e)}>{props.children}</div>;
}

function Landed(props: { inset: string }) {
  let box!: HTMLDivElement;
  createEffect(() => props.inset, inset => { box.style.inset = inset; });
  return <div ref={box} class={css.landing} aria-hidden="true" />;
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

const writes = (target: EventTarget | null) => target instanceof HTMLElement && target.matches("input, textarea, [contenteditable=true]");

/** A session tab: its chat or terminal, and its preview. */
function Room(props: {
  tab: string; compact: boolean; shown: boolean; active: boolean; page: Page; isTerminal: boolean;
  home: string | null; chatInset: string;
  /** The preview is out of the way of a drag. */
  aside: boolean;
  enter: (room: StageRoom) => void; leave: () => void;
  onTyping: (on: boolean) => void;
  onPin: (id: string, side: PaneSide) => void;
  onAddWorkspace?: (path: string, name: string) => void;
  children: (room: SessionPreviews) => JSX.Element;
}) {
  const tab = props.tab;
  const room = sessionPreviews(tab, {
    resolve: target => props.isTerminal ? openTarget(tab, target) : openAgentLink(tab, target),
    base: () => props.home,
  });
  let back = room.hide;
  onSettled(() => {
    props.enter({ ...room, back: () => back() });
    return () => { props.leave(); room.end(); };
  });
  const up = room.visible;
  const count = () => room.tabs().length;
  const label = () => `미리보기 펼치기, 열린 탭 ${count()}개`;

  // Desktop: animate the folded pill expanding/shrinking leftward from a circle as it opens or its tab count changes.
  let reopen: HTMLButtonElement | undefined, reopenWidth: number | undefined;
  createEffect(() => [!props.compact && !up() && props.shown, count()] as const, ([folded]) => {
    if (!folded) { reopenWidth = undefined; return; }
    requestAnimationFrame(() => {
      if (!reopen?.isConnected) return;
      const to = reopen.offsetWidth;
      const from = reopenWidth ?? reopen.offsetHeight;
      reopenWidth = to;
      if (from !== to && !shouldReduceMotion()) reopen.animate([{ width: `${from}px` }, { width: `${to}px` }], { ...animation.expand });
    });
  });

  return <>
    <Box page="chat" inset={props.chatInset} hidden={!props.shown} inert={props.compact && props.page !== "chat"}
      onFocusIn={e => { if (writes(e.target)) props.onTyping(true); }} onFocusOut={() => props.onTyping(false)}>
      <div class={css.chat}>{props.children(room)}</div>
      <Show when={props.compact} fallback={
        <Show when={!up()}>
          <button ref={el => { reopen = el; }} type="button" class={css.reopen} data-count={count() ? "yes" : undefined}
            aria-label={label()} data-tip="미리보기 펼치기" onClick={room.show}>
            <ChevronLeft aria-hidden="true" />
            <Show when={count()}>{n => <span>{n()}</span>}</Show>
          </button>
        </Show>}>
        <div class={css.badge}><TabCount count={count()} label={label()} onClick={room.show} /></div>
      </Show>
    </Box>
    <Show when={props.compact || up()}>
      <PreviewBox compact={props.compact} hidden={!props.shown} covered={props.aside} inert={!up()}>
        <PreviewPane compact={props.compact} previews={room} home={props.home} shown={props.shown && props.active && up()}
          bindBack={handler => { back = handler; }}
          onPin={props.onPin} onAddWorkspace={props.onAddWorkspace} />
      </PreviewBox>
    </Show>
  </>;
}

function PreviewBox(props: { compact: boolean; hidden: boolean; covered: boolean; inert: boolean; children: JSX.Element }) {
  return <Box page="preview" inset={props.compact ? "0px" : `0% 0% 0% ${100 - sizes().preview}%`} hidden={props.hidden} covered={props.covered} inert={props.inert}>{props.children}</Box>;
}
