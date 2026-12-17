import { createSignal } from "solid-js";

// 우클릭 메뉴 기계장치 — 화면에 메뉴 하나만 띄우는 창구와 터치 길게 누르기.
// 어느 자리에 무엇이 뜨는지는 menus/index.ts, 항목 정의는 menus/items.ts.

export type ContextMenuIcon =
  | "close"
  | "copy"
  | "trash"
  | "clipboard-copy"
  | "clipboard-paste"
  | "pencil"
  | "folder-plus"
  | "scissors";

export interface ContextMenuEntry {
  id: string;
  label: string;
  icon?: ContextMenuIcon;
  /** 오른쪽에 흐리게 붙는 단축키 안내. 표시일 뿐이고 키 연결은 shortcuts.ts 층이 한다. */
  keys?: string;
  disabled?: boolean;
  /** 조립(assemble)이 붙인다 — 항목 정의에서 직접 쓰지 않는다. */
  separatorBefore?: boolean;
  run?: () => void;
  submenu?: ContextMenuEntry[];
}

export interface OpenMenu {
  x: number;
  y: number;
  entries: ContextMenuEntry[];
}

const [opened, setOpened] = createSignal<OpenMenu | null>(null);

/** 지금 떠 있는 메뉴. 그리는 쪽은 contextMenu/ContextMenu.tsx 하나뿐이다. */
export const openedMenu = opened;

/** 화면 좌표(client)에 메뉴를 띄운다. 항목이 하나도 없으면 띄우지 않고 false —
 * 호출자는 그때 브라우저 기본 동작을 막지 않아도 된다. */
export function openMenu(x: number, y: number, entries: ContextMenuEntry[]) {
  if (!entries.length) return false;
  setOpened(() => ({ x, y, entries }));
  return true;
}

export function closeMenu() {
  setOpened(() => null);
}

const HOLD_MS = 500;
const SLOP = 8;

/** 터치 길게 누르기 — 마우스 우클릭에 해당하는 터치 제스처. 손가락이 움직이거나 떨어지거나
 * 두 번째 손가락이 닿으면 취소된다. 터치가 아니면 아무것도 하지 않는다. 반환값은 취소 함수. */
export function holdPress(e: PointerEvent, fire: (x: number, y: number) => void) {
  if (e.pointerType !== "touch") return undefined;
  const { pointerId, clientX: x, clientY: y } = e;
  const timer = window.setTimeout(() => {
    cancel();
    fire(x, y);
  }, HOLD_MS);
  function move(ev: PointerEvent) {
    if (ev.pointerId === pointerId && Math.hypot(ev.clientX - x, ev.clientY - y) > SLOP) cancel();
  }
  function lift(ev: PointerEvent) {
    if (ev.pointerId === pointerId) cancel();
  }
  function other(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) cancel();
  }
  function cancel() {
    clearTimeout(timer);
    window.removeEventListener("pointermove", move, true);
    window.removeEventListener("pointerup", lift, true);
    window.removeEventListener("pointercancel", lift, true);
    window.removeEventListener("pointerdown", other, true);
  }
  window.addEventListener("pointermove", move, true);
  window.addEventListener("pointerup", lift, true);
  window.addEventListener("pointercancel", lift, true);
  window.addEventListener("pointerdown", other, true);
  return cancel;
}
