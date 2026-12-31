import Check from "@lucide/solid/icons/check";
import SlidersHorizontal from "@lucide/solid/icons/sliders-horizontal";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { claimGesture, suppressNextClick, type GestureClaim } from "../../../shared/interactions/gesture";
import { placeSheet } from "../../../shared/interactions/sheetPlace";
import { attachSheetPull, type SheetPullHandle } from "../../../shared/interactions/sheetPull";
import { shouldReduceMotion } from "../../../shared/state/settings";
import { responsive } from "../../../shared/tokens/responsive";
import * as css from "./SessionOptionsSheet.css";

export interface SessionOptionChoice {
  value: string;
  label: string;
  description?: string;
}

export interface SessionOptionTab {
  id: string;
  label: string;
  description?: string;
  current: string;
  disabled?: boolean;
  choices: readonly SessionOptionChoice[];
  pick: (value: string) => void;
}

const SWIPE_SLOP = 12;
const SWIPE_VELOCITY = 0.3;
const SWIPE_RATIO = 0.25;

/** Tabbed glass sheet for secondary ACP session options (everything except model, effort, and permission mode),
 * modeled after QuestionSheet with horizontal tab switching and mobile pull-down dismissal. */
export function SessionOptionsSheet(props: {
  tabs: readonly SessionOptionTab[];
  anchor: () => HTMLElement;
  bind: (open: () => void) => void;
}) {
  let sheet!: HTMLDialogElement;
  let viewport!: HTMLDivElement;
  let track!: HTMLDivElement;
  let pullHandle: SheetPullHandle | undefined;
  const compactMedia = window.matchMedia(responsive.compact);

  const [selected, setSelected] = createSignal(0);
  const active = createMemo(() => Math.min(selected(), Math.max(0, props.tabs.length - 1)),
    { name: "SessionOptionsSheet.active" });
  const [dragging, setDragging] = createSignal(false);
  const multi = () => props.tabs.length > 1;

  function setDragPx(px: number) {
    track?.style.setProperty(css.dragOffset, `${px}px`);
  }

  function go(index: number) {
    const count = props.tabs.length;
    if (!count) return;
    setSelected(() => Math.max(0, Math.min(count - 1, index)));
  }

  function close() {
    if (!sheet.open) return;
    if (pullHandle) pullHandle.dismiss();
    else sheet.close();
  }

  function open() {
    if (!props.tabs.length || sheet.open) return;
    pullHandle?.reset();
    sheet.showModal();
    if (!compactMedia.matches) placeSheet(sheet, props.anchor());
  }

  props.bind(open);

  createEffect(active, index => {
    track.style.setProperty(css.tabIndex, String(index));
  });

  onSettled(() => {
    pullHandle = attachSheetPull(sheet, {
      enabled: () => compactMedia.matches,
      onDismiss: () => sheet.close(),
      reducedMotion: shouldReduceMotion,
    });
    const onResize = () => {
      if (sheet.open && !compactMedia.matches) placeSheet(sheet, props.anchor());
    };
    window.addEventListener("resize", onResize);
    return () => {
      pullHandle?.stop();
      pullHandle = undefined;
      window.removeEventListener("resize", onResize);
      if (sheet.open) sheet.close();
    };
  });

  // Horizontal touch swipe between option tabs.
  let touchId: number | null = null;
  let swipeState: "idle" | "undecided" | "swiping" | "vertical" = "idle";
  let swipeClaim: GestureClaim | null = null;
  let startX = 0, startY = 0, startAt = 0, lastDx = 0;

  function onTouchStart(e: TouchEvent) {
    if (!multi() || e.touches.length !== 1) return;
    const t = e.touches[0]!;
    touchId = t.identifier;
    swipeState = "undecided";
    startX = t.clientX;
    startY = t.clientY;
    startAt = e.timeStamp;
    lastDx = 0;
  }

  function onTouchMove(e: TouchEvent) {
    if (swipeState === "idle" || swipeState === "vertical") return;
    const t = [...e.touches].find(item => item.identifier === touchId);
    if (!t) return;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (swipeState === "undecided") {
      if (Math.hypot(dx, dy) < SWIPE_SLOP) return;
      if (Math.abs(dx) <= Math.abs(dy)) {
        swipeState = "vertical";
        return;
      }
      swipeClaim = claimGesture();
      if (!swipeClaim) {
        swipeState = "vertical";
        return;
      }
      swipeState = "swiping";
      setDragging(() => true);
    }
    e.preventDefault();
    const atStart = active() === 0 && dx > 0;
    const atEnd = active() === props.tabs.length - 1 && dx < 0;
    lastDx = (atStart || atEnd) ? dx * 0.28 : dx;
    setDragPx(lastDx);
  }

  function finishSwipe(commit: boolean, timeStamp: number) {
    if (swipeState === "swiping") {
      let target = active();
      if (commit && viewport) {
        const width = viewport.clientWidth || 1;
        const speed = Math.abs(lastDx) / Math.max(1, timeStamp - startAt);
        if (Math.abs(lastDx) > width * SWIPE_RATIO || speed > SWIPE_VELOCITY) {
          target = lastDx < 0 ? active() + 1 : active() - 1;
        }
      }
      suppressNextClick();
      setDragging(() => false);
      setDragPx(0);
      if (target !== active()) go(target);
    }
    swipeClaim?.release();
    swipeClaim = null;
    touchId = null;
    swipeState = "idle";
  }

  return <dialog ref={el => { sheet = el; }} class={css.sheet} aria-label="세션 옵션"
    onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === sheet) close(); }}>
    <div class={css.grabber} aria-hidden="true" />
    <div class={css.header}>
      <div class={css.heading}>
        <span class={css.headerIcon} aria-hidden="true"><SlidersHorizontal /></span>
        <strong class={css.title}>{multi() ? "세션 옵션" : (props.tabs[0]?.label ?? "세션 옵션")}</strong>
      </div>
      <button type="button" class={css.close} aria-label="닫기" data-tip="닫기" onClick={close}>
        <X aria-hidden="true" />
      </button>
    </div>

    <Show when={multi()}>
      <div class={css.tabs} role="tablist" aria-label="옵션 종류">
        <For each={props.tabs} keyed={item => item.id}>{(item, idx) =>
          <button type="button" role="tab" class={css.tab}
            aria-selected={active() === idx() ? "true" : "false"}
            onClick={() => go(idx())}>
            {item().label}
          </button>}
        </For>
      </div>
    </Show>

    <div ref={el => { viewport = el; }} class={css.viewport}
      onTouchStart={onTouchStart} onTouchMove={onTouchMove}
      onTouchEnd={e => finishSwipe(true, e.timeStamp)} onTouchCancel={e => finishSwipe(false, e.timeStamp)}>
      <div ref={el => { track = el; }} class={css.track} data-dragging={dragging() ? "true" : undefined}>
        <For each={props.tabs} keyed={item => item.id}>{(item, idx) =>
          <div class={css.slide} role="radiogroup" aria-label={item().label}
            aria-hidden={active() === idx() ? undefined : "true"}>
            <Show when={item().description}>{desc => <p class={css.description}>{desc()}</p>}</Show>
            <div class={css.options}>
              <For each={item().choices} keyed={opt => opt.value}>{opt => {
                const picked = () => item().current === opt().value;
                return <button type="button" role="radio" class={css.choice}
                  aria-checked={picked() ? "true" : "false"}
                  disabled={item().disabled}
                  onClick={() => {
                    if (!picked()) item().pick(opt().value);
                  }}>
                  <span class={css.choiceBody}>
                    <span>{opt().label}</span>
                    <Show when={opt().description}>{note => <span class={css.choiceNote}>{note()}</span>}</Show>
                  </span>
                  <span class={css.check} aria-hidden="true"><Check /></span>
                </button>;
              }}</For>
            </div>
          </div>}
        </For>
      </div>
    </div>
  </dialog>;
}
