import { createEffect, createSignal, onSettled } from "solid-js";
import { can, currentStatus, watchStatus } from "../../../services/host";
import {
  dropText,
  onWake,
  openTarget,
  readFrame,
  rest,
  send,
  start,
  type Frame,
  type Input,
} from "../../../services/terminal";
import { clearNotice, postNotice } from "../../../shared/interactions/notices";
import { setting } from "../../../shared/state/settings";
import { errors } from "../labels";
import { inputQueue } from "./inputQueue";
import { createPreviewTabs } from "./previewTabs";

/** The width the shell starts at before the view has been measured. */
const FALLBACK_COLUMNS = 80;
/** Column range accepted by the terminal. */
const MIN_COLUMNS = 10;
const MAX_COLUMNS = 320;

/** How often a hidden tab with a command to run reads its frame (it waits for the shell's prompt). */
const HIDDEN_READ_MS = 1000;

export interface TerminalSessionOptions {
  tab: () => string;
  directory: () => string | null;
  active: () => boolean;
  compact: () => boolean;
  onStatus: (status: string) => void;
  anchor: () => HTMLElement;
  /** A command to type once the shell first shows its prompt (an adapter install). */
  command?: () => string | null;
  onCommandSent?: () => void;
}

/** A terminal tab's shell: its screen, read by revision deltas, and what is typed into it. */
export function useTerminalSession(options: TerminalSessionOptions) {
  const [ctrlMod, setCtrlMod] = createSignal(false);

  const [terminalFrame, setTerminalFrame] = createSignal<Frame>();
  const [live, setLive] = createSignal(false);
  const [status, setStatus] = createSignal("연결 중");
  const [size, setSize] = createSignal({ cols: FALLBACK_COLUMNS, rows: setting("terminal.rows") });

  function reportActionError(summary: string, detail?: string) {
    if (!summary) return;
    postNotice({ slot: "global", id: "terminal-action", tone: "error", summary, detail });
  }
  /** Columns that fit the view's width, once it has been measured. */
  let fitted: number | null = null;
  const [focusSeq, setFocusSeq] = createSignal(0);
  const requestFocus = () => setFocusSeq(n => n + 1);
  const previews = createPreviewTabs({
    resolve: target => openTarget(options.tab(), target),
    base: options.directory,
    onEmpty: () => requestAnimationFrame(requestFocus),
  });

  let timer = 0;
  let disposed = false;
  let pending = 0;
  let openingLink = false;
  let fastUntil = 0;
  let polling = false;
  let hiddenRead = 0;
  let resting = false;
  let listening = false;
  let woken = false;
  let revision = 0;
  let commandSent = false;

  function wake(now = false) {
    if (now) hiddenRead = 0;
    if (!resting || disposed) return;
    resting = false;
    clearTimeout(timer);
    timer = window.setTimeout(poll, 0);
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
    const message = errors[String(e)] ?? "입력을 전달하지 못했습니다.";
    reportActionError(message);
    return false;
  }));

  function write(input: Input) {
    if (!live()) return Promise.resolve(false);
    if (pending >= 64) {
      reportActionError(errors.busy!);
      return Promise.resolve(false);
    }
    pending++;
    return enqueue(input).finally(() => pending--);
  }

  /** As in the chat: `flip` (a Ctrl+click) swaps where a web address opens. */
  async function openLink(target: string, flip = false) {
    if (openingLink) return;
    openingLink = true;
    try {
      if (!(await previews.go(target, { browser: setting("links.webInBrowser") !== flip }))) requestFocus();
    } catch (reason) {
      reportActionError(errors[String(reason)] ?? errors.link!, target);
    } finally {
      openingLink = false;
    }
  }

  /** Dropped files go in as their paths, quoted for this shell, in one paste. */
  async function dropPaths(paths: string[]) {
    try {
      const text = await dropText(paths);
      if (live()) void write({ Paste: text });
    } catch (e) {
      reportActionError(errors[String(e)] ?? errors.drop!);
      return;
    }
    requestFocus();
  }

  /** The shell's size follows the view: the width in columns, the rows from settings. */
  function resize(next: { cols: number; rows: number }) {
    const cur = size();
    if (disposed || !live() || next.cols === cur.cols && next.rows === cur.rows) return;
    setSize(() => next);
    void write({ Resize: next });
  }

  function fitColumns(cols: number) {
    fitted = Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, cols));
    resize({ cols: fitted, rows: size().rows });
  }

  function fail(reason?: unknown) {
    setLive(() => false);
    if (reason === "OFFLINE" || currentStatus().link !== "open") {
      setStatus(() => "연결 중");
      clearNotice("terminal", options.tab(), "shell");
      return;
    }
    setStatus(() => "연결 실패");
    postNotice({
      slot: "terminal",
      scope: options.tab(),
      id: "shell",
      tone: "error",
      summary: "로컬 셸에 연결하지 못했습니다.",
      detail: typeof reason === "string" && reason ? reason : undefined,
      action: { label: "다시 연결", run: () => void connect() },
    });
  }

  function isSelectingOutput(): boolean {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.anchorNode) return false;
    const el = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement;
    return options.anchor().contains(sel.anchorNode) && !el?.closest("textarea, input");
  }

  /** Types the tab's first command once the shell shows its prompt. */
  function runCommand(frame: Frame) {
    const command = options.command?.();
    if (commandSent || !command || !frame.shell_prompt) return;
    commandSent = true;
    void write({ Submit: command }).then(ok => {
      if (ok) options.onCommandSent?.();
      else commandSent = false;
    });
  }

  async function poll() {
    if (disposed || polling) return;
    polling = true;
    try {
      const root = options.anchor();
      const shown = !!root.clientHeight;
      if ((shown || performance.now() - hiddenRead >= HIDDEN_READ_MS) && (!isSelectingOutput() || !revision)) {
        if (!shown) hiddenRead = performance.now();
        const base = terminalFrame();
        const asked = revision;
        const update = await readFrame(options.tab(), asked);
        if (disposed) return;
        if (update && asked === revision) {
          const next = update.frame;
          if (update.prefix) next.rows = base!.rows.slice(0, update.prefix).concat(next.rows);
          revision = update.revision;
          setTerminalFrame(() => next);
          runCommand(next);
          if (next.ended) {
            setLive(() => false);
            setStatus(() => "종료됨");
            postNotice({
              slot: "terminal",
              scope: options.tab(),
              id: "shell",
              tone: "info",
              summary: "셸이 종료되었습니다.",
              action: { label: "다시 연결", run: () => void connect() },
            });
            return;
          }
        }
        // Caught up (a shown tab whose read brought nothing new, a hidden tab after any read) with nothing
        // to type: rest until the shell prints again; `terminal-wake`, input and showing the tab read on.
        if (listening && (!shown || !update) && (commandSent || !options.command?.())) {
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
      timer = window.setTimeout(poll, !root.clientHeight ? 300 : performance.now() < fastUntil ? 16 : 50);
    } catch (reason) {
      fail(reason);
    } finally {
      polling = false;
    }
  }

  async function connect() {
    clearNotice("terminal", options.tab(), "shell");
    setStatus(() => "연결 중");
    try {
      const nextSize = { cols: fitted ?? size().cols, rows: setting("terminal.rows") };
      setSize(() => nextSize);
      revision = 0;
      // A view-only device reads the running shell; starting one is input.
      if (can("manage")) await start(options.tab(), nextSize, options.directory());
      if (disposed) return;
      setLive(() => true);
      setStatus(() => "연결됨");
      requestAnimationFrame(requestFocus);
      resting = false;
      void poll();
    } catch (reason) {
      fail(reason);
    }
  }

  // The first width measurement may arrive while the shell is starting.
  createEffect(() => live() ? setting("terminal.rows") : null, rows => {
    if (rows !== null) resize({ cols: fitted ?? size().cols, rows });
  });

  // Shown again: take the keyboard and read at once.
  createEffect(options.active, active => {
    if (!active) return;
    wake(true);
    if (live()) requestAnimationFrame(requestFocus);
  });

  createEffect(() => options.active() && options.compact() ? status() : null, value => {
    if (value !== null) options.onStatus(value);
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
    compact: options.compact,
    fitColumns,
    ctrlMod,
    toggleCtrl: () => setCtrlMod(v => !v),
    clearCtrl: () => setCtrlMod(() => false),
    terminalFrame,
    live,
    status,
    setError: (message: string) => reportActionError(message),
    previews,
    size,
    pending: () => pending,
    focusSeq,
    requestFocus,
    connect,
    write,
    openLink,
    dropPaths,
  };
}

export type TerminalSession = ReturnType<typeof useTerminalSession>;
