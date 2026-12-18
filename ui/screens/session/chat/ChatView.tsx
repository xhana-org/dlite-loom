import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { AgentProblem } from "../../../services/agents";
import { can } from "../../../services/host";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { buildTerminalMenu } from "../../../shared/interactions/menus";
import { setting, shouldReduceMotion } from "../../../shared/state/settings";
import { animation as timing } from "../../../shared/tokens/theme.css";
import { originLabel } from "../labels";
import { useAgent } from "../state/agentContext";
import { Composer } from "./Composer";
import { ActivityGroup, Message, type AnsweredStamp } from "./Message";
import { PermissionDialog } from "./PermissionDialog";
import { groupEntries, type ToolFoldPrefs } from "./toolFormat";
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
  let foldRevision = 0;
  let pinned = true;
  const distanceFromEnd = () => feed.scrollHeight - feed.scrollTop - feed.clientHeight;
  const atEnd = () => distanceFromEnd() < 120;

  function releaseFold(details: HTMLDetailsElement) {
    folds.get(details)?.cancel();
    folds.delete(details);
  }

  function animateFold(details: HTMLDetailsElement, opening: boolean) {
    const summary = details.querySelector(":scope > summary")!;
    const body = details.lastElementChild as HTMLElement;
    const start = details.getBoundingClientRect().height;
    folds.get(details)?.cancel();
    folds.delete(details);
    delete details.dataset.closing;
    if (!start || shouldReduceMotion()) {
      details.open = opening;
      return;
    }
    foldRevision++;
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

  function toggleDetails(e: MouseEvent) {
    const summary = e.target instanceof Element ? e.target.closest("summary") : null;
    const details = summary?.parentElement;
    if (e.defaultPrevented || !(details instanceof HTMLDetailsElement) || (e.target as Element).closest("[data-link]")) return;
    if (window.getSelection()?.toString()) return;
    e.preventDefault();
    animateFold(details, details.dataset.closing === "true" || !details.open);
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

  function outputMenu(e: MouseEvent) {
    const t = e.target;
    if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) return;
    const sel = window.getSelection();
    const selectedText = sel && !sel.isCollapsed && feed.contains(sel.anchorNode) && feed.contains(sel.focusNode) ? sel.toString() : "";
    if (openMenu(e.clientX, e.clientY, buildTerminalMenu({ selectedText, body: feed }))) e.preventDefault();
  }

  // Keep the feed at its end as the conversation grows, unless a fold is moving.
  createEffect(() => [chat.turns(), chat.live(), chat.status()?.queued] as const, () => {
    if (!pinned || folds.size) return;
    const revision = foldRevision;
    requestAnimationFrame(() => {
      if (feed.clientHeight && revision === foldRevision && !folds.size) feed.scrollTop = feed.scrollHeight;
    });
  });

  createEffect(chat.chatScrollSeq, seq => {
    if (seq) feed.scrollTop = feed.scrollHeight;
  });

  onSettled(() => {
    feed.addEventListener("click", activate, true);
    feed.addEventListener("keydown", activate, true);
    feed.addEventListener("click", toggleDetails);
    const noteEnd = () => { pinned = atEnd(); };
    let lastHeight = 0;
    // A phone's keyboard opening under the composer keeps the end in view.
    const shrink = new ResizeObserver(() => {
      const was = lastHeight;
      lastHeight = feed.clientHeight;
      if (feed.clientHeight < was) {
        const beforeDist = feed.scrollHeight - feed.scrollTop - was;
        if (pinned || beforeDist < Math.max(160, was * 0.3)) {
          feed.scrollTop = feed.scrollHeight;
          pinned = true;
        }
      }
    });
    feed.addEventListener("scroll", noteEnd, { passive: true });
    shrink.observe(feed);
    return () => {
      feed.removeEventListener("click", activate, true);
      feed.removeEventListener("keydown", activate, true);
      feed.removeEventListener("click", toggleDetails);
      feed.removeEventListener("scroll", noteEnd);
      shrink.disconnect();
      for (const animation of folds.values()) animation.cancel();
      folds.clear();
    };
  });

  const status = () => chat.status();
  const agentName = () => chat.agents().find(a => a.key === status()?.agent)?.name ?? status()?.agent ?? "";
  const install = () => status()?.error === "missing" ? chat.agents().find(a => a.key === status()?.agent)?.install ?? null : null;
  const rateLimited = () => {
    const err = status()?.error;
    return err && typeof err === "object" && "rate_limited" in err ? err.rate_limited : null;
  };
  const problem = createMemo(() => problemText(status()?.error, agentName()), { name: "ChatView.problem" });
  const toolFold = createMemo<ToolFoldPrefs>(() => ({
    read: setting("chat.foldRead"),
    search: setting("chat.foldSearch"),
    edit: setting("chat.foldEdit"),
    execute: setting("chat.foldExecute"),
    other: setting("chat.foldOther"),
  }), { name: "ChatView.toolFold" });
  const metrics = () => status()?.metrics;
  const elapsed = () => {
    const sent = metrics()?.sent_ms;
    return chat.running() && sent ? Math.max(0, Math.floor((chat.now() - sent) / 1000)) : null;
  };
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
  const [clock, setClock] = createSignal(Date.now());
  createEffect(() => !chat.running() && metrics()?.answered_ms ? metrics()!.answered_ms! : null, at => {
    if (!at) return;
    setClock(() => Date.now());
    const id = window.setInterval(() => setClock(() => Date.now()), 15_000);
    return () => window.clearInterval(id);
  });

  const answered = (): AnsweredStamp | null => {
    const at = metrics()?.answered_ms;
    if (!at) return null;
    const age = clock() - at;
    const tone: AnsweredStamp["tone"] = age >= STALE_AFTER_MS ? "stale" : age >= WARN_AFTER_MS ? "warn" : undefined;
    return {
      label: new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }),
      tone,
    };
  };

  return <div class={css.chatPage} data-preparing={chat.preparing() ? "yes" : undefined} data-centered={chat.centered() ? "yes" : undefined}>
    <Show when={status() && !chat.preparing()}>
      <header class={css.bar}>
        <strong data-tip={status()!.directory}>{status()!.title || agentName()}</strong>
        <span>{agentName()}</span>
        <Show when={status()!.address}>{address =>
          <span data-tip={`${status()!.role} 역할 · 다른 에이전트가 부르는 주소`}>{status()!.role} · {address()}</span>}
        </Show>
      </header>
    </Show>
    <div class={css.feed} ref={feed} hidden={chat.centered()} onContextMenu={outputMenu}>
      <For each={chat.turns()} keyed={turn => turn.id}>{(turn, index) =>
        <section class={css.turn} data-frozen>
          <For each={groupEntries(turn().entries, toolFold())} keyed={false}>{item => {
            const grouped = () => { const v = item(); return v.kind === "group" ? v.entries : null; };
            const single = () => { const v = item(); return v.kind === "entry" ? v.entry : null; };
            return <Switch>
              <Match when={grouped()}>{entries =>
                <ActivityGroup entries={entries()} live={false} releaseFold={releaseFold} />}
              </Match>
              <Match when={single()}>{entry =>
                <Message entry={entry()} live={false} releaseFold={releaseFold} toolFold={toolFold()}
                  answered={!chat.running() && !chat.live() && index() === chat.turns().length - 1 ? answered() : null} />}
              </Match>
            </Switch>;
          }}</For>
        </section>}
      </For>
      <Show when={chat.live()}>{turn =>
        <section class={css.turn}>
          <For each={groupEntries(turn().entries, toolFold())} keyed={false}>{item => {
            const grouped = () => { const v = item(); return v.kind === "group" ? v.entries : null; };
            const single = () => { const v = item(); return v.kind === "entry" ? v.entry : null; };
            return <Switch>
              <Match when={grouped()}>{entries =>
                <ActivityGroup entries={entries()} live releaseFold={releaseFold} />}
              </Match>
              <Match when={single()}>{entry =>
                <Message entry={entry()} live releaseFold={releaseFold} toolFold={toolFold()}
                  answered={!chat.running() ? answered() : null} />}
              </Match>
            </Switch>;
          }}</For>
        </section>}
      </Show>
      <Show when={status()?.state === "running" || status()?.state === "starting"}>
        <div class={css.waiting} role="status" aria-label="응답을 기다리는 중">
          <span class={css.prismStage} aria-hidden="true">
            <span class={css.prismTrack}><span class={css.prism} /></span>
            <span class={css.prismTrack}><span class={css.prism} /></span>
            <span class={css.prismTrack}><span class={css.prism} /></span>
          </span>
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
            <Show when={!originLabel(waiting().origin)}>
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
      <Show when={status()?.permissions.some(p => p.request === chat.setAside())}>
        <div class={css.delivery}>
          <span>도구 실행 허가를 기다리고 있습니다</span>
          <button onClick={chat.reviewPermission}>허가 요청 다시 보기</button>
        </div>
      </Show>
      <Show when={problem() || status()?.state === "ended"}>
        <div class={css.notice} role="alert">
          <span>{problem() ?? "에이전트가 종료되었습니다."}</span>
          <Show when={rateLimited()}>{rl => {
            const at = () => rl().resets_at;
            const alertSet = () => at() !== null && chat.resetAlertAt() === at();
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
          <Show when={install()}>{command =>
            <button disabled={!can("manage")} data-tip={command()} onClick={() => chat.install(command())}>터미널에서 설치</button>}
          </Show>
          <Show when={status()?.state === "ended"}>
            <button disabled={!can("manage")} onClick={() => void chat.reconnect()}>다시 연결</button>
          </Show>
        </div>
      </Show>
    </div>
    <Show when={status() && !chat.preparing()}>
      <div class={css.statusDock}>
        <div class={css.status}>
          <span role="status" data-active={chat.running() ? "yes" : "no"}>{STATE[status()!.state] ?? status()!.state}</span>
          <Show when={elapsed() !== null}><span>{Math.floor(elapsed()! / 60)}분 {elapsed()! % 60}초</span></Show>
          <Show when={context()}>{c =>
            <span data-tip={`컨텍스트 창 사용량\n${c().used.toLocaleString("ko-KR")} / ${c().size.toLocaleString("ko-KR")}`}>
              {c().ratio} {c().percent}%
            </span>}
          </Show>
        </div>
      </div>
    </Show>
    <PermissionDialog />
    <Composer />
  </div>;
}
