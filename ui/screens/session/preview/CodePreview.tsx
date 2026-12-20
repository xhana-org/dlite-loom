import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { highlightLines, type ThemedToken } from "../../../shared/codeHighlight";
import * as css from "./CodePreview.css";

export interface DiffLineItem {
  kind: " " | "+" | "-";
  text: string;
}

export function CodePreview(props: {
  /** File path or language id used to select Shiki grammar. */
  path: string;
  /** The whole file's lines (standard preview mode): highlighted once, whatever part is drawn. */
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
  const [tokens, setTokens] = createSignal<ThemedToken[][] | null>(null);
  const isDiff = () => props.diffLines !== undefined;
  // The text to highlight, as one string: a memo, so new line arrays with the same text never re-highlight.
  const source = createMemo(() => (isDiff() ? props.diffLines!.map(d => d.text) : (props.lines ?? [])).join("\n"));

  createEffect(() => [props.path, source()] as const, ([path, joined]) => {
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
                <span class={css.gutter} aria-hidden="true">{n}</span>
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
              <span class={css.gutter} data-change={line().kind} aria-hidden="true">{line().kind}</span>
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
