import { createSignal } from "solid-js";

// 우클릭 메뉴 기계장치 — 화면에 메뉴 하나만 띄우는 창구. 터치 길게 누르기는 press.ts의 hold.
// 어느 자리에 무엇이 뜨는지는 menus/index.ts, 항목 정의는 menus/items.ts.

export type ContextMenuIcon =
  | "close"
  | "copy"
  | "trash"
  | "clipboard-copy"
  | "clipboard-paste"
  | "pencil"
  | "folder-plus"
  | "scissors"
  | "paw-print"
  | "star"
  | "columns-2-plus-left"
  | "credit-card-x";

export interface ContextMenuEntry {
  id: string;
  label: string;
  icon?: ContextMenuIcon;
  /** 오른쪽에 흐리게 붙는 단축키 안내. 표시일 뿐이고 키 연결은 shortcuts.ts 층이 한다. */
  keys?: string;
  disabled?: boolean;
  /** 여럿 중 하나를 고르는 항목인지, 지금 고른 것인지. */
  checked?: boolean;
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
