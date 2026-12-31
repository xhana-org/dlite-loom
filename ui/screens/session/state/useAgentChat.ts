import { observeChat } from "./chatSubscription";
import { createEffect, createMemo, createProjection, createSignal, onSettled } from "solid-js";
import {
  answerPermission,
  answerQuestions,
  attachFile,
  cancelTurn,
  readAgent,
  prepareAgent,
  resumeAgent,
  scheduleRetry,
  sendPrompt,
  setOption,
  startAgent,
  type OptionValue,
  type PermissionAsk,
  type Questionnaire,
  type Status,
  type ChatChange,
  type Reading,
  type Turn,
  type Waiting,
} from "../../../services/agents";
import { activeHost, can, currentStatus } from "../../../services/host";
import { clearNotice, postNotice, type NoticeInput } from "../../../shared/interactions/notices";
import { sessionNotices } from "../notices";
import { toggleResetAlert, resetAsked } from "../../../shared/state/notices";
import { setting } from "../../../shared/state/settings";
import { errors } from "../labels";
import { ensureRegistry, refreshRegistry, registry } from "../../../shared/state/agentRegistry";
import { EMPTY, keep, mergeLive, prepend, textCursor, trimHistory, type Held } from "./chatHistory";
import { agentLabel, STANDALONE } from "../../../shared/state/agentLabels";
import { useAgentTabs } from "../../../shared/state/agentTabs";
import type { SessionPreviews } from "./views";

/** Warm tab switches reuse the cursor. The host owns persistent history. */
const INACTIVE_HISTORY_MS = 24 * 60 * 60_000;

export interface AgentChatOptions {
  tab: () => string;
  /** The workspace's folder (the home folder when null). */
  directory: () => string | null;
  active: () => boolean;
  /** The key of the preset a session started now takes its seat in. */
  presetKey: () => string;
  /** The tab's group: its root agent tab (the tab itself, or a worker's parent). */
  group: () => string;
  anchor: () => HTMLElement;
  openProject?: (path: string, name: string) => void;
  previews: SessionPreviews;
}

export interface DraftEvent {
  text: string;
  seq: number;
}

/** Something waiting on the user in this tab: its own, or a worker seat's of its group (`by` names the seat,
 * `tab` is where the answer goes). */
export type Ask = { tab: string; by: string | null } & ({ permission: PermissionAsk } | { question: Questionnaire });

/** One agent tab's session: its conversation as the host published it, its status, and what the
 * user does with it. Active tabs catch up on entry, on reconnect and on host notifications. */
export function useAgentChat(options: AgentChatOptions) {
  // What the reader holds; `holding` is the same value outside signals, for the next read (UI 4-2).
  const [held, setHeld] = createSignal<Held>(EMPTY);
  let holding = EMPTY;
  // Project only changed fields into the view.
  const [tail, setLive] = createSignal<Turn | null>(null);
  const [sent, setStatus] = createSignal<Status | null>(null);
  const shown = createProjection(() => ({ live: tail(), status: sent() }), { live: null, status: null } as { live: Turn | null; status: Status | null }, { key: null });
  const live = () => shown.live;
  const status = () => shown.status;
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
  /** Files dropped on the tab, for the composer to attach. */
  const [dropped, setDropped] = createSignal<string[]>([]);
  let openingLink = false;

  // The start panel's picks.
  const [starting, setStarting] = createSignal(false);
  const tabs = useAgentTabs();
  const role = () => tabs.role(options.tab());
  const roles = () => tabs.roles(options.tab());
  const [picks, setPicks] = createSignal<Record<string, OptionValue>>({});
  /** The start panel's model is set: by the user, or once as it opened. Nothing else changes it. */
  let modelSet = false;

  let openModels = () => {};
  const [focusSeq, setFocusSeq] = createSignal(0);
  const [draftEvent, setDraftEvent] = createSignal<DraftEvent | null>(null);
  /** The user's newest prompt from here: its turn is the first of theirs past `after`. */
  const [sentPrompt, setSentPrompt] = createSignal<{ after: number } | null>(null);
  const requestFocus = () => setFocusSeq(n => n + 1);
  let draftCounter = 0;

  const agents = () => registry()?.agents ?? [];
  const agent = createMemo(() => agents().find(a => a.key === tabs.provider(options.tab())) ?? agents().find(a => a.on && a.installed) ?? agents()[0],
    { name: "useAgentChat.agent" });
  /** The settings the picked agent offered last, to choose from before it starts. */
  const startOptions = () => registry()?.options[agent()?.key ?? ""] ?? [];
  const state = () => status()?.state;
  const running = createMemo(() => state() === "running" || state() === "awaiting_permission" || state() === "cancelling",
    { name: "useAgentChat.running" });
  /** No session yet: the start panel shows. */
  const preparing = () => loaded() && !status();
  const centered = () => preparing() && !held().turns.length;

  function applyStatus(next: Status) {
    setStatus(() => next);
    if (next.unsent.seq !== unsentSeq) {
      const first = unsentSeq === undefined;
      unsentSeq = next.unsent.seq;
      if (!first && next.unsent.prompts.length) setUnsent(items => [...items, ...next.unsent.prompts]);
    }
  }

  let reading = false, again = false, disposed = false;
  let following: string | null = null;
  let generation = 0, paging = false;
  function releaseHistory() {
    generation++;
    holding = EMPTY;
    latestTail = null;
    setHeld(() => EMPTY);
    setLive(() => null);
  }

  function trim(count: number) {
    const next = trimHistory(holding, count);
    if (next === holding) return;
    holding = next;
    setHeld(() => next);
  }

  async function older() {
    const before = holding.turns[0]?.id;
    if (disposed || paging || !options.active() || before == null || before <= holding.first) return;
    paging = true;
    const request = generation;
    try {
      const page = await readAgent(options.tab(), holding.cursor, { before });
      if (disposed || request !== generation || !page || !options.active()) return;
      const next = prepend(holding, page.history);
      if (next !== holding) {
        holding = next;
        setHeld(() => next);
      }
    } catch (e) {
      if (!disposed && request === generation) reportNotice(sessionNotices.agentReadFailed(), e);
    } finally {
      paging = false;
    }
  }

  /** Holds what `result` brought, `live` being the turn in progress it leaves (`mergeLive`). */
  function take(result: Reading, live: Turn | null) {
    const received = keep(holding, result);
    const next = options.active() ? received : trimHistory(received, received.turns.length);
    if (next.turns !== holding.turns || next.first !== holding.first) setHeld(() => next);
    holding = next;
    latestTail = live;
    if (options.active()) setLive(() => live);
    if (result.status) applyStatus(result.status);
  }

  /** Takes a change the host sent along when it starts where this reader stands; false leaves it to a read. */
  function takeStep({ base, step }: ChatChange): boolean {
    if (!step || reading || base !== holding.cursor.tail || step.history.epoch !== holding.cursor.epoch) return false;
    const live = mergeLive(holding, latestTail, step);
    if (live === undefined) return false;
    take(step, live);
    return true;
  }

  /** One outstanding read and one wakeup. Inactive tabs get activity through the sidebar. */
  async function read() {
    if (following === null || disposed) return;
    if (reading) { again = true; return; }
    reading = true;
    let request = generation;
    try {
      do {
        again = false;
        request = generation;
        const result = await readAgent(following, holding.cursor, {
          live: latestTail?.id, text: textCursor(latestTail),
        });
        if (disposed) return;
        if (request !== generation) {
          if (!again) return;
          continue;
        }
        if (!result) {
          releaseHistory();
          setStatus(() => null);
          break;
        }
        const live = mergeLive(holding, latestTail, result);
        if (live === undefined) {
          // Ask for a full live turn once, keeping the frozen pages and their scroll anchor.
          if (!latestTail) throw new Error("agent_chat_invalid_patch");
          latestTail = null;
          holding = { ...holding, cursor: { ...holding.cursor, tail: 0 } };
          again = true;
          continue;
        }
        take(result, live);
      } while (again && !disposed && options.active());
      setLoaded(() => true);
    } catch (e) {
      if (!disposed && request === generation) reportNotice(sessionNotices.agentReadFailed(), e);
    } finally {
      reading = false;
      if (again) queueMicrotask(read);
    }
  }

  // A draft is only a hint. Sending always works independently of this call.
  let lastHint = -Infinity;
  function prepareDraft() {
    const now = performance.now();
    if (!activeHost.canNow("manage") || state() !== "idle" || now - lastHint < 30_000) return;
    lastHint = now;
    void prepareAgent(options.tab()).catch(() => {});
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
    const as = role();
    if (!picked || starting() || !activeHost.canNow("manage")) return;
    if (as === undefined) return postNotice(sessionNotices.agentRoleUnpicked());
    setStarting(() => true);
    clearAgentNotice();
    try {
      const settings = Object.entries(picks()).map(([option, value]) => ({ option, value }));
      const seat = as === STANDALONE ? null : { preset: options.presetKey(), role: as, group: options.group() };
      await startAgent(options.tab(), picked.key, options.directory(), settings, seat);
      void read();
    } catch (e) {
      reportNotice(sessionNotices.agentStartFailed(e), e);
    } finally {
      setStarting(() => false);
      if (options.active()) requestFocus();
    }
  }

  /** The agent, model and effort for the next start; model and effort by category, empty for the agent's default. */
  function open(agent: string, model: string, effort: string) {
    tabs.pickAgent(options.tab(), agent);
    setPicks(() => ({ ...model ? { model } : {}, ...effort ? { thought_level: effort } : {} }));
  }

  function choose(agent: string, model: string, effort: string) {
    modelSet = true;
    open(agent, model, effort);
  }

  function pickRole(key: string) {
    clearNotice("global", undefined, "agent-role");
    tabs.pick(options.tab(), key);
  }

  /** The models the picked role's model node holds. */
  const roleModels = () => roles().find(r => r.key === role())?.models ?? [];

  // The start panel opens on the model the user last used, whatever the role.
  createEffect(() => preparing() ? registry()?.last_used.models[0] : undefined, last => {
    if (modelSet || !last?.agent || !last.model) return;
    modelSet = true;
    open(last.agent, last.model, last.effort ?? "");
  });

  /** Sends a prompt; one sent while the agent works waits in the session's queue. */
  async function submit(text: string, files: string[]): Promise<boolean> {
    if (!text.trim() && !files.length) return false;
    // Set first: the turn can show before the send is answered.
    setSentPrompt(() => ({ after: latestTail?.id ?? holding.turns.at(-1)?.id ?? -1 }));
    try {
      await sendPrompt(options.tab(), { text, files });
      return true;
    } catch (e) {
      setSentPrompt(() => null);
      reportNotice(sessionNotices.agentSendFailed(e), e);
      return false;
    }
  }

  function cancel() {
    void cancelTurn(options.tab()).catch(e => reportNotice(sessionNotices.agentCancelFailed(), e));
  }

  function answer(ask: Ask & { permission: PermissionAsk }, choice: string | null) {
    void answerPermission(ask.tab, ask.permission.request, choice).catch(e => reportNotice(sessionNotices.agentAnswerFailed(), e));
  }

  /** Everything waiting on the user here, permission requests first (an agent is stopped on each): the
   * tab's own, then its group's worker seats', so an owner answers its workers in place. */
  const asks = createMemo((): Ask[] => {
    const current = status();
    if (!current) return [];
    const from = [
      { tab: options.tab(), by: null, permissions: current.permissions, questions: current.questions },
      ...current.workers.map(w => ({ tab: w.tab, by: agentLabel(w.role, w.address), permissions: w.permissions, questions: w.questions })),
    ];
    return [
      ...from.flatMap(({ tab, by, permissions }) => permissions.map(permission => ({ tab, by, permission }))),
      ...from.flatMap(({ tab, by, questions }) => questions.map(question => ({ tab, by, question }))),
    ];
  }, { name: "useAgentChat.asks" });

  const awaiting = createMemo(() => options.active() && can("manage") ? asks()[0] ?? null : null,
    { name: "useAgentChat.awaiting" });

  /** Sends the user's answers to a questionnaire (null cancels it without messaging the agent); false when it did not go. */
  async function answerQuestion(ask: Ask & { question: Questionnaire }, answers: string[] | null): Promise<boolean> {
    try {
      await answerQuestions(ask.tab, ask.question.id, answers);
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
      await options.previews.go(target, { browser: setting("links.webInBrowser") !== flip });
    } catch (e) {
      reportNotice(sessionNotices.agentLinkFailed(e, target), e);
    } finally {
      openingLink = false;
    }
  }

  function appendDraft(text: string) {
    setDraftEvent(() => ({ text, seq: ++draftCounter }));
  }

  let expiresAt = 0;
  function expire() {
    expiresAt = 0;
    releaseHistory();
    setLoaded(() => false);
    setStatus(() => null);
  }

  function invalidate() {
    generation++;
    following = null;
    again = false;
    lastHint = -Infinity;
  }

  createEffect(() => options.active() ? options.tab() : null, tab => {
    if (tab === null) {
      setLive(() => null);
      trim(holding.turns.length);
      expiresAt = Date.now() + INACTIVE_HISTORY_MS;
      const expiry = window.setTimeout(expire, INACTIVE_HISTORY_MS);
      return () => window.clearTimeout(expiry);
    }
    // A suspended PWA can resume before its overdue timer runs.
    if (expiresAt && Date.now() >= expiresAt) expire();
    expiresAt = 0;
    setLive(() => latestTail);
    const release = observeChat(tab, {
      invalidate,
      refresh(change) {
        following = tab;
        if (!change || !takeStep(change)) void read();
      },
      failed(reason) {
        invalidate();
        // A restarted host can reuse an old sequence number. Request a full live turn.
        holding = { ...holding, cursor: { ...holding.cursor, tail: 0 } };
        latestTail = null;
        reportNotice(sessionNotices.agentReadFailed(), reason);
      },
    });
    const frame = requestAnimationFrame(requestFocus);
    return () => {
      invalidate();
      release();
      cancelAnimationFrame(frame);
    };
  });

  onSettled(() => {
    void ensureRegistry().catch(e => { if (!disposed) reportNotice(sessionNotices.agentRegistryFailed(), e); });
    return () => {
      disposed = true;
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
    older,
    trim,
    live,
    status,
    loaded,
    preparing,
    centered,
    running,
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
    roleModels,
    setRole: pickRole,
    starting,

    focusSeq,
    draftEvent,
    appendDraft,
    sentPrompt,

    start,
    reconnect,
    prepareDraft,
    /** Opens the session's model dialog, which the composer holds. */
    openModels: () => openModels(),
    bindModels: (open: () => void) => { openModels = open; },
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
    dropped,
    dropFiles(paths: string[]) {
      if (paths.length) prepareDraft();
      setDropped(() => [...paths]);
    },
    awaiting,
    answerQuestion,
    openLink,
  };
}

export type AgentChat = ReturnType<typeof useAgentChat>;
