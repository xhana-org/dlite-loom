import Check from "@lucide/solid/icons/check";
import ChevronDown from "@lucide/solid/icons/chevron-down";
import ChevronUp from "@lucide/solid/icons/chevron-up";
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { AgentProblem, Turn } from "../../../services/agents";
import { can } from "../../../services/host";
import { accountKey } from "../../../shared/accounts";
import { runInNewTerminal } from "../../../shared/state/terminalRun";
import { PrismLoader } from "../../../shared/components/PrismLoader";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildChatFoldMenu, type ChatFoldSettingKey } from "../../../shared/interactions/menus";
import { changeSetting, setting, shouldReduceMotion } from "../../../shared/state/settings";
import { animation as timing } from "../../../shared/tokens/theme.css";
import { byUser, originLabel } from "../labels";
import { useAgent } from "../state/agentContext";
import { chatFileOverlay, registerOverlayHost } from "../state/chatFileOverlay";
import { composerInset } from "../state/stageInsets";
import { createTurnWindow } from "./turnWindow";
import { ChatFileOverlay } from "./ChatFileOverlay";
import { Composer } from "./Composer";
import { ComposerSlot } from "./ComposerSlot";
import {
  buildCopyBlocks,
  buildReplyCopyBlocks,
  collectBlockItemIndices,
  collectSelectedCopyText,
  indexCopyBlocks,
  isSelectableItem,
  type CopyBlock,
  type CopyItemPlacement,
} from "./copySelection";
import { ActivityGroup, Message, type FoldControls, type AnsweredStamp, type CopyItemState, type TurnCopyActions } from "./Message";
import { PermissionDialog } from "./PermissionDialog";
import { QuestionReopen } from "./QuestionSheet";
import { groupEntries, type DisplayItem, type ToolDisplayMode, type ToolFoldPrefs } from "./toolFormat";
import { SessionHeading } from "../SessionHeading";
import * as css from "./ChatView.css";

const WARN_AFTER_MS = 5 * 60_000;
const STALE_AFTER_MS = 60 * 60_000;

const STATE: Record<string, string> = {
  starting: "에이전트 시작 중", idle: "입력 대기", running: "응답 중", awaiting_permission: "허가 대기", cancelling: "중단 중", ended: "종료됨",
};

function formatResetTime(at: number | null): string {
  if (!at) return "";
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(at * 1000));
}

function formatCompactTokens(n: number): { value: string; unit: string } {
  if (n >= 1_000_000) return { value: String(Math.round(n / 1_000_000)), unit: "M" };
  if (n >= 1_000) return { value: String(Math.round(n / 1_000)), unit: "k" };
  return { value: String(n), unit: "" };
}

function formatContextRatio(used: number, size: number): string {
  const u = formatCompactTokens(used);
  const s = formatCompactTokens(size);
  const left = u.unit === s.unit ? u.value : u.value + u.unit;
  return `${left}/${s.value}${s.unit}`;
}

function windowName(window: string | null): string {
  if (window === "five_hour") return "5시간 ";
  if (window === "seven_day") return "주간 ";
  return "";
}

/** What went wrong with the session, in words; null when nothing did. */
function problemText(problem: AgentProblem | null | undefined, agent: string): string | null {
  if (!problem) return null;
  if (problem === "missing") return `${agent} ACP 어댑터가 이 PC에 설치되어 있지 않습니다.`;
  if (problem === "ended") return "에이전트가 종료되었습니다.";
  if ("signed_out" in problem) return `${agent}에 로그인이 필요합니다. ${problem.signed_out}`;
  if ("refused" in problem) return `에이전트가 요청을 거절했습니다. ${problem.refused}`;
  if ("rate_limited" in problem) {
    const time = formatResetTime(problem.rate_limited.resets_at);
    return `${windowName(problem.rate_limited.window)}사용 한도에 도달했습니다${time ? ` · ${time} 초기화` : ""}`;
  }
  return `에이전트 오류: ${problem.failed}`;
}

export function ChatView() {
  const chat = useAgent();
  let feed!: HTMLDivElement;
  const folds = new Map<HTMLDetailsElement, Animation>();
  /** A fold the user flipped at once (reduced motion): the size it changes is theirs, not news to follow. */
  let flipped = false;
  const history = createTurnWindow(chat, () => {
    const moving = flipped || folds.size > 0;
    flipped = false;
    return moving;
  });

  /** Stops a fold's animation and leaves the details as its own `open` says, with no height held. */
  function releaseFold(details: HTMLDetailsElement) {
    folds.get(details)?.cancel();
    folds.delete(details);
    details.style.removeProperty("height");
    delete details.dataset.closing;
  }

  function animateFold(details: HTMLDetailsElement, opening: boolean) {
    const summary = details.querySelector(":scope > summary")!;
    const body = details.lastElementChild as HTMLElement;
    const start = details.getBoundingClientRect().height;
    folds.get(details)?.cancel();
    folds.delete(details);
    delete details.dataset.closing;
    if (!start || shouldReduceMotion()) {
      flipped = !!start;
      details.open = opening;
      return;
    }
    details.style.height = start + "px";
    details.open = true;
    const collapsed = summary.getBoundingClientRect().height;
    const target = opening ? collapsed + body.offsetHeight + parseFloat(getComputedStyle(body).marginTop) : collapsed;
    if (!opening) details.dataset.closing = "true";
    const animation = details.animate([{ height: start + "px" }, { height: target + "px" }], { ...timing.expand, fill: "both" });
    folds.set(details, animation);
    animation.onfinish = () => {
      if (folds.get(details) !== animation) return;
      details.open = opening;
      details.style.removeProperty("height");
      delete details.dataset.closing;
      folds.delete(details);
      animation.cancel();
    };
  }

  /** Links and paths in the conversation open through the host, never in the app's own window. */
  function activate(e: MouseEvent | KeyboardEvent) {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-link]")?.dataset.link : null;
    if (!target || e instanceof KeyboardEvent && e.key !== "Enter") return;
    if (e instanceof MouseEvent && window.getSelection()?.toString()) return;
    e.preventDefault();
    e.stopPropagation();
    void chat.openLink(target, e.ctrlKey || e.metaKey);
  }

  interface ActiveCopyState {
    turnKey: string;
    blocks: CopyBlock[];
    placement: Map<number, CopyItemPlacement>;
    selectedBlocks: Set<number>;
  }
  interface FlashCopyState {
    turnKey: string;
    seq: number;
    blocks: CopyBlock[];
  }
  const [activeCopy, setActiveCopy] = createSignal<ActiveCopyState | null>(null);
  const [flashCopy, setFlashCopy] = createSignal<FlashCopyState | null>(null);
  let flashTimer: number | undefined;
  let flashSeq = 0;

  function triggerCopyFlash(turnKey: string, blocks: readonly CopyBlock[]) {
    if (!blocks.length) return;
    if (flashTimer != null) window.clearTimeout(flashTimer);
    const seq = ++flashSeq;
    setFlashCopy(() => ({ turnKey, seq, blocks: [...blocks] }));
    flashTimer = window.setTimeout(() => {
      if (flashCopy()?.seq === seq) setFlashCopy(() => null);
    }, 1550);
  }

  function toggleCopyBlock(blockId: number) {
    setActiveCopy(current => {
      if (!current) return null;
      const next = new Set(current.selectedBlocks);
      if (next.has(blockId)) next.delete(blockId);
      else next.add(blockId);
      return { ...current, selectedBlocks: next };
    });
  }

  function toggleSelectCopy(turnKey: string, items: readonly DisplayItem[], sectionEl: HTMLElement | undefined) {
    if (activeCopy()?.turnKey === turnKey) {
      setActiveCopy(() => null);
      return;
    }
    const candidates: { itemIndex: number; expanded: boolean }[] = [];
    for (let i = 0; i < items.length; i++) {
      if (!isSelectableItem(items[i]!)) continue;
      const el = sectionEl?.querySelector<HTMLElement>(`:scope > article[data-copy-item="${i}"]`);
      const details = el?.querySelector(":scope > details");
      const expanded = details instanceof HTMLDetailsElement ? details.open : true;
      candidates.push({ itemIndex: i, expanded });
    }
    if (!candidates.length) return;
    const blocks = buildCopyBlocks(candidates);
    const placement = indexCopyBlocks(blocks);
    const selectedBlocks = new Set(blocks.map(b => b.blockId));
    setActiveCopy(() => ({ turnKey, blocks, placement, selectedBlocks }));
  }

  /** Unified copy pipeline: resolves target blocks (selected vs. reply-only), copies text, and fades out the copied frames. */
  async function runTurnCopy(
    turnKey: string,
    items: readonly DisplayItem[],
    sectionEl: HTMLElement | undefined,
  ): Promise<boolean> {
    const current = activeCopy();
    const isSelectMode = current?.turnKey === turnKey;
    const targetBlocks = isSelectMode
      ? current!.blocks.filter(b => current!.selectedBlocks.has(b.blockId))
      : buildReplyCopyBlocks(items);
    if (!targetBlocks.length) return false;

    const itemElements = new Map<number, HTMLElement>();
    if (sectionEl) {
      for (const el of sectionEl.querySelectorAll<HTMLElement>(":scope > article[data-copy-item]")) {
        const idx = Number(el.dataset.copyItem);
        if (!Number.isNaN(idx)) itemElements.set(idx, el);
      }
    }
    const text = collectSelectedCopyText(items, collectBlockItemIndices(targetBlocks), itemElements);
    if (!text) return false;
    await navigator.clipboard.writeText(text);
    if (isSelectMode) setActiveCopy(() => null);
    triggerCopyFlash(turnKey, targetBlocks);
    return true;
  }

  function handleSelectCopyClick(e: MouseEvent) {
    const current = activeCopy();
    if (!current || !(e.target instanceof Element)) return;
    const article = e.target.closest<HTMLElement>("[data-copy-block]");
    const section = article?.closest<HTMLElement>("[data-turn-key]");
    if (!article || section?.dataset.turnKey !== current.turnKey) return;
    const blockId = Number(article.dataset.copyBlock);
    if (Number.isNaN(blockId)) return;
    e.preventDefault();
    e.stopPropagation();
    toggleCopyBlock(blockId);
  }

  function foldMenu(e: MouseEvent) {
    const t = e.target;
    if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null;
    const raw = el?.closest<HTMLElement>("[data-fold-keys]")?.dataset.foldKeys;
    if (!raw) return;
    const keys = raw.split(",").filter(Boolean) as ChatFoldSettingKey[];
    const modes: Record<ChatFoldSettingKey, ToolDisplayMode> = {
      "chat.foldThought": setting("chat.foldThought") as ToolDisplayMode,
      "chat.foldRead": setting("chat.foldRead") as ToolDisplayMode,
      "chat.foldSearch": setting("chat.foldSearch") as ToolDisplayMode,
      "chat.foldEdit": setting("chat.foldEdit") as ToolDisplayMode,
      "chat.foldExecute": setting("chat.foldExecute") as ToolDisplayMode,
      "chat.foldOther": setting("chat.foldOther") as ToolDisplayMode,
    };
    if (openMenu(e.clientX, e.clientY, buildChatFoldMenu({
      keys,
      modes,
      set: (key, next) => { void changeSetting(key, next); },
    }))) {
      e.preventDefault();
    }
  }

  createEffect(chat.active, active => {
    if (!active) return;
    feed.addEventListener("click", handleSelectCopyClick, true);
    feed.addEventListener("click", activate, true);
    feed.addEventListener("keydown", activate, true);
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeCopy()) {
        e.preventDefault();
        setActiveCopy(() => null);
      }
    };
    window.addEventListener("keydown", onEscape);
    return () => {
      feed.removeEventListener("click", handleSelectCopyClick, true);
      feed.removeEventListener("click", activate, true);
      feed.removeEventListener("keydown", activate, true);
      window.removeEventListener("keydown", onEscape);
      for (const animation of folds.values()) animation.cancel();
      folds.clear();
    };
  });
  onSettled(() => () => { if (flashTimer != null) window.clearTimeout(flashTimer); });

  const status = () => chat.status();
  const agentName = () => chat.agents().find(a => a.key === status()?.agent)?.name ?? status()?.agent ?? "";
  /** What signs in again to the session's account, when it is signed out and its agent signs in by a command. */
  const signIn = () => {
    const now = status(), err = now?.error;
    if (!now || !err || typeof err !== "object" || !("signed_out" in err)) return null;
    const command = chat.agents().find(a => a.key === now.agent)?.login;
    return command ? { command, account: accountKey(now.agent, now.account) } : null;
  };
  const rateLimited = () => {
    const err = status()?.error;
    return err && typeof err === "object" && "rate_limited" in err ? err.rate_limited : null;
  };
  const problem = createMemo(() => problemText(status()?.error, agentName()), { name: "ChatView.problem" });
  const toolFold = createMemo<ToolFoldPrefs>(() => ({
    thought: setting("chat.foldThought") as ToolDisplayMode,
    read: setting("chat.foldRead") as ToolDisplayMode,
    search: setting("chat.foldSearch") as ToolDisplayMode,
    edit: setting("chat.foldEdit") as ToolDisplayMode,
    execute: setting("chat.foldExecute") as ToolDisplayMode,
    other: setting("chat.foldOther") as ToolDisplayMode,
  }), { name: "ChatView.toolFold" });
  // Group, thought and tool identities survive virtualization. A new default resets overrides.
  const choices = createMemo(() => {
    toolFold();
    setting("chat.foldThought");
    return new WeakMap<object, boolean>();
  }, { name: "ChatView.foldChoices" });
  const foldControls: FoldControls = {
    choices, release: releaseFold, animate: animateFold,
  };

  createEffect(choices, () => {
    setActiveCopy(() => null);
  });
  const metrics = () => status()?.metrics;
  const [elapsedTick, setElapsedTick] = createSignal(0);
  createEffect(() => chat.active() && chat.running() && !!metrics()?.sent_ms, ticking => {
    if (!ticking) return;
    const id = window.setInterval(() => setElapsedTick(n => n + 1), 1000);
    return () => window.clearInterval(id);
  });
  const elapsed = createMemo(() => {
    const sent = metrics()?.sent_ms;
    if (!chat.active() || !chat.running() || !sent) return null;
    elapsedTick();
    const sec = Math.max(0, Math.floor((Date.now() - sent) / 1000));
    return `${Math.floor(sec / 60)}분 ${sec % 60}초`;
  }, { name: "ChatView.elapsed" });
  const context = () => {
    const window = metrics()?.context;
    if (!window || !window[1]) return null;
    const [used, size] = window;
    return {
      used,
      size,
      ratio: formatContextRatio(used, size),
      percent: Math.round(used / size * 100),
    };
  };
  const [answeredTick, setAnsweredTick] = createSignal(0);
  createEffect(() => chat.active() && !chat.running() && metrics()?.answered_ms ? metrics()!.answered_ms! : null, at => {
    if (!at) return;
    const id = window.setInterval(() => setAnsweredTick(n => n + 1), 15_000);
    return () => window.clearInterval(id);
  });

  const answered = createMemo((): AnsweredStamp | null => {
    const at = metrics()?.answered_ms;
    if (!at) return null;
    chat.active();
    answeredTick();
    const age = Date.now() - at;
    const tone: AnsweredStamp["tone"] = age >= STALE_AFTER_MS ? "stale" : age >= WARN_AFTER_MS ? "warn" : undefined;
    return {
      label: new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }),
      tone,
    };
  }, { name: "ChatView.answered", equals: (a, b) => a?.label === b?.label && a?.tone === b?.tone });

  function TurnView(props: { turn: Turn; turnKey: string; live: boolean; frozen?: boolean; answered: AnsweredStamp | null }) {
    let sectionEl!: HTMLElement;
    onSettled(() => props.frozen ? history.observe(sectionEl, props.turn) : history.observeLive(sectionEl, () => props.turn.id));
    const items = createMemo(() => groupEntries(props.turn.entries, toolFold()), { name: "ChatView.turnItems" });
    const canCopyReply = createMemo(() => props.turn.entries.some(e => e.kind === "message" && e.text.length > 0));
    const canSelectCopy = createMemo(() => items().some(isSelectableItem));
    const activeHere = () => {
      const current = activeCopy();
      return current && current.turnKey === props.turnKey ? current : null;
    };
    const flashHere = () => {
      if (activeHere()) return null;
      const current = flashCopy();
      return current && current.turnKey === props.turnKey ? current : null;
    };
    const [boxRects, setBoxRects] = createSignal<{ key: string; blockId: number; top: number; height: number; flash: boolean }[]>([]);

    createEffect(() => {
      const active = activeHere();
      if (active) return { blocks: active.blocks, flash: false, tag: "sel" };
      const flash = flashHere();
      if (flash) return { blocks: flash.blocks, flash: true, tag: `flash-${flash.seq}` };
      return null;
    }, target => {
      if (!target || !sectionEl) {
        setBoxRects(() => []);
        return;
      }
      const measure = () => {
        const rects: { key: string; blockId: number; top: number; height: number; flash: boolean }[] = [];
        for (const block of target.blocks) {
          const firstIdx = block.itemIndices[0];
          const lastIdx = block.itemIndices[block.itemIndices.length - 1];
          const firstEl = sectionEl.querySelector<HTMLElement>(`:scope > article[data-copy-item="${firstIdx}"]`);
          const lastEl = sectionEl.querySelector<HTMLElement>(`:scope > article[data-copy-item="${lastIdx}"]`);
          if (!firstEl || !lastEl) continue;
          const top = firstEl.offsetTop - 3;
          const bottom = lastEl.offsetTop + lastEl.offsetHeight + 3;
          rects.push({
            key: `${target.tag}-${block.blockId}`,
            blockId: block.blockId,
            top,
            height: Math.max(0, bottom - top),
            flash: target.flash,
          });
        }
        setBoxRects(() => rects);
      };
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(sectionEl);
      return () => ro.disconnect();
    });

    const copyStateFor = (itemIndex: number): CopyItemState | null => {
      const current = activeHere();
      if (!current) return null;
      const placed = current.placement.get(itemIndex);
      if (!placed) return null;
      return {
        blockId: placed.blockId,
        selected: current.selectedBlocks.has(placed.blockId),
      };
    };
    const turnCopy = (): TurnCopyActions => {
      const current = activeHere();
      const selecting = !!current;
      return {
        canCopyReply: canCopyReply(),
        canSelectCopy: canSelectCopy(),
        selecting,
        selectedCount: selecting ? current!.selectedBlocks.size : 0,
        onCopy: () => runTurnCopy(props.turnKey, items(), sectionEl),
        onToggleSelect: () => toggleSelectCopy(props.turnKey, items(), sectionEl),
      };
    };
    return <section
      ref={sectionEl}
      class={css.turn}
      data-frozen={props.frozen ? "" : undefined}
      data-turn-key={props.turnKey}
    >
      <For each={boxRects()} keyed={r => r.key}>{rect => {
        let boxEl!: HTMLDivElement;
        const selected = () => rect().flash || (activeHere()?.selectedBlocks.has(rect().blockId) ?? false);
        createEffect(rect, r => {
          if (!boxEl) return;
          boxEl.style.setProperty("--copy-top", `${r.top}px`);
          boxEl.style.setProperty("--copy-height", `${r.height}px`);
        });
        return <div
          ref={boxEl}
          class={css.copyBox}
          data-selected={rect().flash ? undefined : (selected() ? "yes" : "no")}
          data-flash={rect().flash ? "yes" : undefined}
          aria-hidden="true"
        >
          <Show when={selected()}>
            <span class={css.copyCheck}><Check /></span>
          </Show>
        </div>;
      }}</For>
      <For each={items()} keyed={false}>{(item, idx) => {
        const grouped = () => { const v = item(); return v.kind === "group" ? v.entries : null; };
        const single = () => { const v = item(); return v.kind === "entry" ? v.entry : null; };
        return <Switch>
          <Match when={grouped()}>{entries =>
            <ActivityGroup
              entries={entries()}
              live={props.live}
              folds={foldControls}
              copyItemIndex={idx}
              copyItem={copyStateFor(idx)}
            />}
          </Match>
          <Match when={single()}>{entry =>
            <Message
              entry={entry()}
              live={props.live}
              folds={foldControls}
              toolFold={toolFold()}
              answered={props.answered}
              copyItemIndex={idx}
              copyItem={copyStateFor(idx)}
              turnCopy={entry().kind === "end" ? turnCopy() : null}
            />}
          </Match>
        </Switch>;
      }}</For>
    </section>;
  }

  const [dock, setDock] = createSignal<HTMLElement>();
  const [composerHidden, setComposerHidden] = createSignal(false);
  const overlayOpen = () => chat.active() && !!chatFileOverlay();
  createEffect(() => [dock(), composerInset()] as const, ([line, height]) => { if (line) line.style.height = height; });
  createEffect(overlayOpen, open => { if (!open) setComposerHidden(() => false); });
  onSettled(() => registerOverlayHost("chat", () => chat.active()));

  return <div class={css.chatPage} data-chat-view="" data-preparing={chat.preparing() ? "yes" : undefined} data-centered={chat.centered() ? "yes" : undefined}>
    <Show when={status() && !chat.preparing()}>
      <SessionHeading connected={status()!.state !== "starting" && status()!.state !== "ended"} active={chat.active()}>
        <Show when={status()!.title}>{title =>
          <strong class={css.chatTitle} data-tip={status()!.directory}>{title()}</strong>}
        </Show>
        <span data-tip={status()!.directory}>{chat.label()}</span>
      </SessionHeading>
    </Show>
    <div class={css.feed} data-chat-feed="" data-text-region="" ref={el => { feed = el; history.feed(el); }}
      hidden={chat.centered()} data-native-context-menu="" onContextMenu={foldMenu}><div ref={history.content}>
      <div ref={history.before} aria-hidden="true" />
      <For each={history.visible()}>{turn =>
        <TurnView
          turn={turn}
          turnKey={`turn-${turn.id}`}
          live={false}
          frozen
          answered={turn === chat.turns().at(-1) && !chat.running() && !chat.live() ? answered() : null}
        />}
      </For>
      <div ref={history.after} aria-hidden="true" />
      <Show when={chat.active() && chat.live()}>{turn =>
        <TurnView
          turn={turn()}
          turnKey={`live-${turn().id}`}
          live
          answered={!chat.running() ? answered() : null}
        />}
      </Show>
      <Show when={chat.active() && (status()?.state === "running" || status()?.state === "starting")}>
        <div class={css.waiting} role="status" aria-label="응답을 기다리는 중">
          <PrismLoader />
        </div>
      </Show>
      <For each={status()?.queued ?? []} keyed={false}>{waiting =>
        <article class={css.outgoing} data-queued="yes">
          <span class={css.queuedLabel}>대기 중{originLabel(waiting().origin) ? ` · ${originLabel(waiting().origin)}` : ""}</span>{waiting().text}
        </article>}
      </For>
      <Show when={chat.unsent()[0]}>{waiting =>
        <div>
          <article class={css.outgoing}>{waiting().text}</article>
          <div class={css.delivery}>
            <span>{originLabel(waiting().origin) ? `전달되지 않은 ${originLabel(waiting().origin)}` : "보내지 못한 메시지"}</span>
            {/* Another agent's message stays theirs: sending or editing it here would make it the user's. */}
            <Show when={byUser(waiting().origin)}>
              <button disabled={status()?.state === "ended"} onClick={() => {
                const value = waiting().text;
                void chat.submit(value, []).then(sent => { if (sent) chat.dismissUnsent(); });
              }}>다시 보내기</button>
              <button onClick={() => {
                chat.appendDraft(waiting().text);
                chat.dismissUnsent();
              }}>수정</button>
            </Show>
            <button onClick={chat.dismissUnsent}>닫기</button>
          </div>
        </div>}
      </Show>
      <Show when={problem() || status()?.state === "ended"}>
        <div class={css.notice} role="alert">
          <span>{problem() ?? "에이전트가 종료되었습니다."}</span>
          <Show when={rateLimited()}>{rl => {
            const at = () => rl().resets_at;
            const alertSet = () => chat.resetAsked(at());
            const retrySet = () => at() !== null && status()?.scheduled_at === at();
            const showAlertBtn = () => !setting("notifications.quotaReset");
            return <>
              <Show when={showAlertBtn()}>
                <button disabled={!at() || alertSet()} onClick={() => { const t = at(); if (t) void chat.requestResetAlert(t); }}>
                  {alertSet() ? "리셋 알림 예약됨" : "리셋 알림 받기"}
                </button>
              </Show>
              <button disabled={!can("manage") || !at() || retrySet()} onClick={() => { const t = at(); if (t) void chat.scheduleAutoRetry(t); }}>
                {retrySet() ? "자동 작업 예약됨" : "자동 작업 예약"}
              </button>
            </>;
          }}</Show>
          <Show when={status()?.error === "missing"}>
            <button onClick={() => chat.openModels()}>설치 필요</button>
          </Show>
          <Show when={signIn()}>{login =>
            <button disabled={!can("manage")} data-tip={login().command} onClick={() => runInNewTerminal(login())?.()}>다시 로그인</button>}
          </Show>
          <Show when={status()?.state === "ended"}>
            <button disabled={!can("manage")} onClick={() => void chat.reconnect()}>다시 연결</button>
          </Show>
        </div>
      </Show>
      <QuestionReopen />
      <div ref={history.clearance} aria-hidden="true" />
    </div></div>
    <ChatFileOverlay active={chat.active()} />
    <PermissionDialog />
    <div ref={history.dock} class={css.bottomDock} data-composer-hidden={composerHidden() ? "yes" : undefined}>
      <Show when={status() && !chat.preparing()}>
        <div ref={el => { setDock(() => el); }} class={css.statusDock}>
          <ComposerSlot tab={chat.tab()} active={chat.active()} feed={() => feed} />
          <Show when={overlayOpen()} fallback={
            <div class={css.status}>
              <span role="status" data-active={chat.running() ? "yes" : "no"}>{STATE[status()!.state] ?? status()!.state}</span>
              <Show when={elapsed()}>{text => <span>{text()}</span>}</Show>
              <Show when={context()}>{c =>
                <span data-tip={`컨텍스트 창 사용량\n${c().used.toLocaleString("ko-KR")} / ${c().size.toLocaleString("ko-KR")}`}>
                  {c().ratio} {c().percent}%
                </span>}
              </Show>
            </div>
          }>
            <button type="button" class={css.composerToggle}
              aria-expanded={!composerHidden() ? "true" : "false"}
              onClick={() => setComposerHidden(prev => !prev)}>
              <span role="status" data-active={chat.running() ? "yes" : "no"}>
                {composerHidden() ? "입력창 보이기" : "입력창 숨기기"}
              </span>
              <Show when={composerHidden()} fallback={<ChevronDown aria-hidden="true" />}>
                <ChevronUp aria-hidden="true" />
              </Show>
            </button>
          </Show>
        </div>
      </Show>
      <div class={css.composerWrap}>
        <Composer />
      </div>
    </div>
  </div>;
}
