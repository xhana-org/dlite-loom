import { createEffect, createSignal, onSettled, Show } from "solid-js";
import ZoomIn from "@lucide/solid/icons/zoom-in";
import ZoomOut from "@lucide/solid/icons/zoom-out";
import { watchDropZone, type Point } from "../../services/external";
import { Snackbar } from "../../shared/components/Snackbar";
import { setting } from "../../shared/state/settings";
import { TerminalContext } from "./state/terminalContext";
import { useTerminalSession } from "./state/useTerminalSession";
import { SourceDialog } from "./SourcePreview";
import { TerminalSurface } from "./terminal/TerminalSurface";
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
  onStatus: (status: string) => void;
  tab: string;
  directory: string | null;
  active: boolean;
  /** A command to type once the shell is ready (an agent adapter install). */
  command?: string | null;
  onCommandSent?: () => void;
}) {
  let root!: HTMLElement;
  let output!: HTMLDivElement;

  const session = useTerminalSession({
    tab: () => props.tab,
    directory: () => props.directory,
    active: () => props.active,
    compact: () => props.compact,
    onStatus: status => props.onStatus(status),
    anchor: () => root,
    onResizeCols: cols => output.style.setProperty("--terminal-width", cols + "ch"),
    command: () => props.command ?? null,
    onCommandSent: () => props.onCommandSent?.(),
  });

  /** The terminal view draws at terminal.fontSize px on lines of terminal.lineHeight % of it, apart from the app's text size. */
  const fontSize = () => setting("terminal.fontSize");
  const lineRatio = () => setting("terminal.lineHeight") / 100;
  const lineHeight = () => Math.round(fontSize() * lineRatio());
  createEffect(() => [fontSize(), lineHeight(), lineRatio()] as const, ([font, line, ratio]) => {
    output.style.setProperty(css.terminalFontVar, font + "px");
    output.style.setProperty(css.terminalLineVar, line + "px");
    output.style.setProperty(css.terminalRatioVar, String(ratio));
  });

  // Dropped files go in as their paths, quoted for the local shell.
  const [dropping, setDropping] = createSignal(false);
  const over = (p: Point) => {
    if (!session.live() || session.source() || !root.clientHeight) return false;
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
  }, () => session.setError("파일 끌어놓기를 연결하지 못했습니다.")));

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

  return <TerminalContext value={session}>
    <section ref={root} class={css.session} aria-label="터미널" data-dropping={dropping() ? "yes" : undefined}>
      <header class={css.header}>
        <Show when={!props.compact}>
          <strong>❯_　터미널</strong>
          <span role="status" data-live={session.live() ? "yes" : "no"}>{session.status()}</span>
        </Show>
        <Show when={!session.live() && session.status() !== "연결 중"}>
          <button onClick={() => void session.connect()}>다시 연결</button>
        </Show>
      </header>
      <Snackbar message={session.error()} urgent dismiss={() => session.setError("")} />
      <Show when={session.source()} keyed>{file =>
        <SourceDialog source={file} close={session.closeSource} />}
      </Show>
      <div class={css.output} ref={output}>
        <Show when={dropping()}>
          <div class={css.dropHint} aria-hidden="true">놓으면 경로를 터미널에 넣습니다</div>
        </Show>
        <TerminalSurface />
        <Show when={props.compact}>
          <button type="button" class={css.zoomButton} tabindex={-1}
            aria-label={session.originalSize() ? "폭 맞춤" : "원본 크기"}
            data-tip={session.originalSize() ? "폭 맞춤" : "원본 크기"}
            onPointerDown={e => e.preventDefault()}
            onClick={session.toggleOriginalSize}>
            <Show when={session.originalSize()} fallback={<ZoomIn />}><ZoomOut /></Show>
          </button>
        </Show>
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
  </TerminalContext>;
}
