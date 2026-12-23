import { createSignal, For, onSettled, Show } from "solid-js";
import { stepFocus } from "../interactions/arrows";
import { closeMenu, openedMenu, type ContextMenuEntry, type OpenMenu } from "../interactions/contextMenu";
import Check from "@lucide/solid/icons/check";
import ClipboardCopy from "@lucide/solid/icons/clipboard-copy";
import ClipboardPaste from "@lucide/solid/icons/clipboard-paste";
import Copy from "@lucide/solid/icons/copy";
import FolderPlus from "@lucide/solid/icons/folder-plus";
import Pencil from "@lucide/solid/icons/pencil";
import Scissors from "@lucide/solid/icons/scissors";
import Trash from "@lucide/solid/icons/trash";
import X from "@lucide/solid/icons/x";
import * as css from "./ContextMenu.css";

// 화면에 하나만 마운트되는 우클릭 메뉴 — 무엇을 띄울지는 interactions/menus가 정하고, 여기는
// 그리기·위치 보정·닫기·키보드 이동만 한다.

export function ContextMenu() {
  return <Show when={openedMenu()} keyed>{(open) => <Panel open={open} />}</Show>;
}

const EDGE = 4;

function Panel(props: { open: OpenMenu }) {
  let root!: HTMLDivElement;
  onSettled(() => {
    // 화면 밖으로 나가면 안쪽으로 밀어 넣는다(오른쪽·아래 가장자리 우클릭).
    const r = root.getBoundingClientRect();
    const x = Math.max(EDGE, Math.min(props.open.x, window.innerWidth - r.width - EDGE));
    const y = Math.max(EDGE, Math.min(props.open.y, window.innerHeight - r.height - EDGE));
    root.style.setProperty("--menu-x", x + "px");
    root.style.setProperty("--menu-y", y + "px");
    root.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
    // 바깥을 누르면 닫는다. contextmenu는 듣지 않는다 — Windows는 오른쪽 버튼을 뗀 뒤
    // contextmenu가 따라오는데, 메뉴는 그 떼는 순간에 열리므로 듣으면 열자마자 닫힌다.
    const outside = (e: Event) => { if (!root.contains(e.target as Node)) closeMenu(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("wheel", outside, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", closeMenu);
    window.addEventListener("resize", closeMenu);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("wheel", outside, true);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", closeMenu);
      window.removeEventListener("resize", closeMenu);
    };
  });
  return <div ref={root} class={css.menu} role="menu"
    onContextMenu={(e) => e.preventDefault()}>
    <Items entries={props.open.entries} />
  </div>;
}

/** 같은 목록 안에서 위·아래로 포커스를 옮긴다(끝에서 돈다). */
function step(from: HTMLElement, delta: number) {
  const list = from.closest('[role="menu"]');
  if (!list) return;
  stepFocus([...list.querySelectorAll<HTMLButtonElement>(":scope > div > button:enabled")], delta, true);
}

function Items(props: { entries: ContextMenuEntry[]; collapse?: () => void }) {
  const [expanded, setExpanded] = createSignal<string | null>(null);
  return <For each={props.entries}>{(entry) => {
    let sub: HTMLDivElement | undefined;
    let button!: HTMLButtonElement;
    const open = () => expanded() === entry.id;
    function expand(focus: boolean) {
      setExpanded(() => entry.id);
      requestAnimationFrame(() => {
        if (!sub) return;
        sub.dataset.flip = String(sub.getBoundingClientRect().right > window.innerWidth - EDGE);
        if (focus) sub.querySelector<HTMLButtonElement>("button:enabled")?.focus();
      });
    }
    return <>
      <Show when={entry.separatorBefore}><div class={css.separator} role="separator" /></Show>
      <div class={css.row} onPointerEnter={() => entry.submenu ? expand(false) : setExpanded(() => null)}>
        <button ref={button} class={css.item} role={entry.checked === undefined ? "menuitem" : "menuitemradio"}
          aria-checked={entry.checked === undefined ? undefined : entry.checked ? "true" : "false"} disabled={entry.disabled}
          aria-haspopup={entry.submenu ? "menu" : undefined}
          aria-expanded={entry.submenu ? (open() ? "true" : "false") : undefined}
          onClick={() => {
            if (entry.submenu) return expand(true);
            closeMenu();
            entry.run?.();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              step(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
            } else if (e.key === "ArrowRight" && entry.submenu) {
              e.preventDefault();
              expand(true);
            } else if (e.key === "ArrowLeft" && props.collapse) {
              e.preventDefault();
              props.collapse();
            }
          }}>
          {entry.icon === "close" && <X aria-hidden="true"/>}
          {entry.icon === "copy" && <Copy aria-hidden="true"/>}
          {entry.icon === "trash" && <Trash aria-hidden="true"/>}
          {entry.icon === "clipboard-copy" && <ClipboardCopy aria-hidden="true"/>}
          {entry.icon === "clipboard-paste" && <ClipboardPaste aria-hidden="true"/>}
          {entry.icon === "pencil" && <Pencil aria-hidden="true"/>}
          {entry.icon === "folder-plus" && <FolderPlus aria-hidden="true"/>}
          {entry.icon === "scissors" && <Scissors aria-hidden="true"/>}
          {entry.label}
          {entry.checked && <span class={css.keys}><Check aria-hidden="true"/></span>}
          <Show when={entry.submenu} fallback={<Show when={entry.keys}><span class={css.keys}>{entry.keys}</span></Show>}>
            <span class={css.keys}>▸</span>
          </Show>
        </button>
        <Show when={entry.submenu && open()}>
          <div ref={sub} class={css.submenu} role="menu">
            <Items entries={entry.submenu!} collapse={() => { setExpanded(() => null); button.focus(); }} />
          </div>
        </Show>
      </div>
    </>;
  }}</For>;
}
