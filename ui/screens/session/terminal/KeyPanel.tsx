import { For } from "solid-js";
import { useTerminal } from "../state/terminalContext";
import * as css from "./KeyPanel.css";

type TerminalKeyDef =
  | { label: string; aria: string; kind: "held"; key: "ctrl" | "alt" }
  | { label: string; aria: string; kind: "key"; key: string; ctrl?: boolean }
  | { label: string; aria: string; kind: "text"; text: string };

/** Six to a row, as the panel draws them. */
const KEYS: readonly TerminalKeyDef[] = [
  { label: "ESC", aria: "Escape", kind: "key", key: "Escape" },
  { label: "`", aria: "백틱", kind: "text", text: "`" },
  { label: "|", aria: "파이프", kind: "text", text: "|" },
  { label: '"', aria: "큰따옴표", kind: "text", text: '"' },
  { label: "HOME", aria: "Home", kind: "key", key: "Home" },
  { label: "PGUP", aria: "Page Up", kind: "key", key: "PageUp" },

  { label: "TAB", aria: "Tab", kind: "key", key: "Tab" },
  { label: "^Z", aria: "Ctrl+Z", kind: "key", key: "z", ctrl: true },
  { label: "^C", aria: "Ctrl+C", kind: "key", key: "c", ctrl: true },
  { label: "↑", aria: "위쪽 화살표", kind: "key", key: "ArrowUp" },
  { label: "END", aria: "End", kind: "key", key: "End" },
  { label: "PGDN", aria: "Page Down", kind: "key", key: "PageDown" },

  { label: "CTRL", aria: "Ctrl 조합", kind: "held", key: "ctrl" },
  { label: "ALT", aria: "Alt 조합", kind: "held", key: "alt" },
  { label: "←", aria: "왼쪽 화살표", kind: "key", key: "ArrowLeft" },
  { label: "↓", aria: "아래쪽 화살표", kind: "key", key: "ArrowDown" },
  { label: "→", aria: "오른쪽 화살표", kind: "key", key: "ArrowRight" },
  { label: "\\", aria: "역슬래시", kind: "text", text: "\\" },
];

/** The keys a phone's keyboard lacks, over the input bar. A press leaves the focus, and so the keyboard, where it is. */
export function KeyPanel(props: { id: string; placement?: "up" | "down"; capsule?: boolean }) {
  const session = useTerminal();

  function press(item: TerminalKeyDef) {
    if (item.kind === "held") {
      session.toggleHeld(item.key);
      return;
    }
    session.commitComposing();
    const held = session.takeHeld();
    if (item.kind === "text" && !held.ctrl && !held.alt) void session.write({ Text: item.text });
    else void session.write({ Key: {
      key: item.kind === "key" ? item.key : item.text,
      ctrl: held.ctrl || item.kind === "key" && !!item.ctrl, alt: held.alt, shift: false,
    } });
  }

  return <div id={props.id} class={css.panel} role="group" aria-label="터미널 키" data-gesture=""
    data-placement={props.placement === "down" ? "down" : undefined}
    data-capsule={props.capsule ? "" : undefined}>
    <For each={KEYS}>{item =>
      <button type="button" class={css.key} tabindex={-1} aria-label={item.aria}
        aria-pressed={item.kind === "held" ? (session.held()[item.key] ? "true" : "false") : undefined}
        disabled={!session.live()}
        onPointerDown={e => e.preventDefault()}
        onClick={() => press(item)}>{item.label}</button>}
    </For>
  </div>;
}
