import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createMemo, createSignal, For } from "solid-js";
import * as css from "./CyclePicker.css";

const SWIPE_SLOP = 8;
const SWIPE_THRESHOLD = 24;
const MAX_OFFSET = 18;

function wrapIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return ((index % count) + count) % count;
}

/**
 * Flat inline item selector (`< {$label} >`) that replaces dropdowns for short option lists.
 * Supports focus + arrow keys, chevron clicks, and horizontal swipe gestures.
 */
export function CyclePicker(props: {
  label?: string;
  "aria-labelledby"?: string;
  options: readonly { value: string; label: string }[];
  value: string;
  pick: (value: string) => void;
  disabled?: boolean;
  loop?: boolean;
}) {
  let rootEl!: HTMLDivElement;
  let viewportEl!: HTMLDivElement;
  const [swiping, setSwiping] = createSignal(false);

  // Live drag state outside signals to avoid batched signal re-reads (UI 4-2).
  let activePointer: number | null = null;
  let originX = 0;
  let originY = 0;
  let axis: "pending" | "x" | "y" = "pending";
  let stepped = false;

  const loop = () => props.loop ?? true;

  const activeIndex = createMemo(() => {
    const idx = props.options.findIndex(o => o.value === props.value);
    return idx >= 0 ? idx : 0;
  }, { name: "CyclePicker.activeIndex" });

  const currentLabel = () => props.options[activeIndex()]?.label ?? "";
  const canPrev = () => !props.disabled && props.options.length > 1 && (loop() || activeIndex() > 0);
  const canNext = () => !props.disabled && props.options.length > 1 && (loop() || activeIndex() < props.options.length - 1);

  function setOffset(px: number) {
    const active = viewportEl?.querySelector<HTMLElement>("[data-active]");
    active?.style.setProperty("--cycle-x", `${px.toFixed(1)}px`);
  }

  function step(delta: -1 | 1) {
    const list = props.options;
    if (props.disabled || list.length <= 1) return;
    const raw = activeIndex() + delta;
    const nextIdx = loop() ? wrapIndex(raw, list.length) : Math.max(0, Math.min(list.length - 1, raw));
    const target = list[nextIdx];
    if (target && target.value !== props.value) props.pick(target.value);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (props.disabled) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      step(1);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = props.options[0];
      if (first && first.value !== props.value) props.pick(first.value);
    } else if (e.key === "End") {
      e.preventDefault();
      const last = props.options[props.options.length - 1];
      if (last && last.value !== props.value) props.pick(last.value);
    }
  }

  function onPointerDown(e: PointerEvent) {
    if (props.disabled || e.button !== 0 || activePointer !== null) return;
    activePointer = e.pointerId;
    originX = e.clientX;
    originY = e.clientY;
    axis = "pending";
    stepped = false;
    viewportEl.setPointerCapture(e.pointerId);
    rootEl.focus({ preventScroll: true });
  }

  function onPointerMove(e: PointerEvent) {
    if (activePointer !== e.pointerId || axis === "y") return;
    const dx = e.clientX - originX;
    const dy = e.clientY - originY;
    if (axis === "pending") {
      if (Math.hypot(dx, dy) < SWIPE_SLOP) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        axis = "y";
        return;
      }
      axis = "x";
      setSwiping(() => true);
    }
    if (stepped) return;
    const clamped = Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, dx * 0.6));
    setOffset(clamped);
    if (Math.abs(dx) >= SWIPE_THRESHOLD) {
      stepped = true;
      setOffset(0);
      setSwiping(() => false);
      // Swiping left advances to next (+1); swiping right goes to previous (-1).
      step(dx < 0 ? 1 : -1);
    }
  }

  function endSwipe(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    axis = "pending";
    stepped = false;
    setSwiping(() => false);
    setOffset(0);
  }

  return (
    <div
      ref={rootEl}
      class={css.picker}
      role="spinbutton"
      tabindex={props.disabled ? -1 : 0}
      aria-label={props["aria-labelledby"] ? undefined : props.label}
      aria-labelledby={props["aria-labelledby"]}
      aria-disabled={props.disabled ? "true" : undefined}
      aria-valuemin={1}
      aria-valuemax={Math.max(1, props.options.length)}
      aria-valuenow={activeIndex() + 1}
      aria-valuetext={currentLabel()}
      data-gesture=""
      data-swiping={swiping() ? "" : undefined}
      onKeyDown={onKeyDown}
    >
      <button
        type="button"
        class={css.chevron}
        tabindex={-1}
        disabled={!canPrev()}
        aria-label="이전 항목"
        onClick={() => { rootEl.focus({ preventScroll: true }); step(-1); }}
      >
        <ChevronLeft aria-hidden="true" />
      </button>

      <div
        ref={viewportEl}
        class={css.viewport}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endSwipe}
        onPointerCancel={endSwipe}
        onLostPointerCapture={endSwipe}
      >
        <For each={props.options} keyed={o => o.value}>{opt => (
          <span
            class={css.option}
            data-active={opt().value === props.value ? "" : undefined}
            aria-hidden={opt().value === props.value ? undefined : "true"}
          >
            {opt().label}
          </span>
        )}</For>
      </div>

      <button
        type="button"
        class={css.chevron}
        tabindex={-1}
        disabled={!canNext()}
        aria-label="다음 항목"
        onClick={() => { rootEl.focus({ preventScroll: true }); step(1); }}
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );
}
