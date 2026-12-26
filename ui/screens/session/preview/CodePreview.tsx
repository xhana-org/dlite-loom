import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { highlightLines, highlightPart, type GrammarState, type ThemedToken } from "../../../shared/codeHighlight";
import * as css from "./CodePreview.css";

export interface DiffLineItem {
  kind: " " | "+" | "-";
  text: string;
}

export function CodePreview(props: {
  /** File path or language id used to select Shiki grammar. */
  path: string;
  /** The whole file's lines (standard preview mode); only the part drawn is highlighted, each line once. */
  lines?: string[];
  /** The 0-based [start, end) of `lines` drawn; all of them when absent. */
  shown?: readonly [number, number];
  /** Diff lines (inline diff mode for chat tool calls). */
  diffLines?: DiffLineItem[];
  currentLine?: number;
  currentColumn?: number | null;
  wrap?: boolean;
  compact?: boolean;
  onRef?: (el: HTMLDivElement) => void;
}) {
  /** Tokens by line: by diff line in diff mode, by the file's own line number otherwise. */
  const [tokens, setTokens] = createSignal<readonly (ThemedToken[] | undefined)[] | null>(null);
  const isDiff = () => props.diffLines !== undefined;
  // Diff mode: the diff's text as one string, a memo, so new line arrays with the same text never re-highlight.
  const diffSource = createMemo(() => isDiff() ? props.diffLines!.map(d => d.text).join("\n") : null);

  createEffect(() => [props.path, diffSource()] as const, ([path, joined]) => {
    if (joined === null) return;
    if (!joined) {
      setTokens(() => null);
      return;
    }
    let cancelled = false;
    void highlightLines(joined, path).then(result => {
      if (!cancelled) setTokens(() => result);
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
        setTokens(() => null);
      }
      const place = (at: number, part: ThemedToken[][]) =>
        setTokens(current => { const next = [...current ?? []]; part.forEach((line, k) => { next[at + k] = line; }); return next; });
      if (want.end > done.end) {
        const at = done.end;
        const part = await highlightPart(want.lines.slice(at, want.end).join("\n"), want.path, done.below);
        if (!part || want.lines !== done.lines) return;
        done.end = want.end;
        done.below = part.state;
        place(at, part.tokens);
      }
      if (want.start < done.start) {
        const at = want.start;
        const part = await highlightPart(want.lines.slice(at, done.start).join("\n"), want.path);
        if (!part || want.lines !== done.lines) return;
        done.start = at;
        place(at, part.tokens);
      }
    });
  });

  const wrap = () => props.wrap ?? true;
  const rows = createMemo(() => {
    const [start, end] = props.shown ?? [0, props.lines?.length ?? 0];
    return Array.from({ length: Math.max(0, end - start) }, (_, k) => start + k);
  });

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
          <For each={rows()}>{i => {
            // Keyed by line number: lines the view grows by come in as new rows, the rest stay as they are.
            const line = () => props.lines![i] ?? "";
            const n = i + 1;
            const isCurrent = () => props.currentLine != null && n === props.currentLine;
            const lineTokens = () => tokens()?.[i] ?? null;
            const chars = () => Array.from(line());
            const col = () => Math.min(chars().length, (props.currentColumn ?? 1) - 1);
            return (
              <div class={css.row} data-current={isCurrent() ? "yes" : "no"}>
                <span class={css.gutter} data-mark={n} aria-hidden="true" />
                <span class={css.lineText}>
                  <Show
                    when={isCurrent() && props.currentColumn}
                    fallback={
                      <Show when={lineTokens()} fallback={line() || " "}>{toks =>
                        <For each={toks()} keyed={false}>{t =>
                          <span data-syntax={t().color}>{t().content}</span>}
                        </For>}
                      </Show>
                    }
                  >
                    {chars().slice(0, col()).join("")}<mark>{chars()[col()] ?? " "}</mark>{chars().slice(col() + 1).join("")}
                  </Show>
                </span>
              </div>
            );
          }}</For>
        }
      >
        <For each={props.diffLines ?? []} keyed={false}>{(line, i) => {
          const lineTokens = () => tokens()?.[i] ?? null;
          return (
            <div class={css.row} data-diff="yes" data-change={line().kind}>
              <span class={css.gutter} data-mark={line().kind} data-change={line().kind} aria-hidden="true" />
              <span class={css.lineText}>
                <Show when={lineTokens()} fallback={line().text || " "}>{toks =>
                  <For each={toks()} keyed={false}>{t =>
                    <span data-syntax={t().color}>{t().content}</span>}
                  </For>}
                </Show>
              </span>
            </div>
          );
        }}</For>
      </Show>
    </div>
  );
}
