import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import { createMemo, createSignal, onSettled } from "solid-js";
import { SCREENS, type Screen } from "./ScreenNav";
import * as css from "./ScreenPager.css";

type Dir = -1 | 0 | 1;

const HOLD_REPEAT_MS = 450;
const SNAP_MS = 270;

function wrapIndex(index: number, count: number): number {
  if (count <= 0) return 0;
  return ((index % count) + count) % count;
}

/**
 * Circular list-driven center Gravity Snap joystick (`<  ·  >`) placed at the bottom of the sidebar.
 * Idle stays visually empty; hovering reveals a quiet magnetic orb, pulling stretches it with a
 * 1px tension tether, and crossing the threshold snaps the orb into the target chevron.
 */
export function ScreenPager(props: {
  screen: Screen;
  select: (screen: Screen) => void;
}) {
  let trackEl!: HTMLDivElement;
  let fieldEl!: HTMLSpanElement;
  const [dragging, setDragging] = createSignal(false);
  const [pullDir, setPullDir] = createSignal<Dir>(0);
  const [armed, setArmed] = createSignal(false);

  // Live drag state outside signals to avoid batched signal re-reads (UI 4-2).
  let activePointer: number | null = null;
  let originX = 0;
  let lastClamped = 0;
  let maxPull = 0;
  let dragIndex = 0;
  let repeatDir: Dir = 0;
  let repeatTimer: number | undefined;
  let snapTimer: number | undefined;
  let lastDir: Dir = 0;
  let lastArmed = false;

  function stopRepeat() {
    if (repeatTimer !== undefined) {
      window.clearInterval(repeatTimer);
      repeatTimer = undefined;
    }
    repeatDir = 0;
  }

  function clearSnap() {
    if (snapTimer !== undefined) {
      window.clearTimeout(snapTimer);
      snapTimer = undefined;
    }
    if (trackEl) delete trackEl.dataset.snap;
  }

  onSettled(() => () => {
    stopRepeat();
    clearSnap();
  });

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

  function setFieldState(px: number, mag: number) {
    lastClamped = px;
    if (!fieldEl) return;
    fieldEl.style.setProperty("--joy-x", `${px.toFixed(1)}px`);
    fieldEl.style.setProperty("--joy-dist", `${Math.abs(px).toFixed(1)}px`);
    fieldEl.style.setProperty("--joy-mag", mag.toFixed(3));
  }

  function fireSnap(dir: -1 | 1, fromPx = lastClamped) {
    if (!trackEl) return;
    if (snapTimer !== undefined) window.clearTimeout(snapTimer);
    fieldEl?.style.setProperty("--snap-from", `${fromPx.toFixed(1)}px`);
    delete trackEl.dataset.snap;
    // Force reflow so consecutive snaps in the same direction restart cleanly.
    void trackEl.offsetWidth;
    trackEl.dataset.snap = String(dir);
    snapTimer = window.setTimeout(() => {
      snapTimer = undefined;
      if (trackEl) delete trackEl.dataset.snap;
    }, SNAP_MS);
  }

  function updatePullDir(dir: Dir) {
    if (lastDir === dir) return;
    lastDir = dir;
    setPullDir(() => dir);
  }

  function updateArmed(next: boolean) {
    if (lastArmed === next) return;
    lastArmed = next;
    setArmed(() => next);
  }

  function stepBy(delta: -1 | 1) {
    if (!canCycle) return;
    const target = SCREENS[wrapIndex(activeIndex() + delta, SCREENS.length)];
    if (target) {
      fireSnap(delta, 0);
      props.select(target.id);
    }
  }

  function stepDrag(dir: -1 | 1) {
    dragIndex = wrapIndex(dragIndex + dir, SCREENS.length);
    const target = SCREENS[dragIndex];
    if (target) {
      fireSnap(dir);
      props.select(target.id);
    }
  }

  function onPointerDown(e: PointerEvent) {
    if (!canCycle || e.button !== 0 || activePointer !== null) return;
    delete trackEl.dataset.released;
    activePointer = e.pointerId;
    originX = e.clientX;
    dragIndex = activeIndex();
    stopRepeat();
    maxPull = Math.max(16, trackEl.clientWidth * 0.28);
    trackEl.setPointerCapture(e.pointerId);
    setDragging(() => true);
  }

  function onPointerMove(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    const rawDx = e.clientX - originX;
    const dir: Dir = rawDx < 0 ? -1 : rawDx > 0 ? 1 : 0;
    const clamped = Math.max(-maxPull, Math.min(maxPull, rawDx));
    const threshold = Math.max(14, maxPull * 0.65);
    const mag = Math.min(1, Math.abs(rawDx) / threshold);
    setFieldState(clamped, mag);

    const activeDir: Dir = Math.abs(rawDx) >= threshold ? dir : 0;
    updateArmed(activeDir !== 0);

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
    trackEl.dataset.released = "";
    setDragging(() => false);
    updatePullDir(0);
    updateArmed(false);
    setFieldState(0, 0);
  }

  function onPointerLeave() {
    if (trackEl) delete trackEl.dataset.released;
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "ArrowLeft") { e.preventDefault(); stepBy(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); stepBy(1); }
    else if (e.key === "Home") { e.preventDefault(); if (SCREENS[0]) { fireSnap(-1, 0); props.select(SCREENS[0].id); } }
    else if (e.key === "End") {
      e.preventDefault();
      const last = SCREENS[SCREENS.length - 1];
      if (last) { fireSnap(1, 0); props.select(last.id); }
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
        data-dir={pullDir() !== 0 ? String(pullDir()) : undefined}
        data-armed={armed() ? "" : undefined}
        onTouchStart={e => e.stopPropagation()}
        onPointerLeave={onPointerLeave}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
        onKeyDown={onKeyDown}
      >
        <span ref={fieldEl} class={css.field} aria-hidden="true">
          <span class={css.ring} />
          <span class={css.tether} />
          <span class={css.orb} />
        </span>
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
