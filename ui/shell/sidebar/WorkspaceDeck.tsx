import ArrowUpDown from "@lucide/solid/icons/arrow-up-down";
import Box from "@lucide/solid/icons/box";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import ChevronUp from "@lucide/solid/icons/chevron-up";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { WorkspaceEntry } from "../../services/workspaces";
import { activeHost } from "../../services/host";
import { WheelPicker, type WheelColumn } from "../../shared/components/WheelPicker";
import { dragSource, dropArea, dropZone } from "../../shared/interactions/drag";
import { claimGesture, consumeTouchEnd, isGestureClaimed, suppressNextClick, type GestureClaim } from "../../shared/interactions/gesture";
import { PRESS } from "../../shared/interactions/press";
import * as ops from "./workspaces";
import * as css from "./WorkspaceDeck.css";

const VISIBLE_ROWS = 3;
const WHEEL_THRESHOLD = 28;
const WHEEL_COOLDOWN_MS = 140;
const SWIPE_SLOP = 10;
const SWIPE_COMMIT_PX = 42;
const SWIPE_FLICK_PX_MS = 0.32;

/**
 * Shared compact workspace switcher for Git and Node screens.
 * Uses the exact same `workspaces` data as Session, rendered without fold or tabs:
 * - Desktop: 3-row viewport that animates row-by-row on wheel/step instead of free native scrolling.
 * - Mobile: 1 active workspace card; horizontal swipe cycles circularly, tap opens the WheelPicker dialog.
 */
export function WorkspaceDeck(props: {
  workspaces: readonly WorkspaceEntry[];
  activeId: string | null;
  mobile: boolean;
  subtitle: (workspace: WorkspaceEntry) => string;
  subtitleIcon?: () => JSX.Element;
  onSelect: (workspaceId: string) => void;
  onMove?: (workspaceId: string, toIndex: number) => void;
  onDropPreset?: (presetKey: string, workspaceId: string) => void;
  onHold?: (x: number, y: number, workspaceId: string) => void;
  onContextMenu?: (e: MouseEvent, workspaceId: string) => void;
}) {
  let trackEl: HTMLUListElement | undefined;
  const [windowStart, setWindowStart] = createSignal(0);
  const [mobileReorder, setMobileReorder] = createSignal(false);

  const activeIndex = createMemo(() => {
    const idx = props.workspaces.findIndex(w => w.id === props.activeId);
    return idx >= 0 ? idx : 0;
  }, { name: "WorkspaceDeck.activeIndex" });
  const activeWorkspace = createMemo(() => props.workspaces[activeIndex()], { name: "WorkspaceDeck.activeWorkspace" });
  const maxStart = createMemo(() => Math.max(0, props.workspaces.length - VISIBLE_ROWS), { name: "WorkspaceDeck.maxStart" });

  function setStep(next: number) {
    const clamped = Math.max(0, Math.min(maxStart(), next));
    setWindowStart(() => clamped);
  }

  // Exit mobile reorder mode when switching to desktop or when fewer than 2 workspaces remain.
  createEffect(() => [props.mobile, props.workspaces.length] as const, ([isMobile, count]) => {
    if (!isMobile || count <= 1) setMobileReorder(() => false);
  });

  // Keep the active workspace inside the 3-row window on desktop.
  createEffect(() => [props.mobile, activeIndex(), maxStart()] as const, ([isMobile, idx, max]) => {
    if (isMobile) return;
    setWindowStart(cur => {
      const bounded = Math.min(cur, max);
      if (idx < bounded) return idx;
      if (idx >= bounded + VISIBLE_ROWS) return Math.min(max, idx - VISIBLE_ROWS + 1);
      return bounded;
    });
  });

  createEffect(() => [windowStart(), props.mobile] as const, ([step]) => {
    trackEl?.style.setProperty("--deck-step", String(step));
  });

  // Discrete row-by-row wheel stepping (prevents trackpad inertia from skipping multiple rows at once).
  let wheelAccum = 0;
  let lastWheelStep = 0;
  function onWheel(e: WheelEvent) {
    if (maxStart() <= 0) return;
    e.preventDefault();
    const now = performance.now();
    if (now - lastWheelStep < WHEEL_COOLDOWN_MS) return;
    wheelAccum += e.deltaY;
    if (Math.abs(wheelAccum) < WHEEL_THRESHOLD) return;
    const dir = wheelAccum > 0 ? 1 : -1;
    wheelAccum = 0;
    lastWheelStep = now;
    setStep(windowStart() + dir);
  }

  // ── Mobile circular 3-card sliding carousel ───────────────────────
  let mobileTrackEl: HTMLDivElement | undefined;
  let touchId: number | null = null;
  let startX = 0, startY = 0, lastX = 0, lastTime = 0, speed = 0;
  let axis: "none" | "x" | "y" = "none";
  let swiped = false;
  let pendingStep: { delta: 1 | -1; timer: number } | undefined;
  let cardHoldCancel: (() => void) | undefined;
  onSettled(() => () => {
    if (pendingStep) window.clearTimeout(pendingStep.timer);
    cardHoldCancel?.();
  });

  const prevWorkspace = createMemo(() => {
    const list = props.workspaces;
    return list.length > 1 ? list[(activeIndex() - 1 + list.length) % list.length] : undefined;
  }, { name: "WorkspaceDeck.prevWorkspace" });

  const nextWorkspace = createMemo(() => {
    const list = props.workspaces;
    return list.length > 1 ? list[(activeIndex() + 1) % list.length] : undefined;
  }, { name: "WorkspaceDeck.nextWorkspace" });

  function setInstantDOM(on: boolean) {
    if (!mobileTrackEl) return;
    if (on) mobileTrackEl.dataset.instant = "";
    else delete mobileTrackEl.dataset.instant;
  }

  function setSwipeOffset(px: number) {
    mobileTrackEl?.style.setProperty("--deck-swipe-x", `${px}px`);
  }

  function stepWorkspace(delta: 1 | -1) {
    const list = props.workspaces;
    if (list.length <= 1) return;
    const nextIdx = (activeIndex() + delta + list.length) % list.length;
    const target = list[nextIdx];
    if (target) props.onSelect(target.id);
  }

  function commitPendingSlide() {
    if (!pendingStep) return;
    const { delta, timer } = pendingStep;
    window.clearTimeout(timer);
    pendingStep = undefined;
    // Disable transition synchronously before resetting offset so the track never animates backward.
    setInstantDOM(true);
    setSwipeOffset(0);
    stepWorkspace(delta);
    void mobileTrackEl?.offsetWidth;
    setInstantDOM(false);
  }

  let swipeClaim: GestureClaim | null = null;
  function onTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1 || props.workspaces.length <= 1) return;
    if (pendingStep) commitPendingSlide();
    const t = e.touches[0]!;
    touchId = t.identifier;
    startX = lastX = t.clientX;
    startY = t.clientY;
    lastTime = e.timeStamp;
    speed = 0;
    axis = "none";
    swiped = false;
  }

  function onTouchMove(e: TouchEvent) {
    if (touchId === null) return;
    const t = Array.from(e.touches).find(p => p.identifier === touchId);
    if (!t) return;
    const dx = t.clientX - startX;
    const dy = t.clientY - startY;
    if (axis === "none") {
      if (Math.hypot(dx, dy) < SWIPE_SLOP) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) {
        swipeClaim = claimGesture();
        if (!swipeClaim) { axis = "y"; return; }
        axis = "x";
        swiped = true;
        setInstantDOM(true);
      } else {
        axis = "y";
        return;
      }
    }
    if (axis !== "x") return;
    if (e.timeStamp > lastTime) {
      speed = (t.clientX - lastX) / (e.timeStamp - lastTime);
    }
    lastX = t.clientX;
    lastTime = e.timeStamp;
    const width = mobileTrackEl?.clientWidth || 240;
    const clamped = Math.max(-width, Math.min(width, dx));
    setSwipeOffset(clamped);
  }

  function finishSwipe(cancelled: boolean, e?: TouchEvent) {
    if (touchId === null) return;
    const dx = lastX - startX;
    const wasHorizontal = axis === "x";
    touchId = null;
    axis = "none";
    swipeClaim?.release();
    swipeClaim = null;
    if (!wasHorizontal) return;
    if (!cancelled) consumeTouchEnd(e);
    const width = mobileTrackEl?.clientWidth || 240;
    const delta: 1 | -1 | 0 = cancelled
      ? 0
      : dx <= -SWIPE_COMMIT_PX || speed <= -SWIPE_FLICK_PX_MS
        ? 1
        : dx >= SWIPE_COMMIT_PX || speed >= SWIPE_FLICK_PX_MS
          ? -1
          : 0;
    setInstantDOM(false);
    if (delta === 0) {
      setSwipeOffset(0);
      return;
    }
    // Slide the incoming neighbor card all the way into center, then swap and recenter silently.
    setSwipeOffset(delta === 1 ? -width : width);
    const timer = window.setTimeout(commitPendingSlide, 280);
    pendingStep = { delta, timer };
  }

  function beginDrag(e: PointerEvent, workspaceId: string) {
    if (!activeHost.canNow("manage") || !e.isPrimary) return;
    dragSource(e, { kind: "workspace", id: workspaceId }, {
      hold: (x, y) => props.onHold?.(x, y, workspaceId),
    });
  }

  /** Long-press on the collapsed card (touch or mouse) expands the scrollable 5-row DnD list. */
  function beginMobileHold(e: PointerEvent) {
    if (!e.isPrimary || props.workspaces.length <= 1) return;
    if (e.pointerType !== "touch" && e.button !== 0) return;
    cardHoldCancel?.();
    const { pointerId, clientX: x, clientY: y, pointerType } = e;
    const isTouch = pointerType === "touch";
    let held = false;
    const timer = window.setTimeout(() => {
      if (isGestureClaimed()) { cleanup(); return; }
      held = true;
      finishSwipe(true);
      swiped = true;
      if (!isTouch) {
        cleanup();
        suppressNextClick(0);
      }
      navigator.vibrate?.(PRESS.hapticMs);
      setMobileReorder(() => true);
    }, PRESS.holdMs);
    const onTouchEnd = (ev: TouchEvent) => {
      if (held) consumeTouchEnd(ev);
      cleanup();
    };
    const onMove = (ev: PointerEvent) => {
      if (!held && ev.pointerId === pointerId && Math.hypot(ev.clientX - x, ev.clientY - y) > PRESS.slop) cleanup();
    };
    const onEnd = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId && !held) cleanup();
    };
    const onMenu = (ev: Event) => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    function cleanup() {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onEnd, true);
      window.removeEventListener("pointercancel", onEnd, true);
      if (isTouch) {
        window.removeEventListener("touchend", onTouchEnd, true);
        window.removeEventListener("touchcancel", onTouchEnd, true);
        window.removeEventListener("contextmenu", onMenu, true);
      }
      cardHoldCancel = undefined;
    }
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onEnd, true);
    window.addEventListener("pointercancel", onEnd, true);
    if (isTouch) {
      window.addEventListener("touchend", onTouchEnd, { passive: false, capture: true });
      window.addEventListener("touchcancel", onTouchEnd, true);
      window.addEventListener("contextmenu", onMenu, true);
    }
    cardHoldCancel = cleanup;
  }

  const wheelColumns = createMemo<readonly WheelColumn[]>(() => [{
    label: "워크스페이스",
    value: activeWorkspace()?.id ?? "",
    options: props.workspaces.map(w => ({
      value: w.id,
      label: ops.workspaceName(w),
    })),
  }]);

  const renderWorkspaceList = (scrollable: boolean) => (
    <ul
      ref={el => {
        if (!scrollable) trackEl = el;
        dropZone(el, "workspaceList", {
          onDrop: (item, at) => props.onMove?.(item.id, at),
        });
      }}
      class={scrollable ? css.mobileList : css.track}
      role="listbox"
      aria-label="워크스페이스 목록"
    >
      <For each={props.workspaces} keyed={w => w.id}>{w => {
        const active = () => w().id === props.activeId;
        return (
          <li
            ref={el => {
              dropArea(el, "workspaceTarget", {
                over: () => props.onDropPreset && activeHost.canNow("manage") ? el.getBoundingClientRect() : null,
                drop: item => props.onDropPreset?.(item.id, w().id),
              });
            }}
            class={css.item}
            data-ws-id={w().id}
            data-drag-id={w().id}
            data-active={active() ? "" : undefined}
            role="option"
            aria-selected={active() ? "true" : "false"}
            onPointerDown={e => beginDrag(e, w().id)}
            onContextMenu={e => props.onContextMenu?.(e, w().id)}
          >
            <button
              type="button"
              class={css.itemButton}
              title={w().folder ?? "홈 폴더"}
              onClick={() => {
                props.onSelect(w().id);
                if (scrollable) setMobileReorder(() => false);
              }}
            >
              <span class={css.glyph} aria-hidden="true"><Box /></span>
              <span class={css.body}>
                <span class={css.name}>{ops.workspaceName(w())}</span>
                <span class={css.sub}>
                  <Show when={props.subtitleIcon}>{icon =>
                    <span class={css.subIcon} aria-hidden="true">{icon()()}</span>
                  }</Show>
                  <span class={css.subText}>{props.subtitle(w())}</span>
                </span>
              </span>
              <Show when={scrollable}>
                <span class={css.dragHint} aria-hidden="true"><ArrowUpDown /></span>
              </Show>
            </button>
          </li>
        );
      }}</For>
    </ul>
  );

  return (
    <section class={css.deck} aria-label="워크스페이스 선택">
      <Show when={!props.mobile} fallback={
        <Show when={activeWorkspace()}>{ws => (
          <div class={css.mobileWrap} data-gesture="">
            <div class={css.mobileStage} data-reordering={mobileReorder() ? "" : undefined}>
              <Show when={!mobileReorder()} fallback={renderWorkspaceList(true)}>
                <WheelPicker
                  title="워크스페이스"
                  icon={<Box aria-hidden="true" />}
                  columns={wheelColumns()}
                  loop={false}
                  disabled={props.workspaces.length <= 1}
                  confirm={values => {
                    const picked = values[0];
                    if (picked) props.onSelect(picked);
                  }}
                  trigger={open => {
                    const renderCardContent = (entry: WorkspaceEntry, idxNum: number) => (
                      <>
                        <span class={css.mobileGlyph} aria-hidden="true"><Box /></span>
                        <span class={css.body}>
                          <span class={css.name}>{ops.workspaceName(entry)}</span>
                          <span class={css.sub}>
                            <Show when={props.subtitleIcon}>{icon =>
                              <span class={css.subIcon} aria-hidden="true">{icon()()}</span>
                            }</Show>
                            <span class={css.subText}>{props.subtitle(entry)}</span>
                          </span>
                        </span>
                        <Show when={props.workspaces.length > 1}>
                          <span class={css.mobileMeta}>
                            <span class={css.mobileHint}>
                              <ChevronLeft aria-hidden="true" />
                              <span>{idxNum}/{props.workspaces.length}</span>
                              <ChevronRight aria-hidden="true" />
                            </span>
                          </span>
                        </Show>
                      </>
                    );
                    const total = () => props.workspaces.length;
                    const prevIdx = () => ((activeIndex() - 1 + total()) % total()) + 1;
                    const nextIdx = () => ((activeIndex() + 1) % total()) + 1;
                    return (
                      <div
                        ref={el => { mobileTrackEl = el; }}
                        class={css.mobileTrack}
                        data-multi={total() > 1 ? "" : undefined}
                        data-gesture=""
                        onTouchStart={onTouchStart}
                        onTouchMove={onTouchMove}
                        onTouchEnd={e => finishSwipe(false, e)}
                        onTouchCancel={() => finishSwipe(true)}
                        onTransitionEnd={e => {
                          if (e.target === mobileTrackEl && e.propertyName === "transform") commitPendingSlide();
                        }}
                      >
                        <Show when={prevWorkspace()}>{prev => (
                          <div class={css.mobileCard} aria-hidden="true">
                            {renderCardContent(prev(), prevIdx())}
                          </div>
                        )}</Show>
                        <button
                          ref={el => {
                            dropArea(el, "workspaceTarget", {
                              over: () => props.onDropPreset && activeHost.canNow("manage") ? el.getBoundingClientRect() : null,
                              drop: item => {
                                const id = activeWorkspace()?.id;
                                if (id) props.onDropPreset?.(item.id, id);
                              },
                            });
                          }}
                          type="button"
                          class={css.mobileCard}
                          data-gesture=""
                          aria-haspopup="dialog"
                          aria-label={`${ops.workspaceName(ws())} 워크스페이스 선택`}
                          onPointerDown={e => beginMobileHold(e)}
                          onContextMenu={e => { const id = activeWorkspace()?.id; if (id) props.onContextMenu?.(e, id); }}
                          onClick={() => {
                            if (swiped) { swiped = false; return; }
                            if (props.workspaces.length > 1) open();
                          }}
                        >
                          {renderCardContent(ws(), activeIndex() + 1)}
                        </button>
                        <Show when={nextWorkspace()}>{next => (
                          <div class={css.mobileCard} aria-hidden="true">
                            {renderCardContent(next(), nextIdx())}
                          </div>
                        )}</Show>
                      </div>
                    );
                  }}
                />
              </Show>
            </div>
            <Show when={!mobileReorder() && props.workspaces.length > 1 && props.workspaces.length <= 8}>
              <div class={css.mobileBar}>
                <div class={css.dots} aria-hidden="true">
                  <For each={props.workspaces} keyed={w => w.id}>{w =>
                    <span class={css.dot} data-active={w().id === props.activeId ? "" : undefined} />
                  }</For>
                </div>
              </div>
            </Show>
          </div>
        )}</Show>
      }>
        <div class={css.viewportClip} onWheel={onWheel}>
          {renderWorkspaceList(false)}
        </div>
        <Show when={maxStart() > 0}>
          <div class={css.pager}>
            <span>{windowStart() + 1}–{Math.min(props.workspaces.length, windowStart() + VISIBLE_ROWS)} / {props.workspaces.length}</span>
            <span class={css.pagerArrows}>
              <button type="button" class={css.stepBtn} aria-label="이전 워크스페이스"
                disabled={windowStart() <= 0} onClick={() => setStep(windowStart() - 1)}>
                <ChevronUp aria-hidden="true" />
              </button>
              <button type="button" class={css.stepBtn} aria-label="다음 워크스페이스"
                disabled={windowStart() >= maxStart()} onClick={() => setStep(windowStart() + 1)}>
                <ChevronDown aria-hidden="true" />
              </button>
            </span>
          </div>
        </Show>
      </Show>
    </section>
  );
}
