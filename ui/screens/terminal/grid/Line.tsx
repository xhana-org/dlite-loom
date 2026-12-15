import { createEffect, createMemo, For } from "solid-js";
import { terminalDefaultBackground } from "../../../shared/tokens/theme.css";
import type { Row, Run } from "../../../services/terminal";
import * as css from "./Line.css";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// On a fixed grid every character outside ASCII gets a box of its own cells: fallback fonts draw
// Hangul, box drawing and symbols at their own widths, which would pull the grid apart. The
// backend gives wide characters runs of their own, so a run is all two-cell or all one-cell.
function gridCells(run: Run) {
  if (!/[^\x20-\x7e]/.test(run.text)) return null;
  const cells = Array.from(graphemes.segment(run.text), s => s.segment);
  if (cells.length * 2 === run.width) return { cells, cls: css.wide };
  return cells.length === run.width ? { cells, cls: css.narrow } : null;
}

// `trim` drops the leading blanks too: a status row's indent only places it on the terminal grid.
export function Line(props: { row: Row; fixed: boolean; trim?: boolean }) {
  const visibleRuns = createMemo(() => {
    let runs = props.row.runs;
    if (props.fixed) return runs;
    let end = runs.length;
    while (end && !runs[end - 1]!.text.trimEnd()) end--;
    let start = 0;
    if (props.trim) while (start < end && !runs[start]!.text.trim()) start++;
    runs = runs.slice(start, end);
    if (props.trim && runs[0]) runs = [{ ...runs[0], text: runs[0].text.trimStart() }, ...runs.slice(1)];
    return runs;
  });
  return <For each={visibleRuns()} keyed={false}>{(run, i) => {
    const cells = createMemo(() => props.fixed ? gridCells(run()) : null);
    let runElement!: HTMLSpanElement;
    createEffect(() => [run(), props.fixed] as const, ([value, fixed]) => {
      runElement.style.setProperty("--run-fg", value.fg);
      runElement.style.setProperty("--run-bg", fixed && value.bg !== terminalDefaultBackground ? value.bg : "transparent");
      runElement.style.setProperty("--run-width", value.width + "ch");
    });
    return <span data-run={i} title={run().link ?? undefined} data-link={run().link ?? undefined}
      role={run().link ? "link" : undefined} tabindex={run().link ? 0 : undefined} class={css.run}
      data-fixed={props.fixed ? "yes" : undefined}
      data-bold={run().style & 1 ? "yes" : undefined}
      data-italic={run().style & 2 ? "yes" : undefined}
      data-dim={run().style & 8 ? "yes" : undefined}
      data-decoration={run().link || run().style & 4 ? "underline" : run().style & 16 ? "strike" : undefined}
      ref={runElement}>{cells()
        ? <For each={cells()!.cells} keyed={false}>{cell => <span class={cells()!.cls}>{cell()}</span>}</For>
        : !props.fixed && i === visibleRuns().length - 1 && (!props.row.wrap || run().text.endsWith("  "))
          ? run().text.trimEnd() : run().text}</span>;
  }}</For>;
}
