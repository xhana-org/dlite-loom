import "./press.css";

// 누르기 제스처 기계장치 하나 — 끌기와 길게 누르기가 같은 길로 시작하고 끝난다.
// 무엇을 끄는지, 놓이면 무엇이 되는지는 부르는 쪽(drag/, 그래프)이 정한다.
//
// - 마우스·펜: THRESHOLD만큼 움직이면 start.
// - 터치: HOLD_MS 동안 SLOP 안에 머물면 진동 뒤 start(잡힘). 그 전에 움직이면 손을 떼고 페이지 스크롤에 넘긴다.
//   잡은 뒤 움직이지 않고 떼면 hold(길게 누르기 = 우클릭), 움직였다 떼면 놓기.
// - Esc, 두 번째 손가락, pointercancel은 모두 취소. 터치로 누르는 동안 브라우저의 contextmenu는 묻는다.

export const PRESS = {
  holdMs: 380,
  slop: 8,
  threshold: 5,
  hapticMs: 10,
} as const;

export interface PressHandlers {
  /** 잡혔다. false를 내면 이 누르기는 아무 일 없이 끝난다. */
  start?: () => boolean | void;
  /** 잡힌 뒤 THRESHOLD를 넘어 움직이는 동안. 누른 자리에서 얼마나 왔는지를 함께 준다. */
  move?: (e: PointerEvent, dx: number, dy: number) => void;
  /** start가 불렸던 누르기의 끝. commit은 움직인 뒤 손을 뗐을 때만 true. */
  end?: (commit: boolean) => void;
  /** 터치로 길게 누른 뒤 움직이지 않고 뗐다. start가 있었다면 end(false) 다음에 불린다. */
  hold?: (x: number, y: number) => void;
}

/** onPointerDown에서 부른다. 반환값은 취소 함수. 터치가 아니고 start도 없으면 아무것도 하지 않는다. */
export function press(e: PointerEvent, h: PressHandlers): () => void {
  const touch = e.pointerType === "touch";
  if (!touch && !h.start) return () => {};
  if (!touch && e.button !== 0) return () => {};
  const { pointerId, clientX: x, clientY: y } = e;
  let phase: "waiting" | "held" | "dragging" | "done" = "waiting";
  let started = false;
  let timer = touch ? window.setTimeout(onHold, PRESS.holdMs) : undefined;

  function begin() {
    if (h.start?.() === false) { finish(false); return false; }
    started = Boolean(h.start);
    window.getSelection()?.removeAllRanges();
    return true;
  }
  function onHold() {
    timer = undefined;
    phase = "held";
    // 진동은 잡혔거나 메뉴가 준비됐다는 신호 — 아무것도 잡지 못했으면 울리지 않는다.
    if (begin() && (started || h.hold)) navigator.vibrate?.(PRESS.hapticMs);
  }
  function onMove(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return;
    const dx = ev.clientX - x, dy = ev.clientY - y, d = Math.hypot(dx, dy);
    if (phase === "waiting") {
      if (touch) { if (d > PRESS.slop) finish(false); return; }
      if (d < PRESS.threshold || !begin()) return;
      phase = "dragging";
    } else if (phase === "held") {
      if (d < PRESS.threshold) return;
      if (!started) { finish(false); return; }
      phase = "dragging";
    }
    if (phase !== "dragging") return;
    ev.preventDefault();
    h.move?.(ev, dx, dy);
  }
  function onUp(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return;
    const held = phase === "held", dragged = phase === "dragging";
    finish(dragged);
    // 끌었거나 길게 누른 손은 탭이 아니다 — 뒤따르는 click이 행을 열거나 막 뜬 메뉴 항목을 누르지 않게 삼킨다.
    if (dragged || held) swallowClick(touch ? 400 : 0);
    if (held) h.hold?.(x, y);
  }
  function onCancel(ev: PointerEvent) {
    if (ev.pointerId === pointerId) finish(false);
  }
  function onOther(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) finish(false);
  }
  function onKey(ev: KeyboardEvent) {
    if (ev.key !== "Escape" || !started) return;
    // 잡고 있는 동안의 Esc는 끌기만 거둔다 — 다이얼로그 닫기 같은 바깥 Esc로 새지 않게.
    ev.preventDefault();
    ev.stopImmediatePropagation();
    finish(false);
  }
  function onTouchMove(ev: TouchEvent) {
    if (started) ev.preventDefault();
  }
  function onSelect(ev: Event) {
    if (started) ev.preventDefault();
  }
  function onMenu(ev: Event) {
    // 터치 길게 누르기는 이 누르기의 것 — 브라우저가 같은 손가락으로 내는 contextmenu는 묻는다.
    ev.preventDefault();
    ev.stopPropagation();
  }
  function finish(commit: boolean) {
    if (phase === "done") return;
    phase = "done";
    delete document.documentElement.dataset.pressing;
    if (timer !== undefined) window.clearTimeout(timer);
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("pointerdown", onOther, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("selectstart", onSelect, true);
    if (touch) window.removeEventListener("contextmenu", onMenu, true);
    if (started) h.end?.(commit);
  }

  document.documentElement.dataset.pressing = "";
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  window.addEventListener("pointerdown", onOther, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("touchmove", onTouchMove, { passive: false });
  window.addEventListener("selectstart", onSelect, true);
  if (touch) window.addEventListener("contextmenu", onMenu, true);
  return () => finish(false);
}

/** 브라우저가 손을 뗀 뒤 만드는 click 하나를 삼킨다. 마우스의 click은 같은 차례에 오고 터치의 click은 조금 늦게 오니, 그만큼만 기다린다. */
function swallowClick(wait: number) {
  const swallow = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); done(); };
  const done = () => {
    window.clearTimeout(timer);
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerdown", done, true);
    window.removeEventListener("touchstart", done, true);
  };
  const timer = window.setTimeout(done, wait);
  window.addEventListener("click", swallow, true);
  window.addEventListener("pointerdown", done, true);
  window.addEventListener("touchstart", done, true);
}
