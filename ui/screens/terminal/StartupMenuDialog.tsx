import { createEffect, createMemo, For, Show } from "solid-js";
import { can } from "../../services/host";
import { Line } from "./grid/Line";
import { useTerminal } from "./session/terminalContext";
import * as css from "./StartupMenuDialog.css";

export function StartupMenuDialog() {
  const session = useTerminal();
  let menu!: HTMLDialogElement;
  let confirmChoice!: HTMLButtonElement;

  const question = () => session.chat() && session.active() && session.frame()?.startup_menu != null
    ? session.frame()!.blocks.find(b => b.kind === "choice") : undefined;

  const menuRows = createMemo(() => {
    const block = question();
    return block ? session.frame()!.rows.slice(block.start, block.end) : [];
  });

  function menuKey(key: string) {
    const revision = session.frame()?.startup_menu;
    if (revision != null && session.live() && can("manage")) void session.write({ StartupKey: { revision, key } });
  }

  createEffect(() => !!question(), isOpen => {
    if (!isOpen) return;
    menu.showModal();
    return () => menu.close();
  });

  return <dialog ref={menu} class={css.startupDialog} aria-label="터미널 선택 요청"
    onCancel={e => { e.preventDefault(); session.switchMode(false); }}
    onKeyDown={e => {
      if ((["ArrowUp", "ArrowDown"].includes(e.key) || session.frame()?.binary_choice && ["y", "n"].includes(e.key))
        && !e.altKey && !e.metaKey && !e.ctrlKey && !e.isComposing) {
        e.preventDefault();
        menuKey(e.key);
        if (session.live() && can("manage") && e.key.startsWith("Arrow")) confirmChoice?.focus();
      }
    }}>
    <strong>터미널 선택 요청</strong>
    <div class={css.menuText} aria-live="polite">
      <For each={menuRows()} keyed={false}>{row =>
        <div><Line row={row()} fixed={false} /></div>}
      </For>
    </div>
    <div class={css.choices}>
      <button onClick={() => session.switchMode(false)}>터미널에서 보기</button>
      <Show when={session.live() && can("manage")}>
        <Show when={session.frame()?.binary_choice}>
          <button onClick={() => menuKey("n")}>N</button>
          <button onClick={() => menuKey("y")}>Y</button>
        </Show>
        <button onClick={() => menuKey("Escape")}>Esc</button>
        <button aria-label="이전 선택지" onClick={() => menuKey("ArrowUp")}>↑</button>
        <button aria-label="다음 선택지" onClick={() => menuKey("ArrowDown")}>↓</button>
        <button ref={confirmChoice} onClick={() => menuKey("Enter")}>선택 확정 (Enter)</button>
      </Show>
    </div>
  </dialog>;
}
