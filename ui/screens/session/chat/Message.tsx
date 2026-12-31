import ArrowDownLeft from "@lucide/solid/icons/arrow-down-left";
import ArrowUpRight from "@lucide/solid/icons/arrow-up-right";
import Check from "@lucide/solid/icons/check";
import Clock from "@lucide/solid/icons/clock";
import Copy from "@lucide/solid/icons/copy";
import Crosshair from "@lucide/solid/icons/crosshair";
import SquareStack from "@lucide/solid/icons/square-stack";
import X from "@lucide/solid/icons/x";
import { createEffect, createMemo, createSignal, flush, For, Match, onCleanup, onSettled, Show, Switch } from "solid-js";
import type { AgentEntry, ToolCall, ToolContent, ToolTarget, TurnUsage } from "../../../services/agents";
import { tip, type TooltipContent } from "../../../shared/components/Tooltip";
import { setting } from "../../../shared/state/settings";
import { originLabel } from "../labels";
import { CodePreview } from "../preview/CodePreview";
import { lineDiff } from "./diff";
import { Prose } from "./Prose";
import { renderBlocks, renderMarkdown, type Blocks } from "./markdown";
import {
  foldSettingKeyForToolKind,
  foldSettingKeysForGroup,
  formatToolEntry,
  isToolFolded,
  summarizeGroup,
  type ToolEntry,
  type ToolFoldPrefs,
} from "./toolFormat";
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
  description: "5분이 지나면 노랑, 1시간이 지나면 빨강.\nKV 캐시가 만료될 수 있습니다.",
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

export interface CopyItemState {
  blockId: number;
  selected: boolean;
}

export interface TurnCopyActions {
  canCopyReply: boolean;
  canSelectCopy: boolean;
  selecting: boolean;
  selectedCount: number;
  onCopy: () => Promise<boolean> | boolean;
  onToggleSelect: () => void;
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

const COPIED_LETTERS = Array.from("Copied");

/** Minimal icon-only copy button shared by user prompts and agent turn footers. */
export function CopyIconButton(props: {
  onCopy: () => Promise<boolean | void> | boolean | void;
  label: string;
  inverted?: boolean;
  disabled?: boolean;
}) {
  const [copied, setCopied] = createSignal(false);
  let timer: number | undefined;
  onCleanup(() => { if (timer != null) window.clearTimeout(timer); });

  async function handleClick(e: MouseEvent) {
    e.stopPropagation();
    if (props.disabled) return;
    try {
      const result = await props.onCopy();
      if (result === false) return;
      setCopied(() => true);
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => setCopied(() => false), 1400);
    } catch {}
  }

  return <button
    type="button"
    class={css.iconAction}
    data-inverted={props.inverted ? "yes" : undefined}
    data-copied={copied() ? "yes" : undefined}
    data-tip={copied() ? "복사됨" : props.label}
    aria-label={props.label}
    disabled={props.disabled}
    onClick={handleClick}
  >
    <Show when={copied()} fallback={<Copy aria-hidden="true" />}>
      <>
        <Check aria-hidden="true" />
        <span class={css.copiedWave} aria-hidden="true">
          <For each={COPIED_LETTERS} keyed={false}>{ch =>
            <span class={css.copiedChar}>{ch()}</span>}
          </For>
        </span>
      </>
    </Show>
  </button>;
}

/** One entry of a turn, drawn from the structured data the agent sent. */
export function Message(props: {
  entry: AgentEntry;
  live: boolean;
  folds: FoldControls;
  toolFold?: ToolFoldPrefs;
  answered?: AnsweredStamp | null;
  copyItemIndex?: number;
  copyItem?: CopyItemState | null;
  turnCopy?: TurnCopyActions | null;
}) {
  const copyAttrs = () => {
    const c = props.copyItem;
    return {
      "data-copy-item": props.copyItemIndex != null ? String(props.copyItemIndex) : undefined,
      "data-copy-block": c ? String(c.blockId) : undefined,
      "data-copy-selected": c ? (c.selected ? "yes" : "no") : undefined,
    };
  };

  return <Switch>
    <Match when={props.entry.kind === "user" && props.entry}>{entry =>
      <div class={css.inputWrap}>
        <article class={css.message} data-kind="input" data-origin={entry().origin?.kind}>
          <Show when={originLabel(entry().origin)}>{label => <span class={css.origin}>{label()}</span>}</Show>
          <div class={css.content}>{entry().text}</div>
          <Show when={entry().files?.length}>
            <ul class={css.files} aria-label="첨부한 파일">
              <For each={entry().files} keyed={false}>{file => <li data-link={file()} title={file()}>{name(file())}</li>}</For>
            </ul>
          </Show>
        </article>
        <div class={css.inputActions}>
          <CopyIconButton
            label="메시지 복사"
            onCopy={async () => { await navigator.clipboard.writeText(entry().text); }}
          />
        </div>
      </div>}
    </Match>
    <Match when={props.entry.kind === "message" && props.entry}>{entry =>
      <Reply entry={entry()} live={props.live} copyItemIndex={props.copyItemIndex} copyItem={props.copyItem} />}
    </Match>
    <Match when={props.entry.kind === "thought" && setting("chat.foldThought") !== "hide" && props.entry}>{entry => {
      const html = createMarkdown(entry, () => props.live);
      return <Fold
        folds={props.folds}
        identity={entry()}
        kind="thought"
        foldKeys="chat.foldThought"
        open={setting("chat.foldThought") === "show"}
        copyItemIndex={props.copyItemIndex}
        copyItem={props.copyItem}
        summary={<span class={css.toolTitle}>생각</span>}
      >
        <Prose html={html()} plain />
      </Fold>;
    }}
    </Match>
    <Match when={props.entry.kind === "tool" && props.entry}>{entry =>
      <Tool
        call={entry().call}
        target={entry().target}
        folded={isToolFolded(entry().call.kind, props.toolFold)}
        folds={props.folds}
        copyItemIndex={props.copyItemIndex}
        copyItem={props.copyItem}
      />}
    </Match>
    <Match when={props.entry.kind === "plan" && props.entry}>{entry =>
      <article class={css.message} data-kind="plan" {...copyAttrs()}>
        <ol class={css.plan} aria-label="에이전트 계획">
          <For each={entry().entries} keyed={false}>{step =>
            <li data-status={step().status ?? "pending"}>{step().content}</li>}
          </For>
        </ol>
      </article>}
    </Match>
    <Match when={props.entry.kind === "content" && props.entry}>{entry => {
      const block = () => entry().block as { type?: string; data?: string; mimeType?: string; uri?: string; name?: string };
      return <article class={css.message} data-kind="content" {...copyAttrs()}>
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
        <Show when={props.turnCopy}>{copy =>
          <span class={css.endActions}>
            <Show when={copy().canSelectCopy}>
              <button
                type="button"
                class={css.iconAction}
                data-cancel={copy().selecting ? "yes" : undefined}
                data-tip={copy().selecting ? "선택 복사 취소" : "선택 복사"}
                aria-label={copy().selecting ? "선택 복사 취소" : "선택 복사"}
                aria-pressed={copy().selecting ? "true" : "false"}
                onClick={(e) => { e.stopPropagation(); copy().onToggleSelect(); }}
              >
                <Show when={copy().selecting} fallback={<SquareStack aria-hidden="true" />}>
                  <X aria-hidden="true" />
                </Show>
              </button>
            </Show>
            <Show when={copy().canCopyReply || copy().selecting}>
              <CopyIconButton
                label={copy().selecting ? `선택한 ${copy().selectedCount}개 섹션 복사` : "답변 복사"}
                inverted={copy().selecting}
                disabled={copy().selecting && copy().selectedCount === 0}
                onCopy={() => copy().onCopy()}
              />
            </Show>
          </span>}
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

/** Finished entries' Markdown, by entry: rendered once for as long as the entry is held, however often its turn
 * scrolls out of the page and back. */
const finished = new WeakMap<object, string>();

/** An entry's Markdown as HTML: a finished one's once, a growing one's in blocks, parsing again only what may still
 * change. */
function createMarkdown(entry: () => { text: string }, live: () => boolean) {
  const rendered = createMemo<Blocks | string>(before => {
    const source = entry();
    if (live()) return renderBlocks(source.text, typeof before === "object" ? before : undefined);
    let html = finished.get(source);
    if (html === undefined) finished.set(source, html = renderMarkdown(source.text));
    return html;
  }, { name: "Message.markdown" });
  return () => {
    const value = rendered();
    return typeof value === "string" ? value : value.html;
  };
}

/** The agent's reply as Markdown. */
function Reply(props: { entry: { text: string }; live: boolean; copyItemIndex?: number; copyItem?: CopyItemState | null }) {
  const html = createMarkdown(() => props.entry, () => props.live);
  return <article
    class={css.message}
    data-kind="message"
    data-copy-item={props.copyItemIndex != null ? String(props.copyItemIndex) : undefined}
    data-copy-block={props.copyItem ? String(props.copyItem.blockId) : undefined}
    data-copy-selected={props.copyItem ? (props.copyItem.selected ? "yes" : "no") : undefined}
  >
    {/* Stream diagrams with throttling/caching, then run full enhancement once completed. */}
    <Prose html={html()} live={props.live} />
  </article>;
}

export interface FoldControls {
  choices: () => WeakMap<object, boolean>;
  release: (details: HTMLDetailsElement) => void;
  animate: (details: HTMLDetailsElement, opening: boolean) => void;
}

function Fold(props: {
  kind: string;
  open: boolean;
  summary: unknown;
  children: unknown;
  folds: FoldControls;
  identity: object;
  foldKeys?: string;
  copyItemIndex?: number;
  copyItem?: CopyItemState | null;
}) {
  let details!: HTMLDetailsElement;
  const open = createMemo(() => props.folds.choices().get(props.identity) ?? props.open, { name: "Fold.open" });
  const [mounted, setMounted] = createSignal(false);
  createEffect(open, value => {
    props.folds.release(details);
    setMounted(() => value);
  });
  onSettled(() => () => props.folds.release(details));

  function toggle(e: MouseEvent) {
    if (e.defaultPrevented || (e.target as Element).closest("[data-link]") || window.getSelection()?.toString()) return;
    e.preventDefault();
    const opening = details.dataset.closing === "true" || !details.open;
    props.folds.choices().set(props.identity, opening);
    if (opening && !mounted()) {
      // The height animation measures the body once, after its first render.
      setMounted(() => true);
      flush();
    }
    props.folds.animate(details, opening);
  }
  return <article
    class={css.message}
    data-kind={props.kind}
    data-fold-keys={props.foldKeys}
    data-copy-item={props.copyItemIndex != null ? String(props.copyItemIndex) : undefined}
    data-copy-block={props.copyItem ? String(props.copyItem.blockId) : undefined}
    data-copy-selected={props.copyItem ? (props.copyItem.selected ? "yes" : "no") : undefined}
  >
    <details ref={details} open={open()} onToggle={() => setMounted(() => details.open)}>
      <summary onClick={toggle}>{props.summary as never}</summary>
      <div class={css.children}><Show when={mounted()}>{props.children as never}</Show></div>
    </details>
  </article>;
}

/** Consecutive foldable tool calls bundled into one collapsible row. */
export function ActivityGroup(props: {
  entries: ToolEntry[];
  live: boolean;
  folds: FoldControls;
  copyItemIndex?: number;
  copyItem?: CopyItemState | null;
}) {
  const summary = createMemo(() => summarizeGroup(props.entries), { name: "Message.groupSummary" });
  const foldKeys = createMemo(() => foldSettingKeysForGroup(props.entries).join(","), { name: "Message.groupFoldKeys" });
  return <Fold
    kind="group"
    foldKeys={foldKeys()}
    open={false}
    folds={props.folds}
    identity={props.entries[0]!}
    copyItemIndex={props.copyItemIndex}
    copyItem={props.copyItem}
    summary={
      <span class={css.tool}>
        <span class={css.toolState} data-status={summary().status}>{summary().statusLabel}</span>
        <span class={css.toolTitle}>{summary().title}</span>
        <span class={css.toolKind}>{summary().count}건</span>
      </span>}
  >
    <For each={props.entries} keyed={false}>{item =>
      <Message entry={item()} live={props.live} folds={props.folds} />}
    </For>
  </Fold>;
}

/** A tool call: folded or expanded by default according to user settings, always toggleable. */
function Tool(props: {
  call: ToolCall;
  target?: ToolTarget;
  folded: boolean;
  folds: FoldControls;
  copyItemIndex?: number;
  copyItem?: CopyItemState | null;
}) {
  const status = () => props.call.status ?? "pending";
  const formatted = createMemo(() => formatToolEntry(props.call, props.target), { name: "Tool.summary" });
  const head = () => <span class={css.tool}>
    <span class={css.toolState} data-status={status()}>{TOOL_STATUS[status()] ?? status()}</span>
    <span class={css.toolTitle} title={formatted().rawTitle !== formatted().title ? formatted().rawTitle : undefined}>
      {formatted().title}
    </span>
    <Show when={props.call.kind}><span class={css.toolKind}>{props.call.kind}</span></Show>
  </span>;
  return <Fold
    kind="tool"
    foldKeys={foldSettingKeyForToolKind(props.call.kind)}
    open={!props.folded}
    folds={props.folds}
    identity={props.call}
    copyItemIndex={props.copyItemIndex}
    copyItem={props.copyItem}
    summary={head()}
  >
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
