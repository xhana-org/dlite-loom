import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { watchDropZone, type Point } from "../../services/external";
import { NoticeSlot } from "../../shared/components/NoticeSlot";
import { postNotice } from "../../shared/interactions/notices";
import { setting } from "../../shared/state/settings";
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
    onCommandDone: ok => props.onCommandDone?.(ok),
    onUnseen: () => props.onUnseen?.(),
    previews: props.previews,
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
    if (!session.live() || (props.compact && props.previews.visible()) || !root.clientHeight) return false;
    const hit = document.elementFromPoint(p.x, p.y);
    return !!hit && root.contains(hit);
  };

  onSettled(() => {
    const releaseHost = registerOverlayHost("terminal", () => props.active);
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
