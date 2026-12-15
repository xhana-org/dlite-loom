import Copy from "@lucide/solid/icons/copy";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";
import { terminalDefaultBackground } from "../../../shared/tokens/theme.css";
import type { Block, Call, Row } from "../../../services/terminal";
import { FitSheet } from "../grid/FitSheet";
import { Line } from "../grid/Line";
import { needsGrid, proseContinuations, tableCells } from "../grid/prose";
import * as css from "./Message.css";

/** An entry keeps its id when it moves into history. Calls belong to its submission. */
export function Message(props: {
  block: Block;
  rows: Row[];
  columns: number;
  id: string;
  calls?: Call[];
  releaseFold: (details: HTMLDetailsElement) => void;
}) {
  function Fold() {
    let details!: HTMLDetailsElement;
    onSettled(() => () => props.releaseFold(details));
    return <details ref={details}>
      <summary>{lines(props.block.start, props.block.heading_end, false)}</summary>
      <div class={css.children}>{lines(props.block.heading_end, props.block.end, false)}</div>
    </details>;
  }
  const kind = () => props.block.kind;
  const continuations = createMemo(() => kind() === "flow"
    ? proseContinuations(props.rows, props.block.start, props.block.end, props.columns) : new Set<number>());
  const fixed = () => kind() === "choice" || kind() === "surface" || kind() === "fixed";
  const canFold = () => kind() === "stack" && props.block.heading_end < props.block.end;
  // Aligned rows (tables, box drawing) keep the terminal grid inside the prose.
  // A soft wrap joins rows only when the text ran to the edge, not when a TUI padded it.
  const joined = (row: Row) => row.wrap && !row.runs.map(r => r.text).join("").endsWith("  ");
  const copyable = () => kind() !== "input" && kind() !== "choice" && kind() !== "status" && kind() !== "progress";
  const [copied, setCopied] = createSignal(false);

  // Copy the block's text with soft wraps joined, as the agent meant it.
  async function copyText() {
    const rows = props.rows.slice(props.block.start, props.block.end);
    const text = rows.map(row => {
      const line = row.runs.map(r => r.text).join("");
      return joined(row) ? line : line.trimEnd() + "\n";
    }).join("").trimEnd();
    try {
      await navigator.clipboard.writeText(text);
      setCopied(() => true);
      setTimeout(() => setCopied(() => false), 1200);
    } catch {}
  }

  function gridRow(index: number, row: Row, cls: string) {
    return <span data-source-row={index} class={cls}><Line row={row} fixed /></span>;
  }

  // Ignore default padding when fitting a drawing to the pane.
  function trimmed(row: Row): Row {
    const runs = row.runs.slice();
    while (runs.length) {
      const run = runs[runs.length - 1]!;
      if (run.bg !== terminalDefaultBackground) break;
      const text = run.text.trimEnd();
      if (text) {
        runs[runs.length - 1] = { ...run, text, width: run.width - (run.text.length - text.length) };
        break;
      }
      runs.pop();
    }
    return { ...row, runs };
  }

  function Grid(range: { start: number; end: number; raw?: boolean }) {
    const rows = createMemo(() => props.rows.slice(range.start, range.end));
    const table = createMemo(() => range.raw ? null : tableCells(rows()));
    const original = () => rows().map(row => row.runs.map(r => r.text).join("").trimEnd()).join("\n");
    return <div class={css.grid}>
      <Show when={table()} fallback={
        <FitSheet fit original={original}>
          <For each={rows()} keyed={false}>{(row, i) => gridRow(range.start + i, trimmed(row()), css.aligned)}</For>
        </FitSheet>
      }>{cells =>
        <table class={css.compactTable}><tbody>
          <For each={cells()} keyed={false}>{fields =>
            <tr><For each={fields()} keyed={false}>{field => <td>{field()}</td>}</For></tr>}
          </For>
        </tbody></table>}
      </Show>
    </div>;
  }

  // Keep a diagram together so all its rows use the same scale.
  function segments(start: number, end: number) {
    const out: { start: number; end: number; grid: boolean }[] = [];
    // What the user typed is a message, not a table, even with spaces lined up in it.
    const aligned = (j: number) => kind() !== "input" && kind() !== "status" && needsGrid(props.rows[j]!);
    for (let j = start; j < end; j++) {
      const last = out[out.length - 1], grid = aligned(j);
      if (last && last.grid && grid) last.end = j + 1;
      else out.push({ start: j, end: j + 1, grid });
    }
    return out;
  }

  function lines(start: number, end: number, mono: boolean) {
    if (mono) return <Grid start={start} end={end} raw />;
    return <For each={segments(start, end)} keyed={false}>{segment =>
      <Show when={segment().grid} fallback={
        <span data-source-row={segment().start} class={props.rows[segment().start]!.aligned
          ? css.wrappedDetail : continuations().has(segment().start) ? css.continuation : undefined}>
          <Line row={props.rows[segment().start]!} fixed={false} trim={kind() === "status"} />
          <Show when={!joined(props.rows[segment().start]!) && !continuations().has(segment().start + 1) && segment().start + 1 < end}><br /></Show>
        </span>}>
        <Grid start={segment().start} end={segment().end} />
      </Show>}
    </For>;
  }

  return <article class={css.message} data-kind={kind()} data-entry={props.id} data-owner={props.block.owner ?? undefined}>
    <Show when={kind() !== "gap"}>
      <Show when={copyable()}>
        <button class={css.copy} data-tip="이 출력 복사" onClick={copyText}><Copy /> {copied() ? "복사됨" : "복사"}</button>
      </Show>
      <Show when={canFold()} fallback={
        <div class={css.content}>{props.block.submission ?? lines(props.block.start, props.block.end, fixed())}</div>
      }>
        <Fold />
      </Show>
      <Show when={props.block.percent !== null}>
        <progress max={100} value={props.block.percent ?? 0} aria-label="출력에 표시된 진행률" />
      </Show>
      <Show when={kind() === "note" && props.calls}>{calls =>
        <ol class={css.calls} data-calls aria-label="이 턴에서 읽고 실행한 것">
          <For each={calls()} keyed={false}>{call =>
            <li class={css.call}>
              <span class={css.callName}>{call().name}</span>
              <pre class={css.callText}>{call().detail}</pre>
              <Show when={call().output}>{output =>
                <details><summary>결과</summary><pre class={css.callText}>{output()}</pre></details>}
              </Show>
            </li>}
          </For>
        </ol>}
      </Show>
    </Show>
  </article>;
}
