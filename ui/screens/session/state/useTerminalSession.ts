import { createEffect, createSignal, onSettled } from "solid-js";
import { activeHost, currentStatus, watchStatus } from "../../../services/host";
import {
  dropText,
  onWake,
  readFrame,
  rest,
  send,
  start,
  type Frame,
  type Input,
} from "../../../services/terminal";
import { clearNotice, postNotice } from "../../../shared/interactions/notices";
import { registerPullRefresh } from "../../../shared/interactions/pullRefresh";
import { setting } from "../../../shared/state/settings";
import { sessionNotices } from "../notices";
import { rememberCommand } from "./commandHistory";
import { afterInput, EMPTY_LINE, isEnter, lineEdit, type CommandLine } from "./commandLine";
import { inputQueue } from "./inputQueue";
import type { SessionPreviews } from "./views";

/** The width the shell starts at before the view has been measured. */
const FALLBACK_COLUMNS = 80;
/** Column range accepted by the terminal. */
const MIN_COLUMNS = 10;
const MAX_COLUMNS = 320;

/** How often a hidden tab with a command to run reads its frame (it waits for the shell's prompt). Any other
 * hidden tab reads nothing: it keeps the screen it has, and its shell's next output only lights its LED. */
const HIDDEN_READ_MS = 1000;
/** A shell has drawn what it was sent after this long; an earlier screen may still show the line before it. */
const ECHO_MS = 250;
/** A read the link was too busy for is asked again after this long. */
const RETRY_MS = 250;
const NO_KEYS = { ctrl: false, alt: false };

export interface TerminalSessionOptions {
  tab: () => string;
  directory: () => string | null;
  active: () => boolean;
  anchor: () => HTMLElement;
  /** A command to type once the shell first shows its prompt (an adapter install, an account's login). */
  command?: () => string | null;
  /** The key of the account whose agent CLI the shell starts signed in to (an account's login). */
  account?: () => string | null;
  env?: () => [string, string][] | undefined;
  /** The command is done: the shell shows its prompt again (`ok` unless it said the command failed), or has ended. */
  onCommandDone?: (ok: boolean) => void;
  /** The shell printed while the tab is not shown. */
  onUnseen?: () => void;
  previews?: SessionPreviews;
}

/** A terminal tab's shell: its screen, read by revision deltas, and what is typed into it. */
export function useTerminalSession(options: TerminalSessionOptions) {
  // Ctrl and Alt pressed on the key panel, held for the next key.
  const [held, setHeld] = createSignal(NO_KEYS);
  function takeHeld() {
    const keys = held();
    setHeld(() => NO_KEYS);
    return keys;
  }

  const [terminalFrame, setTerminalFrame] = createSignal<Frame>();
  const [live, setLive] = createSignal(false);
  /** What is typed now goes to a program that hides it (a password prompt), as the shell's screen says. */
  const secretInput = () => live() && !!terminalFrame()?.secret_input;
  const [columns, setColumns] = createSignal(FALLBACK_COLUMNS);
  const size = () => ({ cols: columns(), rows: setting("terminal.rows") });
  let sentSize: ReturnType<typeof size> | undefined;
  const [focusSeq, setFocusSeq] = createSignal(0);
  const requestFocus = () => setFocusSeq(n => n + 1);
  const { previews } = options;
  // The last preview tab closed: back to typing.
  let previewed = 0;
  if (previews) {
    createEffect(() => [previews.tabs().length, options.active()] as const, ([count, active]) => {
      if (previewed && !count && active) requestAnimationFrame(requestFocus);
      previewed = count;
    });
  }

  let timer = 0;
  let disposed = false;
  let pending = 0;
  let openingLink = false;
  let fastUntil = 0;
  let polling = false;
  let resting = false;
  let listening = false;
  let woken = false;
  let revision = 0;
  /** The tab's own shell as it was started with, none for the settings' one. A command of the app's is
   * written for the shell the computer picks (""), which marks its prompt. */
  let shell: string | undefined;
  /** The tab's first command: typed, running in the shell, done. */
  let command: "typed" | "running" | "done" | undefined;

  /** Reads on from rest: `now`, or after `HIDDEN_READ_MS` for a hidden tab its shell's output woke. */
  function wake(now = false) {
    if (!resting || disposed) return;
    resting = false;
    clearTimeout(timer);
    timer = window.setTimeout(poll, now || options.active() ? 0 : HIDDEN_READ_MS);
  }

  function navigate() {
    fastUntil = performance.now() + 400;
    resting = false;
    if (!polling && !disposed) {
      clearTimeout(timer);
      timer = window.setTimeout(poll, 8);
    }
  }

  const enqueue = inputQueue(input => send(options.tab(), input).then(() => {
    wake(true);
    navigate();
    return true;
  }, e => {
    if (typeof input === "object" && "Wheel" in input) return false;
    if (e === "OFFLINE" || currentStatus().link !== "open") return false;
    postNotice(sessionNotices.terminalInputFailed(e));
    return false;
  }));

  // The command line at the prompt. What is sent changes it at once (commandLine.ts); once the shell had
  // the time to draw that, its screen says what the line is.
  let line = EMPTY_LINE;
  const [commandLine, setCommandLine] = createSignal<CommandLine>(EMPTY_LINE);
  const [atPrompt, setAtPrompt] = createSignal(false);
  let prompting = false;
  /** False while the shell changed the line by itself (completion, its history) and has not drawn it yet. */
  let known = true;
  /** When the last input, and the last Enter, reached the shell: Infinity on the way, 0 once its screen was read. */
  let sentAt = 0, enteredAt = 0;
  let last: Promise<boolean> | undefined;
  /** Commits the text a keyboard is composing in one of the terminal's fields; null while none does. */
  let commit: (() => void) | null = null;

  /** Tells of a composition's start (`end` commits it early) and of its end (null). */
  function compose(end: (() => void) | null) {
    // The screen was not taken while it went on; read it now.
    if (commit && !end) {
      sentAt ||= performance.now();
      wake(true);
    }
    commit = end;
  }
  /** Before anything but the keyboard types: what is being composed comes first, and is done. */
  function commitComposing() {
    const end = commit;
    compose(null);
    end?.();
  }

  function showLine(next: CommandLine) {
    if (next.text === line.text && next.cursor === line.cursor) return;
    line = next;
    setCommandLine(() => next);
  }
  function showPrompt(on: boolean) {
    prompting = on;
    setAtPrompt(() => on);
  }

  function follow(input: Input, sent: Promise<boolean>) {
    if ("Resize" in input || "Wheel" in input || "Click" in input) return;
    const enter = isEnter(input), command = line.text;
    if (enter) {
      // Only what the user enters at the shell's own prompt, never hidden typing; a Submit is the app's own.
      if ("Key" in input && prompting && known && !secretInput()) void sent.then(ok => { if (ok) rememberCommand(command); });
      showPrompt(false);
      enteredAt = Infinity;
    }
    const next = afterInput(line, input);
    known = enter || known && next !== null;
    if (next) showLine(next);
    last = sent;
    sentAt = Infinity;
    void sent.then(() => {
      if (enter) enteredAt = performance.now();
      if (last === sent) sentAt = performance.now();
      wake(true);
    });
  }

  /** Takes the prompt and its line from the screen a read begun at `asked` found. */
  function readLine(frame: Frame | undefined, asked: number) {
    if (!frame) return;
    if (asked >= enteredAt) showPrompt(frame.shell_prompt && !frame.ended);
    if (asked < sentAt + ECHO_MS) return;
    sentAt = 0;
    // The keyboard rewrites what it is composing; an older line from the screen must not get in between.
    if (!frame.command_line || commit) return;
    known = true;
    showLine(frame.command_line);
  }

  function write(input: Input) {
    if (!live()) return Promise.resolve(false);
    const sent = queueInput(input);
    follow(input, sent);
    return sent;
  }

  /** Makes the command line read `text` with the shell's cursor at `cursor` (its end). */
  function editLine(text: string, cursor?: number) {
    const edit = lineEdit(line, text, cursor);
    if (edit) void write(edit);
    // A text that changed after the cursor too leaves it there.
    const move = edit && lineEdit(line, text, cursor);
    if (move) void write(move);
  }

  function queueInput(input: Input) {
    if (pending >= 64) {
      postNotice(sessionNotices.terminalQueueFull());
      return Promise.resolve(false);
    }
    pending++;
    return enqueue(input).finally(() => pending--);
  }

  /** As in the chat: `flip` (a Ctrl+click) swaps where a web address opens. */
  async function openLink(target: string, flip = false) {
    if (!previews || openingLink) return;
    openingLink = true;
    try {
      if (!(await previews.go(target, { browser: setting("links.webInBrowser") !== flip }))) requestFocus();
    } catch (reason) {
      postNotice(sessionNotices.terminalLinkFailed(reason, target));
    } finally {
      openingLink = false;
    }
  }

  /** Dropped files go in as their paths, quoted for this shell, in one paste. */
  async function dropPaths(paths: string[]) {
    try {
      const text = await dropText(paths, shell);
      if (live()) void write({ Paste: text });
    } catch (e) {
      postNotice(sessionNotices.terminalDropFailed(e));
      return;
    }
    requestFocus();
  }

  function fitColumns(cols: number) {
    setColumns(() => Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, cols)));
  }

  function fail(reason?: unknown) {
    setLive(() => false);
    if (reason === "OFFLINE" || currentStatus().link !== "open") {
      clearNotice("terminal", options.tab(), "shell");
      return;
    }
    postNotice(sessionNotices.terminalShellFailed(options.tab(), reason, shell ?? setting("terminal.shell"), () => void connect()));
  }

  function isSelectingOutput(): boolean {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.anchorNode) return false;
    const el = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement;
    return options.anchor().contains(sel.anchorNode) && !el?.closest("textarea, input");
  }

  /** Types the tab's first command once the shell shows its prompt, and tells when it is done: the
   * prompt is back, or the shell ended. `ran`: the command was running before `frame` was read. */
  function runCommand(frame: Frame | undefined, ran: boolean) {
    const text = options.command?.();
    if (ran && (frame?.shell_prompt || frame?.ended)) {
      command = "done";
      options.onCommandDone?.(!!frame?.shell_prompt && !frame.command_failed);
    } else if (!command && text && frame?.shell_prompt) {
      command = "typed";
      void write({ Submit: text }).then(ok => { command = ok ? "running" : undefined; });
    }
  }

  async function poll() {
    if (disposed || polling) return;
    polling = true;
    try {
      const shown = options.active();
      // Hidden with a screen and no command to see through: hear the next output once, then wait to be shown.
      if (!shown && revision && !(options.command?.() && command !== "done")) {
        resting = true;
        if (listening && !await rest(options.tab(), revision).catch(() => true) && !disposed) options.onUnseen?.();
        return;
      }
      let wait = false;
      if (!isSelectingOutput() || !revision) {
        const base = terminalFrame();
        const asked = revision, askedAt = performance.now(), ran = command === "running";
        // Caught up with nothing typed on its way and no command to type: the read waits for the shell's next output.
        wait = shown && !!asked && !sentAt && (ran || !options.command?.());
        const update = await readFrame(options.tab(), asked, wait);
        if (disposed) return;
        if (update && asked === revision) {
          const next = update.frame;
          // The rows held unchanged, line for line: the update starts where they end.
          if (update.prefix) {
            const from = next.first - base!.first;
            next.rows = base!.rows.slice(from, from + update.prefix).concat(next.rows);
          }
          revision = update.revision;
          setTerminalFrame(() => next);
          readLine(next, askedAt);
          runCommand(next, ran);
          if (next.ended) {
            setLive(() => false);
            postNotice(sessionNotices.terminalShellEnded(options.tab(), () => void connect()));
            return;
          }
        } else if (!update) {
          readLine(base, askedAt);
          runCommand(base, ran);
        }
        // A hidden tab seeing its command through rests until the shell prints again; `terminal-wake` and
        // showing the tab read on.
        if (!shown && ran && listening && !sentAt) {
          woken = false;
          if (await rest(options.tab(), revision).catch(() => false)) {
            if (disposed) return;
            if (!woken) {
              resting = true;
              return;
            }
          }
        }
      }
      timer = window.setTimeout(poll, !shown ? HIDDEN_READ_MS : wait ? 0 : performance.now() < fastUntil ? 16 : 50);
    } catch (reason) {
      if (disposed) return;
      // A call the link could not take or confirm says nothing of the shell: read again.
      if (reason === "BUSY" || reason === "UNCONFIRMED") timer = window.setTimeout(poll, RETRY_MS);
      else fail(reason);
    } finally {
      polling = false;
    }
  }

  async function connect() {
    clearNotice("terminal", options.tab(), "shell");
    try {
      const nextSize = size();
      sentSize = nextSize;
      revision = 0;
      shell = options.command?.() ? "" : undefined;
      // A view-only device reads the running shell; starting one is input.
      if (activeHost.canNow("manage")) await start(options.tab(), nextSize, options.directory(), options.account?.(), shell, options.env?.());
      if (disposed) return;
      setLive(() => true);
      resting = false;
      void poll();
    } catch (reason) {
      fail(reason);
    }
  }

  // The first width measurement may arrive while the shell is starting.
  createEffect(() => live() ? size() : null, next => {
    if (!next || disposed || (next.cols === sentSize?.cols && next.rows === sentSize.rows)) return;
    sentSize = next;
    void queueInput({ Resize: next });
  });

  createEffect(() => options.active() && live(), ready => {
    if (!ready) return;
    const frame = requestAnimationFrame(requestFocus);
    return () => cancelAnimationFrame(frame);
  });

  // Shown again: take the keyboard, read at once, and bind pull-to-refresh while active.
  createEffect(options.active, active => {
    if (!active) return;
    wake(true);
    return registerPullRefresh(async () => {
      if (!live()) {
        await connect();
        return;
      }
      resting = false;
      clearTimeout(timer);
      await poll();
    });
  });

  onSettled(() => {
    let link = "";
    const stopLink = watchStatus(next => {
      const was = link;
      link = next.link;
      if (next.link === "open" && was && was !== "open" && !disposed && !live() && !polling) void connect();
    });
    void connect();
    const stopWake = onWake(tab => {
      if (tab !== options.tab()) return;
      woken = true;
      wake();
    });
    stopWake.then(() => { listening = true; }, () => {});
    return () => {
      disposed = true;
      clearNotice("terminal", options.tab());
      stopLink();
      void stopWake.then(stop => stop(), () => {});
      clearTimeout(timer);
    };
  });

  return {
    tab: options.tab,
    active: options.active,
    fitColumns,
    held,
    toggleHeld: (key: "ctrl" | "alt") => setHeld(keys => ({ ...keys, [key]: !keys[key] })),
    takeHeld,
    terminalFrame,
    live,
    secretInput,
    size,
    pending: () => pending,
    focusSeq,
    requestFocus,
    connect,
    write,
    commandLine,
    atPrompt,
    editLine,
    compose,
    commitComposing,
    openLink,
    dropPaths,
  };
}

export type TerminalSession = ReturnType<typeof useTerminalSession>;
