import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { Project, Provider as CatalogProvider } from "../../../services/bake";
import { can, watchStatus } from "../../../services/host";
import { loadSettings, onSettingsChanged, type SettingValues } from "../../../services/settings";
import {
  dropText,
  onWake,
  openTarget,
  readChat,
  readFrame,
  rest,
  send,
  start,
  type Call,
  type ChatCursor,
  type Frame,
  type Input,
  type SourcePreview,
  type Turn,
} from "../../../services/terminal";
import { setting } from "../../../shared/state/settings";
import { errors, reportOf, type Reported } from "../labels";
import { ensureAgents } from "./agentCatalog";
import { keep, liveEntries } from "./chatHistory";
import { inputQueue } from "./inputQueue";
import { useAgentSession } from "./useAgentSession";

/** How often a hidden tab reads its frame while it has a reason to (launch queues and reports
 * advance on reads, and the sidebar dot follows them). Without one it rests until woken. */
const HIDDEN_READ_MS = 1000;

export interface DraftEvent {
  text: string;
  mode: "insert" | "append";
  seq: number;
}

export interface TerminalSessionOptions {
  tab: () => string;
  directory: () => string | null;
  active: () => boolean;
  compact: () => boolean;
  project: () => Project;
  defaultCatalog: CatalogProvider[];
  onStatus: (status: string) => void;
  onActivity?: (state: Reported) => void;
  openProject?: (path: string, name: string) => void;
  anchor: () => HTMLElement;
  onResizeCols: (cols: number) => void;
}

export function useTerminalSession(options: TerminalSessionOptions) {
  const [chat, setChat] = createSignal(true);
  const [originalSize, setOriginalSize] = createSignal(false);
  const fitTerminal = () => options.compact() && !originalSize();

  const [terminalFrame, setTerminalFrame] = createSignal<Frame>();
  const [chatFrame, setChatFrame] = createSignal<Frame>();
  const [contentFrame, setContentFrame] = createSignal<Frame>();
  const frame = () => chat() ? chatFrame() : terminalFrame();
  const conversation = createMemo(() => liveEntries(contentFrame()?.blocks ?? []));

  // Turns frozen out of the terminal, as the backend classified them; the frame holds the rest.
  const [archived, setArchived] = createSignal<Turn[]>([]);
  const [shownCalls, setShownCalls] = createSignal<Map<string, Call[]>>(new Map());
  const [unsent, setUnsent] = createSignal<string[]>([]);
  const [seenPrompt, setSeenPrompt] = createSignal(false);
  const [live, setLive] = createSignal(false);
  const [status, setStatus] = createSignal("연결 중");
  const [error, setError] = createSignal("");
  const [elapsed, setElapsed] = createSignal<number | null>(null);
  const [source, setSource] = createSignal<SourcePreview | null>(null);
  const [size, setSize] = createSignal({ cols: setting("terminal.columns"), rows: setting("terminal.rows") });

  // Lightweight cross-view signals (facts) so views act on their own DOM without bind handles.
  const [focusSeq, setFocusSeq] = createSignal(0);
  const [draftEvent, setDraftEvent] = createSignal<DraftEvent | null>(null);
  const [chatScrollSeq, setChatScrollSeq] = createSignal(0);

  const requestFocus = () => setFocusSeq(n => n + 1);
  const requestChatScroll = () => setChatScrollSeq(n => n + 1);
  let draftCounter = 0;
  const insertDraft = (text: string) => setDraftEvent({ text, mode: "insert", seq: ++draftCounter });
  const appendDraft = (text: string) => setDraftEvent({ text, mode: "append", seq: ++draftCounter });

  const preparing = () => !frame()?.ended && !frame()?.agent && (!seenPrompt() || !!frame()?.shell_prompt);
  const centered = () => preparing() && !unsent().length && !archived().length && !conversation().some(b => b.turn != null);
  const activity = () => frame()?.activity;
  const reports = () => frame()?.reports;
  const state = () => activity()?.state ?? "idle";
  const activityLine = () => {
    const index = activity()?.line;
    return index == null ? "" : frame()?.rows[index]?.runs.map(run => run.text).join("").trim() ?? "";
  };

  let cursor: ChatCursor = { epoch: 0, turn: null, tail: 0 };
  let sentAt: number | undefined;
  let timer = 0;
  let disposed = false;
  let writing = false;
  let pending = 0;
  let composing = false;
  let openingLink = false;
  let fastUntil = 0;
  let polling = false;
  let hiddenRead = 0;
  let resting = false;
  let listening = false;
  let woken = false;
  let agentRunning = false;
  let reportsSending = false;
  let reported: Reported = null;
  let unsentSeq: number | undefined;
  let terminalRevision = 0;

  function markSubmission() {
    sentAt = Date.now();
    setElapsed(() => 0);
  }

  function present(next: Frame, asChat: boolean) {
    if (asChat) setChatFrame(() => next);
    else setTerminalFrame(() => next);
  }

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
    if (!chat() || typeof input === "object" && ("Key" in input || "StartupKey" in input || "Submit" in input || "Launch" in input || "ChatClick" in input)) navigate();
    return true;
  }, e => {
    if (typeof input === "object" && "Wheel" in input) return false;
    const message = errors[String(e)] ?? "입력을 전달하지 못했습니다.";
    if (message) setError(() => message);
    return false;
  }));

  function write(input: Input) {
    if (!live()) return Promise.resolve(false);
    if (pending >= 64) {
      setError(() => errors.busy!);
      return Promise.resolve(false);
    }
    pending++;
    return enqueue(input).finally(() => pending--);
  }

  const agent = useAgentSession({
    tab: options.tab,
    directory: options.directory,
    active: options.active,
    project: options.project,
    defaultCatalog: options.defaultCatalog,
    live,
    frame,
    state,
    disposed: () => disposed,
    isWriting: () => writing,
    setWriting: v => { writing = v; },
    write,
    focus: requestFocus,
    onError: message => setError(() => message),
  });

  function switchMode(next: boolean) {
    if (next === chat()) return;
    terminalRevision = 0;
    if (!next && chatFrame()?.startup_menu == null) setTerminalFrame(() => chatFrame());
    setChat(() => next);
    navigate();
    requestAnimationFrame(requestFocus);
  }

  async function submitText(value: string, isRetry: boolean): Promise<boolean> {
    if (writing || composing || !live() || preparing()) return false;
    const answering = state() === "choice";
    if (isRetry && (answering || !frame()?.agent)) return false;
    writing = true;
    try {
      const as = agent.pendingRole();
      const head = answering || value.startsWith("role: ") ? "" : agent.takeRole();
      if (await write({ Submit: head + value })) {
        if (!answering && frame()?.agent) agent.watchReply(frame()!.agent!, head + value);
        if (isRetry) setUnsent(items => items.slice(1));
        if (!answering) markSubmission();
        requestChatScroll();
        return true;
      }
      if (head) agent.setPendingRole(() => as);
      return false;
    } finally {
      writing = false;
      if (options.active()) requestFocus();
    }
  }

  async function sendReports() {
    if (composing || writing || pending || reports()?.sending) return;
    if (await write("SendReports")) requestFocus();
  }

  function interrupt() {
    void write({ Key: { key: "c", ctrl: true, shift: false, alt: false } });
    requestFocus();
  }

  function pressKey(key: string) {
    void write({ Key: { key, ctrl: false, alt: false, shift: false } });
    requestFocus();
  }

  async function openLink(target: string) {
    if (openingLink) return;
    openingLink = true;
    setError(() => "");
    try {
      const result = await openTarget(options.tab(), target);
      if (result) setSource(() => result);
      else requestFocus();
    } catch (reason) {
      setError(() => (errors[String(reason)] ?? errors.link!) + "  " + target);
    } finally {
      openingLink = false;
    }
  }

  function closeSource() {
    setSource(() => null);
    requestAnimationFrame(requestFocus);
  }

  async function dropPaths(paths: string[]) {
    setError(() => "");
    let text: string;
    try {
      text = await dropText(paths);
    } catch (e) {
      setError(() => errors[String(e)] ?? errors.drop!);
      return;
    }
    if (!live()) return;
    if (chat()) insertDraft(text);
    else void write({ Paste: text });
    requestFocus();
  }

  const sizeOf = (values: SettingValues) => ({ cols: values["terminal.columns"], rows: values["terminal.rows"] });
  async function configuredSize() {
    const values = await loadSettings().then(view => view.values, () => null);
    return values ? sizeOf(values) : size();
  }

  function fail() {
    if (reported) {
      reported = null;
      options.onActivity?.(null);
    }
    sentAt = undefined;
    setLive(() => false);
    setStatus(() => "연결 실패");
    setError(() => "로컬 셸에 연결하지 못했습니다.");
  }

  function restoreUnsent(next: Frame) {
    const seq = next.unsent?.seq ?? 0;
    const first = unsentSeq === undefined;
    if (seq === unsentSeq) return;
    unsentSeq = seq;
    if (first || !next.unsent) return;
    agent.clearVerification();
    setUnsent(items => [...items, ...next.unsent!.texts]);
  }

  function isSelectingOutput(): boolean {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.anchorNode) return false;
    const root = options.anchor();
    if (!root.contains(sel.anchorNode)) return false;
    const el = sel.anchorNode instanceof Element ? sel.anchorNode : sel.anchorNode.parentElement;
    return !el?.closest("textarea, input");
  }

  async function poll() {
    if (disposed || polling) return;
    polling = true;
    try {
      const root = options.anchor();
      const shown = !!root.clientHeight;
      const selecting = isSelectingOutput();
      if ((shown || performance.now() - hiddenRead >= HIDDEN_READ_MS) && (!selecting || !chat() && !terminalRevision)) {
        if (!shown) hiddenRead = performance.now();
        let next: Frame | null;
        const readingChat = chat();
        if (readingChat) {
          const view = await readChat(options.tab(), cursor);
          if (disposed) return;
          if (view) {
            if (view.tail || cursor.epoch !== view.history.epoch) setContentFrame(() => view.tail ?? undefined);
            cursor = keep(archived, setArchived, cursor, view);
          }
          next = view?.interaction ?? view?.tail ?? null;
        } else {
          const base = terminalFrame();
          const revision = terminalRevision;
          const update = await readFrame(options.tab(), revision);
          next = null;
          if (update && !chat() && revision === terminalRevision) {
            next = update.frame;
            if (update.prefix) {
              next.rows = base!.rows.slice(0, update.prefix).concat(next.rows);
            }
            terminalRevision = update.revision;
          }
        }
        if (disposed) return;
        if (next) {
          if (next.ended || ["idle", "prompt", "choice"].includes(next.activity.state)) {
            sentAt = undefined;
            setElapsed(() => null);
          }
          if (next.shell_prompt || next.agent) setSeenPrompt(() => true);
          // A started agent takes the composer.
          const ready = !frame()?.agent && !!next.agent && !next.ended;
          present(next, readingChat);
          if (ready && options.active() && chat() && document.activeElement === document.body) {
            requestAnimationFrame(requestFocus);
          }
          restoreUnsent(next);
          // The agent left before it heard its role: the next start picks one again.
          if (agentRunning && !next.agent) agent.setPendingRole(() => null);
          agentRunning = !!next.agent;
          reportsSending = next.reports.sending;
          const report = reportOf(next, reported);
          if (report !== reported) {
            reported = report;
            options.onActivity?.(report);
          }
          if (next.ended) {
            setLive(() => false);
            setStatus(() => "종료됨");
            return;
          }
        }
        // No agent, no lit dot: rest once the backend has nothing left to hand out.
        if (listening && !shown && !reported && !agentRunning && !reportsSending) {
          woken = false;
          if (await rest(options.tab()).catch(() => false)) {
            if (disposed) return;
            if (!woken && !options.active() && !root.clientHeight) {
              resting = true;
              return;
            }
          }
        }
      }
      timer = window.setTimeout(poll, !root.clientHeight ? 300 : performance.now() < fastUntil ? 16 : 50);
    } catch {
      fail();
    } finally {
      polling = false;
    }
  }

  async function connect() {
    setError(() => "");
    sentAt = undefined;
    setElapsed(() => null);
    setStatus(() => "연결 중");
    try {
      const nextSize = await configuredSize();
      setSize(() => nextSize);
      options.onResizeCols(nextSize.cols);
      cursor = { epoch: 0, turn: null, tail: 0 };
      terminalRevision = 0;
      setSeenPrompt(() => false);
      setArchived(() => []);
      setShownCalls(() => new Map());
      // A view-only device reads the running session; starting one is input.
      const loaded = can("manage") ? await start(options.tab(), nextSize, options.directory()) : true;
      if (!loaded) setError(() => "terminal-patterns.json을 읽거나 적용할 수 없어 기본 규칙을 사용합니다.");
      if (disposed) return;
      setLive(() => true);
      setStatus(() => "연결됨");
      requestAnimationFrame(requestFocus);
      resting = false;
      void poll();
    } catch {
      fail();
    }
  }

  // Shown again: take keyboard and wake immediately.
  createEffect(options.active, active => {
    if (!active) return;
    wake(true);
    if (live()) requestAnimationFrame(requestFocus);
  });

  createEffect(() => options.active() && options.compact() ? status() : null, value => {
    if (value !== null) options.onStatus(value);
  });

  onSettled(() => {
    void ensureAgents().catch(() => setError(() => "사용자 모델 목록을 읽지 못했습니다."));
    const stopSettings = onSettingsChanged(view => {
      const next = sizeOf(view.values);
      const cur = size();
      if (disposed || !live() || next.cols === cur.cols && next.rows === cur.rows) return;
      setSize(() => next);
      options.onResizeCols(next.cols);
      void write({ Resize: next });
    });
    const clock = window.setInterval(() => {
      void agent.verifyReply();
      if (sentAt !== undefined) setElapsed(() => Math.floor((Date.now() - sentAt!) / 1000));
    }, 1000);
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
      stopLink();
      void stopWake.then(stop => stop(), () => {});
      void stopSettings.then(stop => stop(), () => {});
      clearTimeout(timer);
      clearInterval(clock);
    };
  });

  return {
    tab: options.tab,
    directory: options.directory,
    active: options.active,
    compact: options.compact,
    openProject: options.openProject,
    anchor: options.anchor,

    chat,
    switchMode,
    originalSize,
    toggleOriginalSize: () => setOriginalSize(v => !v),
    fitTerminal,

    terminalFrame,
    chatFrame,
    contentFrame,
    frame,
    conversation,
    archived,
    shownCalls,
    setShownCalls,
    unsent,
    dismissUnsent: () => setUnsent(items => items.slice(1)),

    live,
    status,
    error,
    setError: (message: string) => setError(() => message),
    elapsed,
    source,
    closeSource,
    size,
    pending: () => pending,
    preparing,
    centered,
    state,
    activityLine,
    reports,
    agent,

    focusSeq,
    requestFocus,
    draftEvent,
    insertDraft,
    appendDraft,
    chatScrollSeq,
    setComposing: (value: boolean) => { composing = value; },

    connect,
    write,
    submitText,
    markSubmission,
    sendReports,
    interrupt,
    pressKey,
    openLink,
    dropPaths,
  };
}

export type TerminalSession = ReturnType<typeof useTerminalSession>;
