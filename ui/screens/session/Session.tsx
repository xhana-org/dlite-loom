import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { watchDropZone, type Point } from "../../services/external";
import { NoticeSlot } from "../../shared/components/NoticeSlot";
import { postNotice } from "../../shared/interactions/notices";
import { watchPinch } from "../../shared/interactions/pinch";
import { changeSetting, setting, settingsView } from "../../shared/state/settings";
import { ChatFileOverlay } from "./chat/ChatFileOverlay";
import { sessionNotices } from "./notices";
import { registerOverlayHost } from "./state/chatFileOverlay";
import { TerminalContext } from "./state/terminalContext";
import { useTerminalSession } from "./state/useTerminalSession";
import type { SessionPreviews } from "./state/views";
import { CommandBar } from "./terminal/CommandBar";
import { TerminalSurface } from "./terminal/TerminalSurface";
import { SessionHeading } from "./SessionHeading";
import * as css from "./Session.css";

/** A terminal tab: a shell in the workspace's folder, for running commands. A hidden tab keeps
 * its shell and the screen it read last, with no rows drawn; it reads again once shown, and its
 * shell's output meanwhile lights the tab's LED. */
export function Session(props: {
  compact: boolean;
  tab: string;
  directory: string | null;
  active: boolean;
  /** The tab's preview, where its links open. */
  previews: SessionPreviews;
  /** A command to type once the shell is ready (an agent adapter install, an account's login). */
  command?: string | null;
  /** The account whose agent CLI the shell starts signed in to. */
  account?: string | null;
  /** What the shell's environment gets besides. */
  env?: [string, string][];
  /** The command is done: the shell shows its prompt again (`ok` unless it said the command failed), or has ended. */
  onCommandDone?: (ok: boolean) => void;
  /** The shell printed while the tab is not shown. */
  onUnseen?: () => void;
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
    env: () => props.env,
    onCommandDone: ok => props.onCommandDone?.(ok),
    onUnseen: () => props.onUnseen?.(),
    previews: props.previews,
  });

  /** The terminal view draws at terminal.fontSize px on lines of terminal.lineHeight % of it, apart from the app's text size.
   * A pinch or Ctrl+wheel on the view shows its size at once and saves it when the gesture settles. */
  const [zoomed, setZoomed] = createSignal<number | null>(null);
  const fontSize = () => zoomed() ?? setting("terminal.fontSize");
  const lineHeight = () => Math.round(fontSize() * setting("terminal.lineHeight") / 100);
  createEffect(() => [fontSize(), lineHeight()] as const, ([font, line]) => {
    output.style.setProperty(css.terminalFontVar, font + "px");
    output.style.setProperty(css.terminalLineVar, line + "px");
  });

  const fontLimits = () => {
    const rule = settingsView().keys.find(k => k.key === "terminal.fontSize");
    return rule?.kind === "count" ? rule : { min: 1, max: Infinity };
  };
  /** The size being shown while a zoom gesture runs; the signal only draws it. */
  let live: number | null = null;
  let wheelAt = 0;
  let saveTimer: number | undefined;
  const show = (size: number) => {
    const { min, max } = fontLimits();
    live = Math.min(max, Math.max(min, Math.round(size)));
    setZoomed(() => live);
  };
  const save = () => {
    window.clearTimeout(saveTimer);
    const size = live;
    live = null;
    if (size != null && size !== setting("terminal.fontSize")) void changeSetting("terminal.fontSize", size).catch(console.error);
    setZoomed(() => null);
  };
  const wheelZoom = (e: WheelEvent) => {
    if (!e.ctrlKey || !e.deltaY) return;
    e.preventDefault();
    if (live == null) wheelAt = setting("terminal.fontSize");
    const { min, max } = fontLimits();
    // A mouse notch (100px) is 1px of text; a touchpad pinch sends many small deltas.
    wheelAt = Math.min(max, Math.max(min, wheelAt - (e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) / 100));
    show(wheelAt);
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(save, 400);
  };

  // Dropped files go in as their paths, quoted for the local shell.
  const [dropping, setDropping] = createSignal(false);
  const over = (p: Point) => {
    if (!session.live() || (props.compact && props.previews.visible()) || !root.clientHeight) return false;
    const hit = document.elementFromPoint(p.x, p.y);
    return !!hit && root.contains(hit);
  };

  onSettled(() => {
    const releaseHost = registerOverlayHost("terminal", () => props.active);
    let pinchFrom = 0;
    const stopPinch = watchPinch(output, {
      start: () => { pinchFrom = setting("terminal.fontSize"); },
      move: scale => show(pinchFrom * scale),
      end: save,
    });
    output.addEventListener("wheel", wheelZoom, { passive: false });
    const releaseDrop = watchDropZone({
      over: p => setDropping(() => over(p)),
      leave: () => setDropping(() => false),
      drop(paths, p) {
        setDropping(() => false);
        if (paths.length && over(p)) void session.dropPaths(paths);
      },
    }, () => postNotice(sessionNotices.dropZoneFailed("terminal")));
    return () => {
      releaseHost();
      stopPinch();
      output.removeEventListener("wheel", wheelZoom);
      window.clearTimeout(saveTimer);
      releaseDrop?.();
    };
  });

  return <TerminalContext value={session}>
    <section ref={root} class={css.session} aria-label="터미널" data-dropping={dropping() ? "yes" : undefined}>
      <SessionHeading connected={session.live()} active={props.active}>
        <strong>{session.terminalFrame()?.directory || props.directory || "~"}</strong>
      </SessionHeading>
      <NoticeSlot slot="terminal" scope={props.tab} />
      <div class={css.output} ref={output}>
        <Show when={dropping()}>
          <div class={css.dropHint} aria-hidden="true">놓으면 경로를 터미널에 넣습니다</div>
        </Show>
        <TerminalSurface />
        <ChatFileOverlay active={props.active} />
      </div>
      <CommandBar tab={props.tab} />
    </section>
  </TerminalContext>;
}
