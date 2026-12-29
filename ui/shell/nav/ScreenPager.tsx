import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createMemo, createSignal, onSettled } from "solid-js";
import { SCREENS, type Screen } from "./ScreenNav";
import * as css from "./ScreenPager.css";

type Dir = -1 | 0 | 1;

const HOLD_REPEAT_MS = 450;

function wrapIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return ((index % count) + count) % count;
}

/**
 * Circular list-driven center joystick (`<  ㅁ  >`) placed at the bottom of the sidebar.
 * Pulling the handle left/right or clicking the chevrons wraps through `SCREENS`,
 * holding past the threshold repeats on an interval, and releasing springs the handle back to center.
 */
export function ScreenPager(props: {
  screen: Screen;
  select: (screen: Screen) => void;
}) {
  let trackEl!: HTMLDivElement;
  let handleEl!: HTMLSpanElement;
  const [dragging, setDragging] = createSignal(false);
  const [pullDir, setPullDir] = createSignal<Dir>(0);

  // Live drag state outside signals to avoid batched signal re-reads (UI 4-2).
  let activePointer: number | null = null;
  let originX = 0;
  let maxPull = 0;
  let dragIndex = 0;
  let repeatDir: Dir = 0;
  let repeatTimer: number | undefined;
  let lastDir: Dir = 0;

  function stopRepeat() {
    if (repeatTimer !== undefined) {
      window.clearInterval(repeatTimer);
      repeatTimer = undefined;
    }
    repeatDir = 0;
  }

  onSettled(() => stopRepeat);

  const activeIndex = createMemo(() => {
    const idx = SCREENS.findIndex(item => item.id === props.screen);
    return idx >= 0 ? idx : 0;
  }, { name: "ScreenPager.activeIndex" });

  const canCycle = SCREENS.length > 1;
  const prevScreen = () => canCycle ? (SCREENS[wrapIndex(activeIndex() - 1, SCREENS.length)] ?? null) : null;
  const nextScreen = () => canCycle ? (SCREENS[wrapIndex(activeIndex() + 1, SCREENS.length)] ?? null) : null;
  const prevLabel = () => {
    const prev = prevScreen();
    return prev ? `이전 화면: ${prev.label}` : "이전 화면 없음";
  };
  const nextLabel = () => {
    const next = nextScreen();
    return next ? `다음 화면: ${next.label}` : "다음 화면 없음";
  };

  function setOffset(px: number) {
    handleEl?.style.setProperty("--joy-x", `${px.toFixed(1)}px`);
  }

  function updatePullDir(dir: Dir) {
    if (lastDir === dir) return;
    lastDir = dir;
    setPullDir(() => dir);
  }

  function stepBy(delta: -1 | 1) {
    if (!canCycle) return;
    const target = SCREENS[wrapIndex(activeIndex() + delta, SCREENS.length)];
    if (target) props.select(target.id);
  }

  function stepDrag(dir: -1 | 1) {
    dragIndex = wrapIndex(dragIndex + dir, SCREENS.length);
    const target = SCREENS[dragIndex];
    if (target) props.select(target.id);
  }

  function onPointerDown(e: PointerEvent) {
    if (!canCycle || e.button !== 0 || activePointer !== null) return;
    activePointer = e.pointerId;
    originX = e.clientX;
    dragIndex = activeIndex();
    stopRepeat();
    maxPull = Math.max(0, (trackEl.clientWidth - handleEl.offsetWidth) / 2);
    trackEl.setPointerCapture(e.pointerId);
    setDragging(() => true);
  }

  function onPointerMove(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    const rawDx = e.clientX - originX;
    const dir: Dir = rawDx < 0 ? -1 : rawDx > 0 ? 1 : 0;
    const clamped = Math.max(-maxPull, Math.min(maxPull, rawDx));
    setOffset(clamped);

    const threshold = Math.max(14, maxPull * 0.65);
    const activeDir: Dir = Math.abs(rawDx) >= threshold ? dir : 0;

    if (activeDir !== repeatDir) {
      stopRepeat();
      if (activeDir !== 0) {
        repeatDir = activeDir;
        stepDrag(activeDir);
        repeatTimer = window.setInterval(() => {
          if (activePointer === null || repeatDir === 0) {
            stopRepeat();
            return;
          }
          stepDrag(repeatDir);
        }, HOLD_REPEAT_MS);
      }
    }

    updatePullDir(Math.abs(rawDx) >= 4 ? dir : 0);
  }

  function endDrag(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    activePointer = null;
    stopRepeat();
    setDragging(() => false);
    updatePullDir(0);
    setOffset(0);
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowLeft") { e.preventDefault(); stepBy(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stepBy(1); }
    else if (e.key === "Home") { e.preventDefault(); if (SCREENS[0]) props.select(SCREENS[0].id); }
    else if (e.key === "End") {
      e.preventDefault();
      const last = SCREENS[SCREENS.length - 1];
      if (last) props.select(last.id);
    }
  }

  return (
    <div class={css.pager} role="group" aria-label="화면 전환 페이저">
      <button
        type="button"
        class={css.chevron}
        disabled={!prevScreen()}
        data-pulling={pullDir() === -1 ? "" : undefined}
        aria-label={prevLabel()}
        data-tip={prevScreen()?.label}
        onClick={() => stepBy(-1)}
      >
        <ChevronLeft aria-hidden="true" />
      </button>

      <div
        ref={trackEl}
        class={css.track}
        role="slider"
        tabindex={0}
        aria-label="화면 전환 조이스틱"
        aria-valuemin={1}
        aria-valuemax={SCREENS.length}
        aria-valuenow={activeIndex() + 1}
        aria-valuetext={SCREENS[activeIndex()]?.label}
        data-dragging={dragging() ? "" : undefined}
        onTouchStart={e => e.stopPropagation()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
      >
        <span ref={handleEl} class={css.handle} aria-hidden="true" />
      </div>

      <button
        type="button"
        class={css.chevron}
        disabled={!nextScreen()}
        data-pulling={pullDir() === 1 ? "" : undefined}
        aria-label={nextLabel()}
        data-tip={nextScreen()?.label}
        onClick={() => stepBy(1)}
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );
}
