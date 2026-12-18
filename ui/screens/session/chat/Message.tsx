import ArrowDownLeft from "@lucide/solid/icons/arrow-down-left";
import ArrowUpRight from "@lucide/solid/icons/arrow-up-right";
import Clock from "@lucide/solid/icons/clock";
import Copy from "@lucide/solid/icons/copy";
import Crosshair from "@lucide/solid/icons/crosshair";
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { AgentEntry, ToolCall, ToolContent, ToolTarget, TurnUsage } from "../../../services/agents";
import { tip, type TooltipContent } from "../../../shared/components/Tooltip";
import { setting } from "../../../shared/state/settings";
import { highlightMarkdownCodeBlocks } from "../../../shared/codeHighlight";
import { originLabel } from "../labels";
import { CodePreview } from "../preview/CodePreview";
import { lineDiff } from "./diff";
import { renderMarkdown } from "./markdown";
import { formatToolEntry, isToolFolded, summarizeGroup, type ToolEntry, type ToolFoldPrefs } from "./toolFormat";
import * as css from "./Message.css";

const TOOL_STATUS: Record<string, string> = { pending: "대기", in_progress: "실행 중", completed: "완료", failed: "실패" };
const STOP: Record<string, string> = {
  end_turn: "done", cancelled: "중단함", max_tokens: "토큰 한도로 멈춤", max_turn_requests: "요청 한도로 멈춤", refusal: "에이전트가 거절함",
};

const INPUT_TOKEN_TIP: TooltipContent = {
  title: "입력 토큰",
  description: "DliteLoom은 자체 카탈로그를 주입하지 않으며,\n에이전트 내장도구에 의한 호출일 수 있습니다.",
  icon: ArrowUpRight,
  action: { label: "더보기" },
};
const OUTPUT_TOKEN_TIP: TooltipContent = {
  title: "출력 토큰",
  icon: ArrowDownLeft,
};
const CACHE_HIT_TIP: TooltipContent = {
  title: "캐시 적중률",
  icon: Crosshair,
};
const ANSWERED_TIP: TooltipContent = {
  title: "마지막 응답",
  description: "5분이 지나면 노란색, 1시간이 지나면 빨간색으로 표시됩니다.\n시간이 오래 지날수록 프롬프트 캐시가 만료될 수 있습니다.",
  icon: Clock,
};
const TIMESTAMP_TIP: TooltipContent = {
  title: "응답 시간",
  icon: Clock,
};

export interface AnsweredStamp {
  label: string;
  tone?: "warn" | "stale";
}

const name = (path: string) => path.split(/[\\/]/).pop() || path;
const seconds = (ms: number) => ms < 60000 ? (ms / 1000).toFixed(1) + "초" : Math.floor(ms / 60000) + "분 " + Math.round(ms % 60000 / 1000) + "초";
const clockLabel = (ms: number) => new Date(ms).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
const count = (n: number) => n.toLocaleString("ko-KR");

/** How much of a turn's input came from the agent's prompt cache, when the agent says. */
export function cacheHit(usage: TurnUsage | null | undefined): number | null {
  if (usage?.cached_read == null) return null;
  const read = usage.input + usage.cached_read + (usage.cached_write ?? 0);
  return read ? usage.cached_read / read : null;
}

function text(value: unknown) {
  return typeof value === "string" ? value : JSON.stringify(value, null, 2);
}

/** One entry of a turn, drawn from the structured data the agent sent. */
export function Message(props: {
  entry: AgentEntry;
  live: boolean;
  releaseFold: (details: HTMLDetailsElement) => void;
  toolFold?: ToolFoldPrefs;
  answered?: AnsweredStamp | null;
}) {
  return <Switch>
    <Match when={props.entry.kind === "user" && props.entry}>{entry =>
      <article class={css.message} data-kind="input" data-origin={entry().origin?.kind}>
        <Show when={originLabel(entry().origin)}>{label => <span class={css.origin}>{label()}</span>}</Show>
        <div class={css.content}>{entry().text}</div>
        <Show when={entry().files?.length}>
          <ul class={css.files} aria-label="첨부한 파일">
            <For each={entry().files} keyed={false}>{file => <li data-link={file()} title={file()}>{name(file())}</li>}</For>
          </ul>
        </Show>
      </article>}
    </Match>
    <Match when={props.entry.kind === "message" && props.entry}>{entry => <Reply text={entry().text} live={props.live} />}</Match>
    <Match when={props.entry.kind === "thought" && props.entry}>{entry =>
      <Show when={setting("chat.foldThought")} fallback={
        <article class={css.message} data-kind="thought">
          <div class={css.unfoldedHead}><span class={css.toolTitle}>생각</span></div>
          <div class={css.children}><div class={css.markdown} innerHTML={renderMarkdown(entry().text)} /></div>
        </article>
      }>
        <Fold release={props.releaseFold} kind="thought" open={false} summary={<span class={css.toolTitle}>생각</span>}>
          <div class={css.markdown} innerHTML={renderMarkdown(entry().text)} />
        </Fold>
      </Show>}
    </Match>
    <Match when={props.entry.kind === "tool" && props.entry}>{entry =>
      <Tool call={entry().call} target={entry().target} folded={isToolFolded(entry().call.kind, props.toolFold)} release={props.releaseFold} />}
    </Match>
    <Match when={props.entry.kind === "plan" && props.entry}>{entry =>
      <article class={css.message} data-kind="plan">
        <ol class={css.plan} aria-label="에이전트 계획">
          <For each={entry().entries} keyed={false}>{step =>
            <li data-status={step().status ?? "pending"}>{step().content}</li>}
          </For>
        </ol>
      </article>}
    </Match>
    <Match when={props.entry.kind === "content" && props.entry}>{entry => {
      const block = () => entry().block as { type?: string; data?: string; mimeType?: string; uri?: string; name?: string };
      return <article class={css.message} data-kind="content">
        <Show when={block().type === "image" && block().data} fallback={
          <Show when={block().uri} fallback={<pre class={css.code}>{text(block())}</pre>}>{uri =>
            <span class={css.files}><span data-link={uri()}>{block().name ?? uri()}</span></span>}
          </Show>}>
          <img class={css.image} alt="에이전트가 보낸 이미지" src={`data:${block().mimeType ?? "image/png"};base64,${block().data}`} />
        </Show>
      </article>;
    }}
    </Match>
    <Match when={props.entry.kind === "new_session"}>
      <div class={css.divider} role="separator">
        <strong>새 세션으로 시작했습니다</strong>
        <span>이전 세션을 이어가지 못했습니다. 에이전트는 위 대화를 기억하지 못합니다.</span>
      </div>
    </Match>
    <Match when={props.entry.kind === "end" && props.entry}>{entry =>
      <p class={css.end} data-stop={entry().stop ?? "cut"}>
        <span>
          {entry().stop ? STOP[entry().stop!] ?? entry().stop : "중단됨"}
          <Show when={entry().took_ms != null}>{" · " + seconds(entry().took_ms!)}</Show>
        </span>
        <Show when={entry().usage}>{usage =>
          <>
            <Show when={setting("chat.showInputTokens")}>
              <span class={css.metric} ref={tip(INPUT_TOKEN_TIP)} aria-label={`입력 토큰 ${count(usage().input)}`}>
                <ArrowUpRight aria-hidden="true" />
                {count(usage().input)}
              </span>
            </Show>
            <Show when={setting("chat.showOutputTokens")}>
              <span class={css.metric} ref={tip(OUTPUT_TOKEN_TIP)} aria-label={`출력 토큰 ${count(usage().output)}`}>
                <ArrowDownLeft aria-hidden="true" />
                {count(usage().output)}
              </span>
            </Show>
            <Show when={setting("chat.showCacheHit") && cacheHit(usage()) !== null}>
              <span class={css.metric} ref={tip(CACHE_HIT_TIP)} aria-label={`캐시 적중률 ${Math.round(cacheHit(usage())! * 100)}%`}>
                <Crosshair aria-hidden="true" />
                {Math.round(cacheHit(usage())! * 100)}%
              </span>
            </Show>
          </>}
        </Show>
        <Show when={props.answered} fallback={
          <Show when={setting("chat.showTimestamp") && entry().at_ms != null}>
            <span class={css.metric} ref={tip(TIMESTAMP_TIP)} aria-label={`응답 시간 ${clockLabel(entry().at_ms!)}`}>
              <Clock aria-hidden="true" />
              {clockLabel(entry().at_ms!)}
            </span>
          </Show>
        }>{item =>
          <span class={css.metric} data-age={item().tone} ref={tip(ANSWERED_TIP)} aria-label={`마지막 응답 ${item().label}`}>
            <Clock aria-hidden="true" />
            {item().label}
          </span>}
        </Show>
      </p>}
    </Match>
  </Switch>;
}

/** The agent's reply as Markdown, with a copy of its source. */
function Reply(props: { text: string; live: boolean }) {
  const [copied, setCopied] = createSignal(false);
  let bodyEl: HTMLDivElement | undefined;
  const html = createMemo(() => renderMarkdown(props.text), { name: "Message.reply" });
  // Highlight code blocks once streaming finishes so we never re-tokenize on every chunk.
  createEffect(() => (props.live ? null : html()), rendered => {
    const el = bodyEl;
    if (!rendered || !el) return;
    let cancelled = false;
    void highlightMarkdownCodeBlocks(el, () => cancelled);
    return () => { cancelled = true; };
  });
  async function copy() {
    try {
      await navigator.clipboard.writeText(props.text);
      setCopied(() => true);
      setTimeout(() => setCopied(() => false), 1200);
    } catch {}
  }
  return <article class={css.message} data-kind="message">
    <button class={css.copy} data-tip="이 답변 복사" onClick={copy}><Copy /> {copied() ? "복사됨" : "복사"}</button>
    <div ref={bodyEl} class={css.markdown} innerHTML={html()} />
  </article>;
}

function Fold(props: { kind: string; open: boolean; summary: unknown; children: unknown; release: (details: HTMLDetailsElement) => void }) {
  let details!: HTMLDetailsElement;
  onSettled(() => () => props.release(details));
  return <article class={css.message} data-kind={props.kind}>
    <details ref={details} open={props.open}>
      <summary>{props.summary as never}</summary>
      <div class={css.children}>{props.children as never}</div>
    </details>
  </article>;
}

/** Consecutive foldable tool calls bundled into one collapsible row. */
export function ActivityGroup(props: {
  entries: ToolEntry[];
  live: boolean;
  releaseFold: (details: HTMLDetailsElement) => void;
}) {
  const summary = createMemo(() => summarizeGroup(props.entries), { name: "Message.groupSummary" });
  return <Fold kind="group" open={false} release={props.releaseFold} summary={
    <span class={css.tool}>
      <span class={css.toolState} data-status={summary().status}>{summary().statusLabel}</span>
      <span class={css.toolTitle}>{summary().title}</span>
      <span class={css.toolKind}>{summary().count}건</span>
    </span>}>
    <For each={props.entries} keyed={false}>{item =>
      <Message entry={item()} live={props.live} releaseFold={props.releaseFold} />}
    </For>
  </Fold>;
}

/** A tool call: folded by default, or rendered directly unfolded when its kind is an exception. */
function Tool(props: { call: ToolCall; target?: ToolTarget; folded: boolean; release: (details: HTMLDetailsElement) => void }) {
  const status = () => props.call.status ?? "pending";
  const formatted = () => formatToolEntry(props.call, props.target);
  const head = () => <span class={css.tool}>
    <span class={css.toolState} data-status={status()}>{TOOL_STATUS[status()] ?? status()}</span>
    <span class={css.toolTitle} title={formatted().rawTitle !== formatted().title ? formatted().rawTitle : undefined}>
      {formatted().title}
    </span>
    <Show when={props.call.kind}><span class={css.toolKind}>{props.call.kind}</span></Show>
  </span>;
  return <Show when={props.folded} fallback={
    <article class={css.message} data-kind="tool">
      <div class={css.unfoldedHead}>{head()}</div>
      <div class={css.children}><ToolDetail call={props.call} /></div>
    </article>
  }>
    <Fold kind="tool" open={false} release={props.release} summary={head()}>
      <ToolDetail call={props.call} />
    </Fold>
  </Show>;
}

/** What a tool call touches, changes and returns, as the feed and a permission request show it. */
export function ToolDetail(props: { call: ToolCall }) {
  const contents = () => props.call.content ?? [];
  return <>
    <Show when={props.call.locations?.length}>
      <ul class={css.files} aria-label="다룬 위치">
        <For each={props.call.locations} keyed={false}>{at =>
          <li data-link={at().path} title={at().path}>{name(at().path)}{at().line != null ? ":" + at().line : ""}</li>}
        </For>
      </ul>
    </Show>
    <For each={contents()} keyed={false}>{item => <ToolPart part={item()} />}</For>
    <Show when={!contents().length && props.call.rawInput != null}>
      <pre class={css.code}>{text(props.call.rawInput)}</pre>
    </Show>
  </>;
}

function ToolPart(props: { part: ToolContent }) {
  return <Switch>
    <Match when={props.part.type === "diff" && props.part}>{diff =>
      <figure class={css.diff}>
        <figcaption data-link={diff().path}>{diff().path}</figcaption>
        <CodePreview path={diff().path} diffLines={lineDiff(diff().oldText, diff().newText)} compact />
      </figure>}
    </Match>
    <Match when={props.part.type === "content" && props.part}>{part =>
      <pre class={css.code}>{part().content.text ?? text(part().content)}</pre>}
    </Match>
    <Match when={props.part.type === "terminal" && props.part}>{part =>
      <p class={css.end}>터미널 출력 {part().terminalId}</p>}
    </Match>
  </Switch>;
}
