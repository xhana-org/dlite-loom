import Copy from "@lucide/solid/icons/copy";
import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { AgentEntry, ToolCall, ToolContent, TurnUsage } from "../../../services/agents";
import { lineDiff } from "./diff";
import { renderMarkdown } from "./markdown";
import * as css from "./Message.css";

const TOOL_STATUS: Record<string, string> = { pending: "대기", in_progress: "실행 중", completed: "완료", failed: "실패" };
const STOP: Record<string, string> = {
  end_turn: "완료", cancelled: "중단함", max_tokens: "토큰 한도로 멈춤", max_turn_requests: "요청 한도로 멈춤", refusal: "에이전트가 거절함",
};

const name = (path: string) => path.split(/[\\/]/).pop() || path;
const seconds = (ms: number) => ms < 60000 ? (ms / 1000).toFixed(1) + "초" : Math.floor(ms / 60000) + "분 " + Math.round(ms % 60000 / 1000) + "초";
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
export function Message(props: { entry: AgentEntry; live: boolean; releaseFold: (details: HTMLDetailsElement) => void }) {
  return <Switch>
    <Match when={props.entry.kind === "user" && props.entry}>{entry =>
      <article class={css.message} data-kind="input">
        <div class={css.content}>{entry().text}</div>
        <Show when={entry().files?.length}>
          <ul class={css.files} aria-label="첨부한 파일">
            <For each={entry().files} keyed={false}>{file => <li data-link={file()} title={file()}>{name(file())}</li>}</For>
          </ul>
        </Show>
      </article>}
    </Match>
    <Match when={props.entry.kind === "message" && props.entry}>{entry => <Reply text={entry().text} />}</Match>
    <Match when={props.entry.kind === "thought" && props.entry}>{entry =>
      <Fold release={props.releaseFold} kind="thought" open={false} summary={<span>생각</span>}>
        <div class={css.markdown} innerHTML={renderMarkdown(entry().text)} />
      </Fold>}
    </Match>
    <Match when={props.entry.kind === "tool" && props.entry}>{entry => <Tool call={entry().call} release={props.releaseFold} />}</Match>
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
        {entry().stop ? STOP[entry().stop!] ?? entry().stop : "중간에 끊김"}
        <Show when={entry().took_ms != null}>{" · " + seconds(entry().took_ms!)}</Show>
        <Show when={entry().usage}>{usage =>
          <>
            {" · 입력 " + count(usage().input) + " · 출력 " + count(usage().output)}
            <Show when={cacheHit(usage()) !== null}>{" · 캐시 " + Math.round(cacheHit(usage())! * 100) + "%"}</Show>
          </>}
        </Show>
      </p>}
    </Match>
  </Switch>;
}

/** The agent's reply as Markdown, with a copy of its source. */
function Reply(props: { text: string }) {
  const [copied, setCopied] = createSignal(false);
  const html = createMemo(() => renderMarkdown(props.text), { name: "Message.reply" });
  async function copy() {
    try {
      await navigator.clipboard.writeText(props.text);
      setCopied(() => true);
      setTimeout(() => setCopied(() => false), 1200);
    } catch {}
  }
  return <article class={css.message} data-kind="message">
    <button class={css.copy} data-tip="이 답변 복사" onClick={copy}><Copy /> {copied() ? "복사됨" : "복사"}</button>
    <div class={css.markdown} innerHTML={html()} />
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

/** A tool call: its state and title; open, what it changed, returned and touched. */
function Tool(props: { call: ToolCall; release: (details: HTMLDetailsElement) => void }) {
  const status = () => props.call.status ?? "pending";
  return <Fold kind="tool" open={false} release={props.release} summary={
    <span class={css.tool}>
      <span class={css.toolState} data-status={status()}>{TOOL_STATUS[status()] ?? status()}</span>
      <span class={css.toolTitle}>{props.call.title || props.call.name || "도구 호출"}</span>
      <Show when={props.call.kind}><span class={css.toolKind}>{props.call.kind}</span></Show>
    </span>}>
    <ToolDetail call={props.call} />
  </Fold>;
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
        <pre class={css.code}><For each={lineDiff(diff().oldText, diff().newText)} keyed={false}>{line =>
          <span data-change={line().kind}>{line().kind + " " + line().text + "\n"}</span>}
        </For></pre>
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
