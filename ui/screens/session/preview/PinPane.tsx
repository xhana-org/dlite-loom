import ArrowLeft from "@lucide/solid/icons/arrow-left";
import ArrowRight from "@lucide/solid/icons/arrow-right";
import Ellipsis from "@lucide/solid/icons/ellipsis";
import Pin from "@lucide/solid/icons/pin";
import RotateCw from "@lucide/solid/icons/rotate-cw";
import X from "@lucide/solid/icons/x";
import { createMemo, createSignal, Show } from "solid-js";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildPinMenu, buildViewMenu } from "../../../shared/interactions/menus";
import { firstSize, keepSizes, resize, sizes } from "../state/dockSizes";
import { barred } from "../state/pinFocus";
import { addressOf, titleOf } from "../state/previewView";
import type { PaneSide, StageSide } from "../../../services/workspaces";
import { aim, audienceOf, canPin, canStep, close, pinned, reload, share, shownSessionId, step, viewOf, type Reach, type SessionPreviews } from "../state/views";
import { createTimeline } from "./DiffTimeline";
import { ViewBody } from "./ViewBody";
import { operable, PluginButton, ViewIcon } from "./ViewLabel";
import * as css from "./PinPane.css";

/** Where the pin keeps the view, as its button says. */
const REACH: Record<Reach, string> = { all: "모든 화면에 고정됨", workspace: "현재 워크스페이스에 고정됨", session: "현재 화면에만 고정됨" };

/** A view pinned beside the chat, for as many sessions as its pin says; its handle is PinHandle.tsx. */
export function PinPane(props: {
  id: string;
  side: PaneSide;
  shown: boolean;
  /** The shown session's folder, which a pinned `diff` follows. */
  home: string | null;
  previews: SessionPreviews | null;
  onUnpin: (id: string) => void;
  onAddWorkspace?: (path: string, name: string) => void;
}) {
  let pane!: HTMLElement;
  const open = createMemo(() => viewOf(props.id), { name: "PinPane.open" });
  const view = () => open()?.view ?? { kind: "blank" as const };
  const timeline = createTimeline(() => view().kind === "diff" ? props.home : null);

  /** The one below in the right column, whose height the lower edge trades with. */
  const below = createMemo(() => {
    if (props.side !== "sidebar_right") return null;
    const column = pinned("sidebar_right");
    return column[column.findIndex(v => v.id === props.id) + 1] ?? null;
  }, { name: "PinPane.below" });

  const [resizing, setResizing] = createSignal(false);
  let drag: { pointer: number; move: (dy: number) => void; undo: () => void; from: number } | undefined;
  function startResize(e: PointerEvent) {
    if (drag || e.button !== 0) return;
    const side = props.side as StageSide, next = below();
    if (side === "sidebar_right") {
      if (!next) return;
      const mine = open()!.weight, both = mine + next.weight;
      // The two boxes' height, by what this one's share of it is now.
      const height = pane.offsetHeight * both / mine;
      const set = (part: number) => share(props.id, next.id, part);
      drag = { pointer: e.pointerId, from: e.clientY, move: dy => set(mine / both + dy / height), undo: () => set(mine / both) };
    } else {
      const start = pane.offsetHeight, kept = sizes()[side], way = side === "header" ? 1 : -1;
      drag = { pointer: e.pointerId, from: e.clientY, move: dy => resize(side, start + dy * way), undo: () => resize(side, kept) };
    }
    setResizing(() => true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function endResize(e: PointerEvent, cancel = false) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (cancel) drag.undo();
    drag = undefined;
    keepSizes();
    setResizing(() => false);
  }
  function nudge(e: KeyboardEvent) {
    const way = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!way) return;
    e.preventDefault();
    const side = props.side as StageSide, next = below();
    if (side !== "sidebar_right") { resize(side, sizes()[side] + way * (side === "header" ? 12 : -12)); keepSizes(); }
    else if (next) share(props.id, next.id, open()!.weight / (open()!.weight + next.weight) + way * 0.03);
  }
  function level() {
    const side = props.side as StageSide, next = below();
    if (side !== "sidebar_right") { resize(side, firstSize(side)); keepSizes(); }
    else if (next) share(props.id, next.id, 0.5);
  }
  const Edge = () => <button type="button" class={css.edge} role="separator" aria-orientation="horizontal"
    aria-label="높이 조정" data-resizing={resizing() ? "" : undefined}
    onPointerDown={startResize} onPointerMove={e => { if (drag?.pointer === e.pointerId) drag.move(e.clientY - drag.from); }}
    onPointerUp={e => endResize(e)} onPointerCancel={e => endResize(e, true)} onLostPointerCapture={e => endResize(e, true)}
    onDblClick={level} onKeyDown={nudge} />;

  function more(e: MouseEvent) {
    const at = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const id = props.id;
    openMenu(at.left, at.bottom, buildViewMenu({
      pinned: true, pinnable: canPin(view()), hasSession: shownSessionId() !== null,
      handlers: { pin() {}, unpin: () => props.onUnpin(id), close: () => close(id) },
    }));
  }

  const reach = () => audienceOf(open()).reach;
  function choose(e: MouseEvent) {
    const at = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const id = props.id;
    openMenu(at.left, at.bottom, buildPinMenu({
      ...audienceOf(open()), hasSession: shownSessionId() !== null,
      handlers: { reach: reach => aim(id, { reach }), role: role => aim(id, { role }) },
    }));
  }

  return <section ref={pane} class={css.pin} data-pin={props.id} data-side={props.side} tabindex={-1} aria-label={titleOf(view())}>
    <Show when={props.side === "composer"}><Edge /></Show>
    <Show when={barred() === props.id}>
      <div class={css.bar} role="toolbar" aria-label={titleOf(view())}>
        <Show when={operable(view())} fallback={<ViewIcon view={view()} />}>{name => <PluginButton name={name()} />}</Show>
        <span class={css.title} data-tip={addressOf(view())}>{titleOf(view())}</span>
        <button type="button" class={css.tool} aria-label="뒤로" data-tip="뒤로" disabled={!canStep(open(), "back")} onClick={() => step(props.id, "back")}><ArrowLeft aria-hidden="true" /></button>
        <button type="button" class={css.tool} aria-label="앞으로" data-tip="앞으로" disabled={!canStep(open(), "forward")} onClick={() => step(props.id, "forward")}><ArrowRight aria-hidden="true" /></button>
        <button type="button" class={css.tool} aria-label="새로 고침" data-tip="새로 고침" onClick={() => void reload(props.id)}><RotateCw aria-hidden="true" /></button>
        <button type="button" class={css.tool} data-reach={reach()} aria-label={REACH[reach()]} data-tip={REACH[reach()]} aria-haspopup="menu" onClick={choose}><Pin aria-hidden="true" /></button>
        <button type="button" class={css.tool} aria-label="더 보기" data-tip="더 보기" onClick={more}><Ellipsis aria-hidden="true" /></button>
        <button type="button" class={css.tool} aria-label="닫기" data-tip="닫기" onClick={() => close(props.id)}><X aria-hidden="true" /></button>
      </div>
    </Show>
    <ViewBody id={props.id} shown={props.shown} running timeline={timeline} previews={props.previews} onAddWorkspace={props.onAddWorkspace} />
    <Show when={props.side === "header" || below()}><Edge /></Show>
  </section>;
}
