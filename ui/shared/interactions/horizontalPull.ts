/** Offset in px and release speed in px/ms, positive to the right or down. */
export type HorizontalPull = { move: (offset: number) => void; release: (speed: number) => void };

/** The gesture owns its latest position. Only paint it once per frame, never after release. */
export function framePull() {
  let frame: number | undefined;
  return {
    schedule(paint: () => void) {
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        paint();
      });
    },
    cancel() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    },
  };
}

/** Pass speed towards open as positive. A slow release settles at the nearer end. */
export function settlesOpen(progress: number, speed: number) {
  return speed > 0.3 || (speed > -0.3 && progress > 0.5);
}

function hasTextSelection(node: Element) {
  return "selectionStart" in node && "selectionEnd" in node
    && typeof node.selectionStart === "number" && typeof node.selectionEnd === "number"
    && node.selectionStart !== node.selectionEnd;
}

function blurPullThrough() {
  const active = typeof document !== "undefined" ? document.activeElement : null;
  if (active && typeof HTMLElement !== "undefined" && active instanceof HTMLElement
      && active.hasAttribute?.("data-pull-through")) active.blur();
}

/** A surface owns the pull only if no control or horizontal scroller inside it owns the touch. */
export function canPullFrom(e: TouchEvent, surface: Element | null | undefined, options?: { allowButtons?: boolean }) {
  if (!surface || e.touches.length !== 1 || !window.getSelection()?.isCollapsed) return false;
  const blocked = options?.allowButtons === false
    ? "dialog,[role=dialog],[role=menu],input,textarea,select,button,canvas,[data-gesture]"
    : "dialog,[role=dialog],[role=menu],input,textarea,select,canvas,[data-gesture]";
  for (const node of e.composedPath()) {
    if (node === surface) return true;
    if (!(node instanceof Element)) continue;
    if (node.hasAttribute?.("data-pull-through")) {
      if (hasTextSelection(node)) return false;
      continue;
    }
    if (node.matches(blocked)) return false;
    if (node instanceof HTMLElement && (node.isContentEditable ||
        (node.scrollWidth > node.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(node).overflowX)))) return false;
  }
  return false;
}

/** Swallows the synthetic click fired right after a horizontal drag ends on a button. */
function swallowClick() {
  const stop = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); done(); };
  const done = () => {
    window.clearTimeout(timer);
    window.removeEventListener("click", stop, true);
    window.removeEventListener("pointerdown", done, true);
    window.removeEventListener("touchstart", done, true);
  };
  const timer = window.setTimeout(done, 400);
  window.addEventListener("click", stop, true);
  window.addEventListener("pointerdown", done, true);
  window.addEventListener("touchstart", done, true);
}

const SLOP = 12;
/** A finger that rested this long before lifting carries no fling. */
const REST_MS = 80;

/**
 * Follows one finger that leaves the slop mostly sideways in `direction` (1 right, -1 left).
 * Any other first movement leaves the touch alone for the page.
 */
export function followHorizontalDrag(start: TouchEvent, direction: 1 | -1, pull: HorizontalPull) {
  return followDrag(start, direction, pull);
}

/**
 * Follows a finger that slides a row's buttons in from the right (or, `open`, back out). The row's
 * `track` carries it in CSS: `--actions-width`, `--row-offset` and `data-swiping`.
 */
export function followRowSwipe(start: TouchEvent, open: boolean, track: HTMLElement, actions: HTMLElement,
    on: { begin: () => void; settle: (open: boolean) => void }) {
  let width = 0, origin = 0, distance = 0;
  return followHorizontalDrag(start, open ? 1 : -1, {
    move(offset) {
      if (!width) {
        const bounds = actions.getBoundingClientRect();
        width = bounds.width;
        if (!width) return;
        // Catch the current position even during a settling transition.
        origin = track.getBoundingClientRect().right - bounds.left;
        track.style.setProperty("--actions-width", `${width}px`);
        on.begin();
        track.dataset.swiping = "";
      }
      distance = Math.max(0, Math.min(width, origin - offset));
      track.style.setProperty("--row-offset", `${distance}px`);
    },
    release(speed) {
      delete track.dataset.swiping;
      on.settle(!!width && settlesOpen(distance / width, -speed));
    },
  });
}

/** Count only motion after the scroll surface reaches its edge, absorbing `threshold` px before following. */
export function followVerticalDrag(start: TouchEvent, direction: 1 | -1, pull: HorizontalPull,
    atEdge: (event: TouchEvent) => boolean, threshold = SLOP) {
  return followDrag(start, direction, pull, atEdge, threshold);
}

function followDrag(start: TouchEvent, direction: 1 | -1, pull: HorizontalPull,
    atEdge?: (event: TouchEvent) => boolean, threshold = SLOP) {
  const origin = start.touches[0]!;
  const axis = atEdge ? "clientY" : "clientX";
  let edge = !atEdge || atEdge(start) ? origin[axis] : undefined;
  let state: "waiting" | "pulling" | "ignored" = "waiting";
  let last = origin[axis], lastTime = start.timeStamp, speed = 0;
  function settle(fling: number) {
    state = "ignored";
    pull.release(fling);
  }
  return {
    move(e: TouchEvent) {
      if (state === "ignored") return;
      const touch = Array.from(e.touches).find(t => t.identifier === origin.identifier);
      if (!touch || e.touches.length !== 1) {
        if (state === "pulling") settle(0);
        state = "ignored";
        return;
      }
      const dx = touch.clientX - origin.clientX, dy = touch.clientY - origin.clientY;
      if (state === "waiting") {
        if (Math.hypot(dx, dy) < SLOP) return;
        const along = atEdge ? dy : dx, across = atEdge ? dx : dy;
        if (along * direction < Math.abs(across) * 1.5) { state = "ignored"; return; }
        if (atEdge && !atEdge(e)) { edge = undefined; return; }
        edge ??= touch[axis];
        if ((touch[axis] - edge) * direction < threshold) return;
        state = "pulling";
        blurPullThrough();
      } else if (e.timeStamp > lastTime) {
        speed = (touch[axis] - last) / (e.timeStamp - lastTime);
      }
      last = touch[axis];
      lastTime = e.timeStamp;
      pull.move(last - edge! - threshold * direction);
    },
    /** True when the drag consumed the touch. */
    end(e: TouchEvent) {
      if (state !== "pulling") return false;
      swallowClick();
      blurPullThrough();
      settle(e.type === "touchend" && e.timeStamp - lastTime <= REST_MS ? speed : 0);
      return true;
    },
  };
}
