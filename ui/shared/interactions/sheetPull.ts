import { claimGesture, consumeTouchEnd, type GestureClaim } from "./gesture.ts";

/** CSS custom property driven during pull-down gestures on bottom sheets. */
export const SHEET_PULL_VAR = "--sheet-pull";

const SLOP = 6;
const DISMISS_RATIO = 0.3;
const FLICK_MIN_PX = 40;
const FLICK_SPEED = 0.6;
const LEAVE_FALLBACK_MS = 400;

export interface SheetPullOptions {
  /** Whether pull-down dismissal is active (typically mobile/compact bottom-sheet mode). */
  enabled: () => boolean;
  /** Called once the sheet has finished sliding out (or immediately when disabled / reduced motion). */
  onDismiss: () => void;
  /** Whether reduced motion is active (skips slide-out wait). */
  reducedMotion?: () => boolean;
}

export interface SheetPullHandle {
  /** Animates the sheet down and calls `onDismiss`, or dismisses immediately when disabled / reduced motion. */
  dismiss: () => void;
  /** Clears any pull/leaving attributes (call before reopening a kept-mounted sheet). */
  reset: () => void;
  /** Removes touch listeners and pending timers. */
  stop: () => void;
}

/** True when a released pull-down gesture has gone far enough or fast enough to close the sheet. */
export function shouldDismissSheet(pull: number, height: number, speed: number): boolean {
  return pull > height * DISMISS_RATIO || (pull > FLICK_MIN_PX && speed > FLICK_SPEED);
}

/** True when the touch target lies inside a vertically scrollable container that is not scrolled to the top. */
function hasScrolledAncestor(target: EventTarget | null, boundary: HTMLElement): boolean {
  let node = target instanceof Element ? target : null;
  while (node && node !== boundary) {
    if (node.hasAttribute("data-scroll") && node.scrollTop > 0) return true;
    if (node instanceof HTMLElement && node.scrollTop > 0 && node.scrollHeight > node.clientHeight) {
      const overflowY = getComputedStyle(node).overflowY;
      if (overflowY === "auto" || overflowY === "scroll") return true;
    }
    node = node.parentElement;
  }
  return false;
}

/**
 * Native-like pull-down dismissal for bottom sheets: follows one finger downward via `--sheet-pull`
 * (`data-pulling`), and animates out (`data-leaving`) when released past the threshold or flicked.
 * Vertical scrolling inside scrolled children and horizontal swipes are left untouched.
 */
export function attachSheetPull(element: HTMLElement, options: SheetPullOptions): SheetPullHandle {
  let startX = 0, startY = 0, startAt = 0, pull = 0;
  let state: "idle" | "undecided" | "pulling" | "scrolling" = "idle";
  let claim: GestureClaim | null = null;
  let leaving = false;
  let leaveTimer: number | undefined;
  let leaveListener: ((e: TransitionEvent) => void) | undefined;

  function clearLeaveWait() {
    if (leaveTimer !== undefined) {
      window.clearTimeout(leaveTimer);
      leaveTimer = undefined;
    }
    if (leaveListener) {
      element.removeEventListener("transitionend", leaveListener);
      leaveListener = undefined;
    }
  }

  function reset() {
    clearLeaveWait();
    claim?.release();
    claim = null;
    leaving = false;
    state = "idle";
    pull = 0;
    delete element.dataset.pulling;
    delete element.dataset.leaving;
    element.style.removeProperty(SHEET_PULL_VAR);
  }

  function dismiss() {
    const reduced = options.reducedMotion?.()
      ?? (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    if (!options.enabled() || reduced) {
      reset();
      options.onDismiss();
      return;
    }
    if (leaving) return;
    leaving = true;
    state = "idle";
    delete element.dataset.pulling;
    element.dataset.leaving = "";
    element.style.removeProperty(SHEET_PULL_VAR);
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      clearLeaveWait();
      options.onDismiss();
    };
    leaveListener = (e: TransitionEvent) => {
      if (e.target === element) done();
    };
    element.addEventListener("transitionend", leaveListener);
    leaveTimer = window.setTimeout(done, LEAVE_FALLBACK_MS);
  }

  const begin = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (leaving || !options.enabled() || !touch || event.touches.length > 1) {
      state = "idle";
      return;
    }
    startX = touch.clientX;
    startY = touch.clientY;
    startAt = event.timeStamp;
    pull = 0;
    state = "undecided";
  };

  const move = (event: TouchEvent) => {
    const touch = event.touches[0];
    if (state === "idle" || state === "scrolling" || !touch) return;
    const dy = touch.clientY - startY;
    const dx = touch.clientX - startX;
    if (state === "undecided") {
      if (Math.hypot(dx, dy) < SLOP) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || hasScrolledAncestor(event.target, element)) {
        state = "scrolling";
        return;
      }
      claim = claimGesture();
      if (!claim) {
        state = "scrolling";
        return;
      }
      state = "pulling";
      startY = touch.clientY;
      startAt = event.timeStamp;
      element.dataset.pulling = "";
    }
    event.preventDefault();
    pull = Math.max(0, touch.clientY - startY);
    element.style.setProperty(SHEET_PULL_VAR, `${pull}px`);
  };

  const end = (event: TouchEvent) => {
    if (state !== "pulling") {
      claim?.release();
      claim = null;
      state = "idle";
      return;
    }
    state = "idle";
    claim?.release();
    claim = null;
    consumeTouchEnd(event);
    delete element.dataset.pulling;
    const speed = pull / Math.max(1, event.timeStamp - startAt);
    if (event.type === "touchend" && shouldDismissSheet(pull, element.offsetHeight, speed)) {
      dismiss();
    } else {
      element.style.removeProperty(SHEET_PULL_VAR);
    }
  };

  element.addEventListener("touchstart", begin, { passive: true });
  element.addEventListener("touchmove", move, { passive: false });
  element.addEventListener("touchend", end);
  element.addEventListener("touchcancel", end);

  return {
    dismiss,
    reset,
    stop() {
      clearLeaveWait();
      claim?.release();
      claim = null;
      element.removeEventListener("touchstart", begin);
      element.removeEventListener("touchmove", move);
      element.removeEventListener("touchend", end);
      element.removeEventListener("touchcancel", end);
    },
  };
}
