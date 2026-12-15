import MessagesSquare from "@lucide/solid/icons/messages-square";
import SquareTerminal from "@lucide/solid/icons/square-terminal";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { watchDropZone, type Point } from "../../services/external";
import type { Project, Provider as CatalogProvider } from "../../services/bake";
import { SlideToggle } from "../../shared/components/SlideToggle";
import { Snackbar } from "../../shared/components/Snackbar";
import { followDrawerDrag, type DrawerPull } from "../../shared/interactions/drawerPull";
import { setting } from "../../shared/state/settings";
import { ChatView } from "./chat/ChatView";
import type { Reported } from "./labels";
import { ReportsBanner } from "./ReportsBanner";
import { TerminalContext } from "./session/terminalContext";
import { useTerminalSession } from "./session/useTerminalSession";
import { SourceDialog } from "./SourcePreview";
import { StartupMenuDialog } from "./StartupMenuDialog";
import { TerminalSurface } from "./surface/TerminalSurface";
import * as css from "./Terminal.css";

export type { Reported };

/** One sidebar tab's session. A hidden tab keeps its shell, screen and drafts; it reads its
 * frame slowly while an agent runs or its sidebar dot is lit, so a queued agent start still goes
 * out. Otherwise, once nothing waits to be read, it stops until shown or its shell prints. */
export function Terminal(props: {
  compact: boolean;
  onStatus: (status: string) => void;
  tab: string;
  directory: string | null;
  active: boolean;
  project: () => Project;
  defaultCatalog: CatalogProvider[];
  onActivity?: (state: Reported) => void;
  /** Another project folder picked on the start screen opens as a new workspace. */
  openProject?: (path: string, name: string) => void;
  /** A rightward drag on the chat page pulls the workspace drawer out under the finger. */
  pullDrawer?: DrawerPull;
}) {
  let root!: HTMLElement;
  let output!: HTMLDivElement;

  const session = useTerminalSession({
    tab: () => props.tab,
    directory: () => props.directory,
    active: () => props.active,
    compact: () => props.compact,
    project: props.project,
    defaultCatalog: props.defaultCatalog,
    onStatus: status => props.onStatus(status),
    onActivity: state => props.onActivity?.(state),
    openProject: props.openProject,
    anchor: () => root,
    onResizeCols: cols => output.style.setProperty("--terminal-width", cols + "ch"),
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

  // Compact touch gestures: swipe between chat/terminal or pull the workspace drawer.
  const [showModes, setShowModes] = createSignal(false);
  let hideModes: number | undefined;
  let swipeOrigin: Touch | undefined;
  let drawerDrag: ReturnType<typeof followDrawerDrag> | undefined;

  function beginSwipe(e: TouchEvent) {
    swipeOrigin = undefined;
    drawerDrag?.end(e);
    drawerDrag = undefined;
    if (!props.compact || !session.chat() && session.originalSize() || e.touches.length !== 1 || !window.getSelection()?.isCollapsed) return;
    for (const node of e.composedPath()) {
      // Fixed-width TUI rows can overflow the terminal even when it fits the screen.
      if (node === output || node instanceof HTMLElement && node.dataset.surface === "yes") break;
      if (node instanceof HTMLElement && (node.matches("input,textarea,button,[contenteditable=true]") ||
        (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)))) return;
    }
    swipeOrigin = e.touches[0];
    if (session.chat() && props.pullDrawer) drawerDrag = followDrawerDrag(e, 1, props.pullDrawer);
  }

  function cancelSwipe(e: TouchEvent) {
    drawerDrag?.end(e);
    swipeOrigin = undefined;
  }

  function endSwipe(e: TouchEvent) {
    const origin = swipeOrigin;
    swipeOrigin = undefined;
    if (drawerDrag?.end(e)) return;
    if (!origin || !props.compact || e.touches.length || !window.getSelection()?.isCollapsed) return;
    const touch = e.changedTouches[0];
    if (!touch || touch.identifier !== origin.identifier) return;
    const dx = touch.clientX - origin.clientX;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(touch.clientY - origin.clientY) * 1.5) return;
    setShowModes(() => true);
    window.clearTimeout(hideModes);
    hideModes = window.setTimeout(() => setShowModes(() => false), 1000);
    session.switchMode(dx > 0);
  }

  // Dropped files: the backend quotes the paths for the local shell, then they go where
  // typing would go — the chat composer at its caret, or the terminal as one paste.
  const [dropping, setDropping] = createSignal(false);
  const over = (p: Point) => {
    if (!session.live() || session.source() || !root.clientHeight) return false;
    const hit = document.elementFromPoint(p.x, p.y);
    return !!hit && root.contains(hit);
  };

  onSettled(() => {
    const stopDrop = watchDropZone({
      over: p => setDropping(() => over(p)),
      leave: () => setDropping(() => false),
      drop(paths, p) {
        setDropping(() => false);
        if (paths.length && over(p)) void session.dropPaths(paths);
      },
    }, () => session.setError("파일 끌어놓기를 연결하지 못했습니다."));
    return () => {
      window.clearTimeout(hideModes);
      stopDrop?.();
    };
  });

  return <TerminalContext value={session}>
    <section ref={root} class={css.session} aria-label="로컬 셸" data-dropping={dropping() ? "yes" : undefined}>
      <StartupMenuDialog />
      <header class={css.header}>
        <Show when={!props.compact}>
          <strong>❯_　로컬 셸</strong>
          <span role="status" data-live={session.live() ? "yes" : "no"}>{session.status()}</span>
        </Show>
        <Show when={!session.live() && session.status() !== "연결 중"}>
          <button onClick={() => void session.connect()}>다시 연결</button>
        </Show>
        <div class={css.tabs} data-visible={showModes() ? "yes" : "no"}>
          <SlideToggle label="보기 방식" value={session.chat() ? "chat" : "terminal"}
            options={[{ value: "chat", label: "채팅", icon: <MessagesSquare /> }, { value: "terminal", label: "터미널", icon: <SquareTerminal /> }]}
            pick={value => session.switchMode(value === "chat")} />
        </div>
      </header>
      <Snackbar message={session.error()} urgent dismiss={() => session.setError("")} />
      <Show when={session.source()} keyed>{file =>
        <SourceDialog source={file} close={session.closeSource} />}
      </Show>
      <div class={css.output} ref={output} data-mode={session.chat() ? "chat" : "terminal"}
        onTouchStart={beginSwipe} onTouchMove={e => drawerDrag?.move(e)} onTouchEnd={endSwipe} onTouchCancel={cancelSwipe}>
        <Show when={dropping()}>
          <div class={css.dropHint} aria-hidden="true">놓으면 경로를 {session.chat() ? "입력칸에" : "터미널에"} 넣습니다</div>
        </Show>
        <TerminalSurface />
        <ChatView />
      </div>
      <Show when={props.compact && !session.chat()}>
        <div class={css.viewTools}>
          <button class={css.viewButton} onClick={() => session.switchMode(true)}>채팅</button>
          <button class={css.viewButton} onClick={session.toggleOriginalSize}>
            {session.originalSize() ? "폭 맞춤" : "원본 크기"}
          </button>
        </div>
      </Show>
      <ReportsBanner />
    </section>
  </TerminalContext>;
}
