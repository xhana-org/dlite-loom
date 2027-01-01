import { claimGesture, consumeTouchEnd, type GestureClaim } from "./gesture";

export interface PinchHandlers {
  /** Two fingers are down and the pinch owns the touch. */
  start(): void;
  /** `scale` is the fingers' spread now over their spread at start. */
  move(scale: number): void;
  /** A finger lifted or the touch was cancelled. */
  end(): void;
}

const spread = (t: TouchList) => {
  const a = t[0]!, b = t[1]!;
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
};

/** Two-finger pinch on `el`, holding the shared gesture claim while it lasts; returns the stop. */
export function watchPinch(el: HTMLElement, handlers: PinchHandlers): () => void {
  let claim: GestureClaim | null = null;
  let from = 0;

  const begin = (e: TouchEvent) => {
    if (claim || e.touches.length !== 2) return;
    claim = claimGesture();
    if (!claim) return;
    from = Math.max(1, spread(e.touches));
    handlers.start();
  };
  const move = (e: TouchEvent) => {
    if (claim && e.touches.length >= 2) handlers.move(spread(e.touches) / from);
  };
  const finish = (e: TouchEvent) => {
    if (!claim || e.touches.length >= 2) return;
    consumeTouchEnd(e);
    claim.release();
    claim = null;
    handlers.end();
  };

  el.addEventListener("touchstart", begin, { passive: true });
  el.addEventListener("touchmove", move, { passive: true });
  el.addEventListener("touchend", finish);
  el.addEventListener("touchcancel", finish);
  return () => {
    el.removeEventListener("touchstart", begin);
    el.removeEventListener("touchmove", move);
    el.removeEventListener("touchend", finish);
    el.removeEventListener("touchcancel", finish);
    if (claim) {
      claim.release();
      claim = null;
      handlers.end();
    }
  };
}
