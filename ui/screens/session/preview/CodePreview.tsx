import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { GitPatch } from "../../../services/git";
import { highlightLines, highlightPart, type GrammarState, type SyntaxSpan } from "../../../shared/codeHighlight";
import { paintSyntaxLine } from "../../../shared/syntaxHighlightDom";
import * as css from "./CodePreview.css";

export interface DiffLineItem {
  kind: " " | "+" | "-";
  text: string;
}

interface InlinePatchIndex {
  added: ReadonlySet<number>;
  removedBefore: ReadonlyMap<number, readonly string[]>;
}

/** Indexes a GitPatch into O(1) line lookups so windowed rendering pays zero extra cost. */
function indexPatch(patch: GitPatch | null | undefined): InlinePatchIndex | null {
  if (!patch || !patch.hunks.length) return null;
  const added = new Set<number>();
  const removedBefore = new Map<number, string[]>();
  for (const hunk of patch.hunks) {
    let cursor = Math.max(1, hunk.new_start);
    for (const line of hunk.lines) {
      if (line.kind === "added") {
        const at = line.new ?? cursor;
        added.add(at);
        cursor = at + 1;
      } else if (line.kind === "context") {
        cursor = (line.new ?? cursor) + 1;
      } else if (line.kind === "removed") {
        const list = removedBefore.get(cursor);
        if (list) list.push(line.text);
        else removedBefore.set(cursor, [line.text]);
      }
    }
  }
  return added.size > 0 || removedBefore.size > 0 ? { added, removedBefore } : null;
}

/** Paints a single code line via CSS.highlights (zero token `<span>`s) or minimal span fallback. */
function SyntaxLine(props: { text: string; spans: readonly SyntaxSpan[] | null }) {
  let el!: HTMLSpanElement;
  createEffect(() => [props.text, props.spans] as const, ([text, spans]) => {
    return paintSyntaxLine(el, text, spans);
  });
  return <span ref={node => { el = node; }} class={css.lineText} />;
}

export function CodePreview(props: {
  /** File path or language id used to select Shiki grammar. */
  path: string;
  /** The whole file's lines (standard preview mode); only the part drawn is highlighted, each line once. */
  lines?: string[];
  /** The 0-based [start, end) of `lines` drawn; all of them when absent. */
  shown?: readonly [number, number];
  /** Optional git patch overlaid inline onto the full file without disabling windowed rendering. */
  patch?: GitPatch | null;
  /** Diff lines (inline diff mode for chat tool calls). */
  diffLines?: DiffLineItem[];
  currentLine?: number;
  currentColumn?: number | null;
  wrap?: boolean;
  compact?: boolean;
  onRef?: (el: HTMLDivElement) => void;
}) {
  /** Syntax spans by line: by diff line in diff mode, by the file's own line number otherwise. */
  const [spans, setSpans] = createSignal<readonly (SyntaxSpan[] | undefined)[] | null>(null);
  const isDiff = () => props.diffLines !== undefined;
  // Diff mode: the diff's text as one string, a memo, so new line arrays with the same text never re-highlight.
  const diffSource = createMemo(() => isDiff() ? props.diffLines!.map(d => d.text).join("\n") : null);

  createEffect(() => [props.path, diffSource()] as const, ([path, joined]) => {
    if (joined === null) return;
    if (!joined) {
      setSpans(() => null);
      return;
    }
    let cancelled = false;
    void highlightLines(joined, path).then(result => {
      if (!cancelled) setSpans(() => result);
    });
    return () => { cancelled = true; };
  });

  // Standard mode: the part drawn is highlighted a part at a time as it grows, so no line is highlighted twice.
  // A part added below goes on from the grammar state the part above ended in; the first part, and a part added
  // above, start from scratch. Parts run one after another, in the order asked.
  const done = { lines: undefined as string[] | undefined, path: "", start: 0, end: 0, below: undefined as GrammarState | undefined };
  let parts = Promise.resolve();
  createEffect(() => {
    if (isDiff()) return null;
    const lines = props.lines ?? [];
    const [start, end] = props.shown ?? [0, lines.length];
    return { path: props.path, lines, start, end };
  }, want => {
    if (!want) return;
    parts = parts.then(async () => {
      if (want.lines !== done.lines || want.path !== done.path) {
        Object.assign(done, { lines: want.lines, path: want.path, start: want.start, end: want.start, below: undefined });
        setSpans(() => null);
      }
      const place = (at: number, part: SyntaxSpan[][]) =>
        setSpans(current => { const next = [...current ?? []]; part.forEach((line, k) => { next[at + k] = line; }); return next; });
      if (want.end > done.end) {
        const at = done.end;
        const part = await highlightPart(want.lines.slice(at, want.end).join("\n"), want.path, done.below);
        if (!part || want.lines !== done.lines) return;
        done.end = want.end;
        done.below = part.state;
        place(at, part.spans);
      }
      if (want.start < done.start) {
        const at = want.start;
        const part = await highlightPart(want.lines.slice(at, done.start).join("\n"), want.path);
        if (!part || want.lines !== done.lines) return;
        done.start = at;
        place(at, part.spans);
      }
    });
  });

  const wrap = () => props.wrap ?? true;
  const patchIndex = createMemo(() => isDiff() ? null : indexPatch(props.patch), { name: "CodePreview.patchIndex" });
  const rows = createMemo(() => {
    const [start, end] = props.shown ?? [0, props.lines?.length ?? 0];
    return Array.from({ length: Math.max(0, end - start) }, (_, k) => start + k);
  });
  const eofRemoved = () => {
    const idx = patchIndex();
    const total = props.lines?.length ?? 0;
    const end = props.shown ? props.shown[1] : total;
    if (!idx || end < total) return undefined;
    return idx.removedBefore.get(total + 1);
  };

  return (
    <div
      ref={el => props.onRef?.(el)}
      class={css.code}
      data-wrap={wrap() ? "yes" : "no"}
      data-compact={props.compact ? "yes" : undefined}
      data-text-region={props.compact ? undefined : ""}
      tabindex={props.compact ? undefined : 0}
    >
      <Show
        when={isDiff()}
        fallback={
          <>
            <For each={rows()}>{i => {
              // Keyed by line number: lines the view grows by come in as new rows, the rest stay as they are.
              const line = () => props.lines![i] ?? "";
              const n = i + 1;
              const isCurrent = () => props.currentLine != null && n === props.currentLine;
              const isAdded = () => patchIndex()?.added.has(n) ?? false;
              const removed = () => patchIndex()?.removedBefore.get(n);
              const lineSpans = () => spans()?.[i] ?? null;
              const chars = () => Array.from(line());
              const col = () => Math.min(chars().length, (props.currentColumn ?? 1) - 1);
              return <>
                <Show when={removed()}>{gone =>
                  <For each={gone()} keyed={false}>{text =>
                    <div class={css.row} data-change="-">
                      <span class={css.gutter} data-mark="−" data-change="-" aria-hidden="true" />
                      <span class={css.lineText}>{text() || " "}</span>
                    </div>}
                  </For>}
                </Show>
                <div class={css.row} data-current={isCurrent() ? "yes" : "no"} data-change={isAdded() ? "+" : undefined}>
                  <span class={css.gutter} data-mark={n} data-change={isAdded() ? "+" : undefined} aria-hidden="true" />
                  <Show
                    when={isCurrent() && props.currentColumn}
                    fallback={<SyntaxLine text={line()} spans={lineSpans()} />}
                  >
                    <span class={css.lineText}>
                      {chars().slice(0, col()).join("")}<mark>{chars()[col()] ?? " "}</mark>{chars().slice(col() + 1).join("")}
                    </span>
                  </Show>
                </div>
              </>;
            }}</For>
            <Show when={eofRemoved()}>{gone =>
              <For each={gone()} keyed={false}>{text =>
                <div class={css.row} data-change="-">
                  <span class={css.gutter} data-mark="−" data-change="-" aria-hidden="true" />
                  <span class={css.lineText}>{text() || " "}</span>
                </div>}
              </For>}
            </Show>
          </>
        }
      >
        <For each={props.diffLines ?? []} keyed={false}>{(line, i) => {
          const lineSpans = () => spans()?.[i] ?? null;
          return (
            <div class={css.row} data-diff="yes" data-change={line().kind}>
              <span class={css.gutter} data-mark={line().kind} data-change={line().kind} aria-hidden="true" />
              <SyntaxLine text={line().text} spans={lineSpans()} />
            </div>
          );
        }}</For>
      </Show>
    </div>
  );
}
