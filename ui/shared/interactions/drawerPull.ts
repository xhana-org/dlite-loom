/** Moves the drawer by a signed px offset from where it stood when the drag began, then settles it by the release speed in px/ms. */
export type DrawerPull = { move: (offset: number) => void; release: (speed: number) => void };

const SLOP = 12;
/** A finger that rested this long before lifting carries no fling. */
const REST_MS = 80;

/**
 * Follows one finger that leaves the slop mostly sideways in `direction` (1 right, -1 left) and hands the drawer its offset.
 * Any other first movement leaves the touch alone for the page.
 */
export function followDrawerDrag(start: TouchEvent, direction: 1 | -1, pull: DrawerPull) {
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
    /** True when the finger was holding the drawer, so the touch means nothing else. */
    end(e: TouchEvent) {
      if (state !== "pulling") return false;
      settle(e.type === "touchend" && e.timeStamp - lastTime <= REST_MS ? speed : 0);
      return true;
    },
  };
}
