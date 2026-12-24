import { For } from "solid-js";
import { useTerminal } from "../state/terminalContext";
import * as css from "./KeyPanel.css";

type TerminalKeyDef =
  | { label: string; aria: string; kind: "ctrl" }
  | { label: string; aria: string; kind: "key"; key: string; ctrl?: boolean }
  | { label: string; aria: string; kind: "text"; text: string };

const KEYS: readonly TerminalKeyDef[] = [
  { label: "ESC", aria: "Escape", kind: "key", key: "Escape" },
  { label: "TAB", aria: "Tab", kind: "key", key: "Tab" },
  { label: "CTRL", aria: "Ctrl 조합", kind: "ctrl" },
  { label: "^C", aria: "Ctrl+C", kind: "key", key: "c", ctrl: true },
  { label: "^D", aria: "Ctrl+D", kind: "key", key: "d", ctrl: true },
  { label: "^Z", aria: "Ctrl+Z", kind: "key", key: "z", ctrl: true },
  { label: "←", aria: "왼쪽 화살표", kind: "key", key: "ArrowLeft" },
  { label: "↓", aria: "아래쪽 화살표", kind: "key", key: "ArrowDown" },
  { label: "↑", aria: "위쪽 화살표", kind: "key", key: "ArrowUp" },
  { label: "→", aria: "오른쪽 화살표", kind: "key", key: "ArrowRight" },
  { label: "HOME", aria: "Home", kind: "key", key: "Home" },
  { label: "END", aria: "End", kind: "key", key: "End" },
  { label: "PGUP", aria: "Page Up", kind: "key", key: "PageUp" },
  { label: "PGDN", aria: "Page Down", kind: "key", key: "PageDown" },
  { label: "/", aria: "슬래시", kind: "text", text: "/" },
  { label: "-", aria: "하이픈", kind: "text", text: "-" },
  { label: "|", aria: "파이프", kind: "text", text: "|" },
  { label: "~", aria: "물결표", kind: "text", text: "~" },
];

/** The keys a phone's keyboard lacks, over the input bar. A press leaves the focus, and so the keyboard, where it is. */
export function KeyPanel(props: { id: string }) {
  const session = useTerminal();

  function press(item: TerminalKeyDef) {
    if (item.kind === "ctrl") {
      session.toggleCtrl();
      return;
    }
    const ctrl = session.ctrlMod();
    if (ctrl) session.clearCtrl();
    if (item.kind === "text" && !ctrl) void session.write({ Text: item.text });
    else void session.write({ Key: {
      key: item.kind === "key" ? item.key : item.text,
      ctrl: ctrl || item.kind === "key" && !!item.ctrl, alt: false, shift: false,
    } });
  }

  return <div id={props.id} class={css.panel} role="group" aria-label="터미널 키" data-gesture="">
    <For each={KEYS}>{item =>
      <button type="button" class={css.key} tabindex={-1} aria-label={item.aria}
        aria-pressed={item.kind === "ctrl" ? (session.ctrlMod() ? "true" : "false") : undefined}
        disabled={!session.live()}
        onPointerDown={e => e.preventDefault()}
        onClick={() => press(item)}>{item.label}</button>}
    </For>
  </div>;
}
