/** Offset in px and release speed in px/ms, positive to the right. */
export type HorizontalPull = { move: (offset: number) => void; release: (speed: number) => void };

/** Pass speed towards open as positive. A slow release settles at the nearer end. */
export function settlesOpen(progress: number, speed: number) {
  return speed > 0.3 || (speed > -0.3 && progress > 0.5);
}

/** A surface owns the pull only if no control or horizontal scroller inside it owns the touch. */
export function canPullFrom(e: TouchEvent, surface: Element | null | undefined) {
  if (!surface || e.touches.length !== 1 || !window.getSelection()?.isCollapsed) return false;
  for (const node of e.composedPath()) {
    if (node === surface) return true;
    if (!(node instanceof Element)) continue;
    if (node.matches("dialog,[role=dialog],[role=menu],input,textarea,select,button,canvas,[data-gesture]")) return false;
    if (node instanceof HTMLElement && (node.isContentEditable ||
        (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)))) return false;
  }
  return false;
}

const SLOP = 12;
/** A finger that rested this long before lifting carries no fling. */
const REST_MS = 80;

/**
 * Follows one finger that leaves the slop mostly sideways in `direction` (1 right, -1 left).
 * Any other first movement leaves the touch alone for the page.
 */
export function followHorizontalDrag(start: TouchEvent, direction: 1 | -1, pull: HorizontalPull) {
  const origin = start.touches[0]!;
  let state: "waiting" | "pulling" | "ignored" = "waiting";
  let lastX = origin.clientX, lastTime = start.timeStamp, speed = 0;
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
        state = dx * direction >= Math.abs(dy) * 1.5 ? "pulling" : "ignored";
        if (state === "ignored") return;
      } else if (e.timeStamp > lastTime) {
        speed = (touch.clientX - lastX) / (e.timeStamp - lastTime);
      }
      lastX = touch.clientX;
      lastTime = e.timeStamp;
      pull.move(dx - SLOP * direction);
    },
    /** True when the drag consumed the touch. */
    end(e: TouchEvent) {
      if (state !== "pulling") return false;
      settle(e.type === "touchend" && e.timeStamp - lastTime <= REST_MS ? speed : 0);
      return true;
    },
  };
}
