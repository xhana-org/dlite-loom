/**
 * Single touch-gesture arbiter shared across horizontalPull, press, pullRefresh, and Tooltip.
 * At most one gesture owns an active touch at a time, and only a claimed gesture suppresses
 * its trailing synthetic click (released immediately on the next pointerdown/touchstart).
 */

export interface GestureClaim {
  release: () => void;
}

let active: GestureClaim | null = null;
let stopGuard: (() => void) | null = null;
let stopClick: (() => void) | null = null;

function clearActive() {
  active = null;
  stopGuard?.();
  stopGuard = null;
}

/** Claims exclusive ownership of the current touch gesture, or returns null if another gesture already owns it. */
export function claimGesture(): GestureClaim | null {
  if (active) return null;
  const claim: GestureClaim = {
    release() {
      if (active === claim) clearActive();
    },
  };
  active = claim;
  // Safety net: if a dragging element unmounts before receiving touchend/touchcancel,
  // a brand-new single-finger touch releases the stale claim instead of wedging all gestures.
  if (typeof window !== "undefined") {
    const guard = (ev: TouchEvent) => {
      if (ev.touches.length === 1 && active === claim) clearActive();
    };
    window.addEventListener("touchstart", guard, true);
    stopGuard = () => window.removeEventListener("touchstart", guard, true);
  }
  return claim;
}

/** True while any gesture (swipe, pull-to-refresh, long-press drag) currently owns the touch. */
export function isGestureClaimed(): boolean {
  return active !== null;
}

/** Swallows a single trailing synthetic click after a claimed gesture ends; releases on the next touch/pointer down. */
export function suppressNextClick(waitMs = 400) {
  stopClick?.();
  if (typeof window === "undefined") return;
  const stop = (ev: Event) => {
    ev.preventDefault();
    ev.stopPropagation();
    done();
  };
  const done = () => {
    window.clearTimeout(timer);
    window.removeEventListener("click", stop, true);
    window.removeEventListener("pointerdown", done, true);
    window.removeEventListener("touchstart", done, true);
    if (stopClick === done) stopClick = null;
  };
  const timer = window.setTimeout(done, waitMs);
  window.addEventListener("click", stop, true);
  window.addEventListener("pointerdown", done, true);
  window.addEventListener("touchstart", done, true);
  stopClick = done;
}

/** True when an input/textarea node has a non-collapsed internal text selection. */
export function hasTextSelection(node: Element): boolean {
  return "selectionStart" in node && "selectionEnd" in node
    && typeof node.selectionStart === "number" && typeof node.selectionEnd === "number"
    && node.selectionStart !== node.selectionEnd;
}

const BLOCKED_NO_BUTTONS = "dialog,[role=dialog],[role=menu],input,textarea,select,button,canvas,[data-gesture]";
const BLOCKED_WITH_BUTTONS = "dialog,[role=dialog],[role=menu],input,textarea,select,canvas,[data-gesture]";

/** True when `node` is an interactive control or nested gesture boundary that should block a parent pull. */
export function isBlockedControl(node: Element, allowButtons = true): boolean {
  if (node.hasAttribute?.("data-pull-through")) return hasTextSelection(node);
  if (node.matches(allowButtons ? BLOCKED_WITH_BUTTONS : BLOCKED_NO_BUTTONS)) return true;
  if (typeof HTMLElement !== "undefined" && node instanceof HTMLElement && node.isContentEditable) return true;
  return false;
}

/** Resets global gesture state for test isolation. */
export function resetGesture() {
  clearActive();
  stopClick?.();
  stopClick = null;
}
