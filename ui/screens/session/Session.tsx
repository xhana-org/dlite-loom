import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { watchDropZone, type Point } from "../../services/external";
import { NoticeSlot } from "../../shared/components/NoticeSlot";
import { postNotice } from "../../shared/interactions/notices";
import { setting } from "../../shared/state/settings";
import { sessionNotices } from "./notices";
import { TerminalContext } from "./state/terminalContext";
import { useTerminalSession } from "./state/useTerminalSession";
import { PreviewSplit } from "./preview/PreviewSplit";
import { TerminalSurface } from "./terminal/TerminalSurface";
import { SessionHeading } from "./SessionHeading";
import * as css from "./Session.css";

type TerminalKeyDef =
  | { label: string; aria: string; kind: "ctrl" }
  | { label: string; aria: string; kind: "key"; key: string; ctrl?: boolean }
  | { label: string; aria: string; kind: "text"; text: string };

const MOBILE_KEYS: readonly TerminalKeyDef[] = [
  { label: "ESC", aria: "Escape", kind: "key", key: "Escape" },
  { label: "TAB", aria: "Tab", kind: "key", key: "Tab" },
  { label: "CTRL", aria: "Ctrl 조합", kind: "ctrl" },
  { label: "^C", aria: "Ctrl+C", kind: "key", key: "c", ctrl: true },
  { label: "←", aria: "왼쪽 화살표", kind: "key", key: "ArrowLeft" },
  { label: "↓", aria: "아래쪽 화살표", kind: "key", key: "ArrowDown" },
  { label: "↑", aria: "위쪽 화살표", kind: "key", key: "ArrowUp" },
  { label: "→", aria: "오른쪽 화살표", kind: "key", key: "ArrowRight" },
  { label: "^D", aria: "Ctrl+D", kind: "key", key: "d", ctrl: true },
  { label: "^Z", aria: "Ctrl+Z", kind: "key", key: "z", ctrl: true },
  { label: "HOME", aria: "Home", kind: "key", key: "Home" },
  { label: "END", aria: "End", kind: "key", key: "End" },
  { label: "PGUP", aria: "Page Up", kind: "key", key: "PageUp" },
  { label: "PGDN", aria: "Page Down", kind: "key", key: "PageDown" },
  { label: "/", aria: "슬래시", kind: "text", text: "/" },
  { label: "-", aria: "하이픈", kind: "text", text: "-" },
  { label: "|", aria: "파이프", kind: "text", text: "|" },
  { label: "~", aria: "물결표", kind: "text", text: "~" },
];

/** A terminal tab: a shell in the workspace's folder, for running commands. A hidden tab keeps
 * its shell and screen; it stops reading until shown or its shell prints. */
export function Session(props: {
  compact: boolean;
  tab: string;
  directory: string | null;
  active: boolean;
  openProject?: (path: string, name: string) => void;
  /** A command to type once the shell is ready (an agent adapter install, an account's login). */
  command?: string | null;
  /** The account whose agent CLI the shell starts signed in to. */
  account?: string | null;
  /** The command is done: the shell shows its prompt again (`ok` unless it said the command failed), or has ended. */
  onCommandDone?: (ok: boolean) => void;
}) {
  let root!: HTMLElement;
  let output!: HTMLDivElement;

  const session = useTerminalSession({
    tab: () => props.tab,
    directory: () => props.directory,
    active: () => props.active,
    anchor: () => root,
    command: () => props.command ?? null,
    account: () => props.account ?? null,
    onCommandDone: ok => props.onCommandDone?.(ok),
  });

  /** The terminal view draws at terminal.fontSize px on lines of terminal.lineHeight % of it, apart from the app's text size. */
  const fontSize = () => setting("terminal.fontSize");
  const lineHeight = () => Math.round(fontSize() * setting("terminal.lineHeight") / 100);
  createEffect(() => [fontSize(), lineHeight()] as const, ([font, line]) => {
    output.style.setProperty(css.terminalFontVar, font + "px");
    output.style.setProperty(css.terminalLineVar, line + "px");
  });

  // Dropped files go in as their paths, quoted for the local shell.
  const [dropping, setDropping] = createSignal(false);
  const over = (p: Point) => {
    if (!session.live() || (props.compact && session.previews.visible()) || !root.clientHeight) return false;
    const hit = document.elementFromPoint(p.x, p.y);
    return !!hit && root.contains(hit);
  };

  onSettled(() => watchDropZone({
    over: p => setDropping(() => over(p)),
    leave: () => setDropping(() => false),
    drop(paths, p) {
      setDropping(() => false);
      if (paths.length && over(p)) void session.dropPaths(paths);
    },
  }, () => postNotice(sessionNotices.dropZoneFailed("terminal"))));

  function pressMobileKey(item: TerminalKeyDef) {
    if (item.kind === "ctrl") {
      session.toggleCtrl();
      return;
    }
    const ctrl = session.ctrlMod();
    if (ctrl) session.clearCtrl();
    if (item.kind === "key") {
      void session.write({ Key: { key: item.key, ctrl: !!item.ctrl || ctrl, alt: false, shift: false } });
    } else if (ctrl) {
      void session.write({ Key: { key: item.text, ctrl: true, alt: false, shift: false } });
    } else {
      void session.write({ Text: item.text });
    }
  }

  return <TerminalContext value={session}><PreviewSplit compact={props.compact} previews={session.previews} home={props.directory} session={props.tab} active={props.active} onAddWorkspace={props.openProject}>
    <section ref={root} class={css.session} aria-label="터미널" data-dropping={dropping() ? "yes" : undefined}>
      <SessionHeading connected={session.live()}>
        <strong>{session.terminalFrame()?.directory || props.directory || "~"}</strong>
      </SessionHeading>
      <NoticeSlot slot="terminal" scope={props.tab} />
      <div class={css.output} ref={output}>
        <Show when={dropping()}>
          <div class={css.dropHint} aria-hidden="true">놓으면 경로를 터미널에 넣습니다</div>
        </Show>
        <TerminalSurface />
      </div>
      <Show when={props.compact}>
        <div class={css.keyBar} role="toolbar" aria-label="터미널 키">
          {MOBILE_KEYS.map(item =>
            <button type="button" class={css.keyButton} tabindex={-1}
              aria-label={item.aria}
              aria-pressed={item.kind === "ctrl" ? (session.ctrlMod() ? "true" : "false") : undefined}
              disabled={!session.live()}
              onPointerDown={e => e.preventDefault()}
              onClick={() => pressMobileKey(item)}>
              {item.label}
            </button>)}
        </div>
      </Show>
    </section>
  </PreviewSplit></TerminalContext>;
}
