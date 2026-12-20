import { createEffect, createMemo, createProjection, createSignal, onSettled } from "solid-js";
import {
  answerPermission,
  answerQuestions,
  attachFile,
  cancelTurn,
  modelKeys,
  openAgentLink,
  readAgent,
  resumeAgent,
  scheduleRetry,
  sendPrompt,
  setOption,
  startAgent,
  type OptionValue,
  type PermissionAsk,
  type Questionnaire,
  type Status,
  type Turn,
  type Waiting,
} from "../../../services/agents";
import { can, currentStatus } from "../../../services/host";
import { clearNotice, postNotice, type NoticeInput } from "../../../shared/interactions/notices";
import { sessionNotices } from "../notices";
import { toggleResetAlert, resetAsked } from "../../../shared/state/resetAlerts";
import { setting } from "../../../shared/state/settings";
import { errors, type Reported } from "../labels";
import { ensureRegistry, refreshRegistry, registry } from "../../../shared/state/agentRegistry";
import { EMPTY, keep, type Held } from "./chatHistory";
import { STANDALONE } from "../../../shared/state/agentLabels";
import { useAgentTabs } from "../../../shared/state/agentTabs";
import { createPreviewTabs } from "./previewTabs";

export interface AgentChatOptions {
  tab: () => string;
  /** The workspace's folder (the home folder when null). */
  directory: () => string | null;
  active: () => boolean;
  /** The key of the preset whose published skills and wiring a seated session follows. */
  presetKey: () => string;
  /** The tab's group: its root agent tab (the tab itself, or a worker's parent). */
  group: () => string;
  anchor: () => HTMLElement;
  onActivity?: (state: Reported) => void;
  onAnswered?: (at: number | null) => void;
  /** Runs an agent adapter's install command in a terminal tab. */
  onInstall?: (command: string) => void;
  openProject?: (path: string, name: string) => void;
}

export interface DraftEvent {
  text: string;
  seq: number;
}

const permissionKey = (p: PermissionAsk) => `permission:${p.request}`;
const questionKey = (q: Questionnaire) => `question:${q.id}`;

/** One agent tab's session: its conversation as the host published it, its status, and what the
 * user does with it. Reads only when the host says the tab's session changed. */
export function useAgentChat(options: AgentChatOptions) {
  // What the reader holds; `holding` is the same value outside signals, for the next read (UI 4-2).
  const [held, setHeld] = createSignal<Held>(EMPTY);
  let holding = EMPTY;
  // The turn in progress and the status come whole with every read; `shown` takes them in field by
  // field, so an entry or a status field that stayed the same notifies nothing.
  const [tail, setLive] = createSignal<Turn | null>(null);
  const [sent, setStatus] = createSignal<Status | null>(null);
  const shown = createProjection(() => ({ live: tail(), status: sent() }), { live: null, status: null } as { live: Turn | null; status: Status | null }, { key: null });
  const live = () => shown.live;
  const status = () => shown.status;
  /** The turn in progress as last read. A hidden tab keeps it here, out of signals, and hands it to the screen
   * when shown: its page draws nothing nobody sees (the status, and so the sidebar dot, still follows each read). */
  let latestTail: Turn | null = null;
  /** The first read came back: until then neither the start panel nor the feed shows. */
  const [loaded, setLoaded] = createSignal(false);
  const [unsent, setUnsent] = createSignal<Waiting[]>([]);

  function reportNotice(notice: NoticeInput, reason?: unknown) {
    if (reason === "OFFLINE" || currentStatus().link !== "open") return;
    postNotice(notice);
  }

  function clearAgentNotice() {
    clearNotice("global", undefined, "agent-action");
  }
  let unsentSeq: number | undefined;
  const [now, setNow] = createSignal(Date.now());
  const previews = createPreviewTabs({
    resolve: target => openAgentLink(options.tab(), target),
    base: options.directory,
  });
  /** Files dropped on the tab, for the composer to attach. */
  const [dropped, setDropped] = createSignal<string[]>([]);
  /** What waited on the user when they put it aside to read the conversation: permission requests
   * and questionnaires, by key. Only something new comes up over the conversation again. */
  const [aside, setAside] = createSignal<ReadonlySet<string>>(new Set());
  let openingLink = false;

  // The start panel's picks.
  const [starting, setStarting] = createSignal(false);
  const tabs = useAgentTabs();
  const defaultAgent = tabs.lastAgent();
  const agentKey = () => tabs.provider(options.tab()) ?? defaultAgent;
  const role = () => tabs.role(options.tab());
  const roles = tabs.roles;
  const [picks, setPicks] = createSignal<Record<string, OptionValue>>({});

  const [focusSeq, setFocusSeq] = createSignal(0);
  const [draftEvent, setDraftEvent] = createSignal<DraftEvent | null>(null);
  const [chatScrollSeq, setChatScrollSeq] = createSignal(0);
  const requestFocus = () => setFocusSeq(n => n + 1);
  let draftCounter = 0;

  const agents = () => registry()?.agents ?? [];
  const agent = createMemo(() => agents().find(a => a.key === agentKey()) ?? agents().find(a => a.installed) ?? agents()[0],
    { name: "useAgentChat.agent" });
  /** The settings the picked agent offered last, to choose from before it starts. */
  const startOptions = () => registry()?.options[agent()?.key ?? ""] ?? [];
  const state = () => status()?.state;
  const running = createMemo(() => state() === "running" || state() === "awaiting_permission" || state() === "cancelling",
    { name: "useAgentChat.running" });
  /** No session yet: the start panel shows. */
  const preparing = () => loaded() && !status();
  const centered = () => preparing() && !held().turns.length;

  let reported: Reported = null;
  let reportedAnswered: number | null | undefined;
  function report(next: Status | null) {
    const dot: Reported = next?.state === "awaiting_permission" || next?.questions.length ? "choice"
      : next && ["starting", "running", "cancelling"].includes(next.state) ? "busy" : null;
    if (dot !== reported) {
      reported = dot;
      options.onActivity?.(dot);
    }
    const at = next?.metrics.answered_ms ?? null;
    if (at !== reportedAnswered) {
      reportedAnswered = at;
      options.onAnswered?.(at);
    }
  }

  function applyStatus(next: Status) {
    setStatus(() => next);
    report(next);
    if (next.unsent.seq !== unsentSeq) {
      const first = unsentSeq === undefined;
      unsentSeq = next.unsent.seq;
      if (!first && next.unsent.prompts.length) setUnsent(items => [...items, ...next.unsent.prompts]);
    }
  }

  let reading = false, again = false, disposed = false;
  /** Reads what the tab's session published since the cursor held. */
  async function read() {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    try {
      do {
        again = false;
        const reading = await readAgent(options.tab(), holding.cursor);
        if (disposed) return;
        if (!reading) {
          holding = EMPTY;
          setHeld(() => EMPTY);
          setStatus(() => null);
          latestTail = null;
          setLive(() => null);
          report(null);
          break;
        }
        const changed = reading.seq !== holding.cursor.tail;
        const next = keep(holding, reading);
        if (next.turns !== holding.turns || next.cursor.epoch !== holding.cursor.epoch) setHeld(() => next);
        holding = next;
        if (changed) {
          latestTail = reading.tail;
          if (options.active()) setLive(() => latestTail);
        }
        if (reading.status) applyStatus(reading.status);
      } while (again && !disposed);
      setLoaded(() => true);
    } catch (e) {
      reportNotice(sessionNotices.agentReadFailed(), e);
    } finally {
      reading = false;
    }
  }

  /** Opens the tab's session: a saved one comes back (and its agent resumes); none shows the start panel. */
  async function connect() {
    await ensureRegistry().catch(e => reportNotice(sessionNotices.agentRegistryFailed(), e));
    if (can("manage")) await resumeAgent(options.tab()).catch(() => {});
    await read();
  }

  /** Reconnects an agent whose process ended. */
  async function reconnect() {
    clearAgentNotice();
    await refreshRegistry().catch(() => {});
    try {
      await resumeAgent(options.tab());
    } catch (e) {
      reportNotice(sessionNotices.agentReconnectFailed(e), e);
    }
    void read();
  }

  /** Starts the picked agent in the workspace's folder. With a role picked, the session takes a seat
   * in the tab's group once the role has a passed save to read: its first prompt starts with the command that
   * lists what the role reads, the role and its address. */
  async function start() {
    const picked = agent();
    if (!picked || starting() || !can("manage")) return;
    setStarting(() => true);
    clearAgentNotice();
    try {
      const chosen = picks();
      const settings = Object.entries(chosen).map(([option, value]) => ({ option, value }));
      const seat = role() === STANDALONE ? null : { preset: options.presetKey(), role: role(), group: options.group() };
      await startAgent(options.tab(), picked.key, options.directory(), settings, seat);
      tabs.started(options.tab(), picked.key, seat?.role ?? STANDALONE, chosen);
      void read();
    } catch (e) {
      reportNotice(sessionNotices.agentStartFailed(e), e);
    } finally {
      setStarting(() => false);
      if (options.active()) requestFocus();
    }
  }

  /** The agent, model and effort for the next start; model and effort by category, empty for the agent's default. */
  function choose(agent: string, model: string, effort: string) {
    tabs.pickAgent(options.tab(), agent);
    setPicks(() => ({ ...model ? { model } : {}, ...effort ? { thought_level: effort } : {} }));
  }

  /** A role picks its first model, as the project's model node set it. */
  function pickRole(key: string) {
    tabs.pick(options.tab(), key);
    const first = roles().find(r => r.key === key)?.models[0];
    if (!first) return;
    void modelKeys([first.key]).then(([k]) => {
      if (role() !== key || !k?.agent || !k.model || !agents().some(a => a.key === k.agent)) return;
      choose(k.agent, k.model, k.effort ?? "");
    }, () => {});
  }

  /** Sends a prompt; one sent while the agent works waits in the session's queue. */
  async function submit(text: string, files: string[]): Promise<boolean> {
    if (!text.trim() && !files.length) return false;
    try {
      await sendPrompt(options.tab(), { text, files });
      setChatScrollSeq(n => n + 1);
      return true;
    } catch (e) {
      reportNotice(sessionNotices.agentSendFailed(e), e);
      return false;
    }
  }

  function cancel() {
    void cancelTurn(options.tab()).catch(e => reportNotice(sessionNotices.agentCancelFailed(), e));
  }

  function answer(request: number, choice: string | null) {
    void answerPermission(options.tab(), request, choice).catch(e => reportNotice(sessionNotices.agentAnswerFailed(), e));
  }

  /** The sheet over the conversation: a permission request first (the agent is stopped on it),
   * then a questionnaire; never one the user put aside. */
  const awaiting = createMemo((): { permission: PermissionAsk } | { question: Questionnaire } | null => {
    const current = status();
    if (!current || !options.active()) return null;
    const permission = current.permissions.find(p => !aside().has(permissionKey(p)));
    if (permission) return { permission };
    const question = current.questions.find(q => !aside().has(questionKey(q)));
    return question ? { question } : null;
  }, { name: "useAgentChat.awaiting" });

  /** Something waits on the user that they put aside. */
  const waitingAside = () => !awaiting() && !!(status()?.permissions.length || status()?.questions.length);

  /** Sends the user's answers to a questionnaire (null declines it); false when it did not go. */
  async function answerQuestion(question: string, answers: string[] | null): Promise<boolean> {
    try {
      await answerQuestions(options.tab(), question, answers);
      void read();
      return true;
    } catch (e) {
      reportNotice(sessionNotices.agentAnswerFailed(e), e);
      return false;
    }
  }

  /** Changes a running session's setting; the agent's refusal comes back as the message it gave. */
  async function changeOption(id: string, value: OptionValue): Promise<string | null> {
    try {
      await setOption(options.tab(), id, value);
      return null;
    } catch (e) {
      const problem = e as { refused?: string; failed?: string } | string;
      return typeof problem === "object" ? problem.refused ?? problem.failed ?? "설정을 바꾸지 못했습니다." : errors[problem] ?? "설정을 바꾸지 못했습니다.";
    }
  }

  /** Saves a picked file into the project; resolves to its path, or null with the error shown. */
  async function attach(name: string, data: string): Promise<string | null> {
    const directory = options.directory();
    if (!directory) {
      reportNotice(sessionNotices.agentAttachNeedsFolder());
      return null;
    }
    try {
      return await attachFile(directory, name, data);
    } catch (e) {
      reportNotice(sessionNotices.agentAttachFailed(e), e);
      return null;
    }
  }

  /** A link or path from the conversation: a file or folder opens in a preview tab, a web page in a
   * web tab or the system browser (`links.webInBrowser`; `flip`, a Ctrl+click, swaps the two). */
  async function openLink(target: string, flip = false) {
    if (openingLink) return;
    openingLink = true;
    try {
      await previews.go(target, { browser: setting("links.webInBrowser") !== flip });
    } catch (e) {
      reportNotice(sessionNotices.agentLinkFailed(e, target), e);
    } finally {
      openingLink = false;
    }
  }

  function appendDraft(text: string) {
    setDraftEvent(() => ({ text, seq: ++draftCounter }));
  }

  // While a turn runs, the elapsed time ticks.
  createEffect(running, isRunning => {
    if (!isRunning) return;
    setNow(() => Date.now());
    const clock = window.setInterval(() => setNow(() => Date.now()), 1000);
    return () => window.clearInterval(clock);
  });

  createEffect(options.active, active => {
    if (!active) return;
    setLive(() => latestTail);
    requestAnimationFrame(requestFocus);
  });

  onSettled(() => {
    setPicks(tabs.lastPicks);
    const stopChanged = tabs.subscribe(options.tab(), read);
    void connect();
    return () => {
      disposed = true;
      stopChanged();
    };
  });

  return {
    tab: options.tab,
    label: () => tabs.label(options.tab()),
    directory: options.directory,
    active: options.active,
    anchor: options.anchor,
    openProject: options.openProject,

    turns: () => held().turns,
    live,
    status,
    loaded,
    preparing,
    centered,
    running,
    now,
    setError: (message: string) => message ? reportNotice(sessionNotices.agentMessage(message)) : clearAgentNotice(),
    unsent,
    dismissUnsent: () => setUnsent(items => items.slice(1)),

    agents,
    agent,
    startOptions,
    /** The start's picks by category (`model`, `thought_level`). */
    picks,
    choose,
    roles,
    role,
    setRole: pickRole,
    starting,

    focusSeq,
    requestFocus,
    draftEvent,
    appendDraft,
    chatScrollSeq,

    start,
    reconnect,
    install: (command: string) => options.onInstall?.(command),
    submit,
    cancel,
    answer,
    changeOption,
    resetAsked,
    requestResetAlert: async (at_s: number) => {
      if (resetAsked(at_s)) return;
      try {
        await toggleResetAlert(at_s);
      } catch (e) {
        reportNotice(sessionNotices.agentResetAlertFailed(), e);
      }
    },
    scheduleAutoRetry: async (at_s: number) => {
      try {
        await scheduleRetry(options.tab(), at_s);
        void read();
      } catch (e) {
        reportNotice(sessionNotices.agentAutoRetryFailed(), e);
      }
    },
    attach,
    previews,
    dropped,
    dropFiles: (paths: string[]) => setDropped(() => [...paths]),
    awaiting,
    answerQuestion,
    waitingAside,
    putAside: () => {
      const current = status();
      setAside(new Set([...current?.permissions.map(permissionKey) ?? [], ...current?.questions.map(questionKey) ?? []]));
    },
    review: () => setAside(new Set<string>()),
    openLink,
  };
}

export type AgentChat = ReturnType<typeof useAgentChat>;
