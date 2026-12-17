import { createMemo, createSignal, For, Match, onSettled, Switch } from "solid-js";
import type { SourcePreview } from "../../services/terminal";
import { CodePreview } from "./preview/CodePreview";
import { ModelViewport } from "./preview/ModelViewport";
import * as css from "./SourcePreview.css";

export const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

function base64ToBlobUrl(b64: string, mime: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

/** Lines text adds at an edge when scrolled near it. */
const STEP = 150;
/** How near an edge (px) the scroll gets before more lines come in. */
const EDGE = 240;

/** A file drawn by its kind. Text starts with 200 lines around the asked line, wrapped, and grows
 * toward whichever end is scrolled near. */
export function SourceView(props: { source: SourcePreview }) {
  let body: HTMLDivElement | undefined;
  const file = props.source;
  const kind = file.kind ?? "text";
  const isText = kind === "text";
  const lines = isText ? file.text.split(/\r?\n/) : [];

  const start = Math.min(lines.length, file.line);
  const [range, setRange] = createSignal([Math.max(0, start - 101), Math.min(lines.length, start + 100)] as const);
  const [pdfUrl, setPdfUrl] = createSignal<string | null>(null);

  const first = () => range()[0];
  const last = () => range()[1];
  const visible = createMemo(() => lines.slice(first(), last()), { name: "SourceView.visible" });

  function center() {
    if (!body) return;
    const current = body.querySelector<HTMLElement>("[data-current=yes]");
    if (!current) return;
    const pane = body.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    body.scrollTop += row.top - pane.top - (pane.height - row.height) / 2;
  }

  function grow() {
    if (!body) return;
    const pane = body;
    const [a, b] = range();
    if (b < lines.length && pane.scrollTop + pane.clientHeight > pane.scrollHeight - EDGE) {
      setRange(() => [a, Math.min(lines.length, b + STEP)] as const);
    } else if (a > 0 && pane.scrollTop < EDGE) {
      // Lines added above push the view down; keep what was on screen in place.
      const before = pane.scrollHeight;
      setRange(() => [Math.max(0, a - STEP), b] as const);
      requestAnimationFrame(() => { pane.scrollTop += pane.scrollHeight - before; });
    }
  }

  onSettled(() => {
    let createdUrl: string | null = null;
    if (kind === "pdf") {
      createdUrl = base64ToBlobUrl(file.text, file.mime ?? "application/pdf");
      setPdfUrl(() => createdUrl);
    }
    // After layout: only a shown pane has rows to measure.
    if (isText) requestAnimationFrame(center);
    return () => { if (createdUrl) URL.revokeObjectURL(createdUrl); };
  });

  return (
    <div class={css.frame}>
      <Switch>
        <Match when={kind === "image"}>
          <div class={css.imageStage}>
            <img
              class={css.image}
              alt={fileName(file.path)}
              src={`data:${file.mime ?? "image/png"};base64,${file.text}`}
            />
          </div>
        </Match>
        <Match when={kind === "model"}>
          <ModelViewport base64={file.text} />
        </Match>
        <Match when={kind === "spreadsheet" && file.sheet}>{sheet =>
          <div class={css.sheetWrap}>
            <table class={css.sheetTable}>
              <tbody>
                <For each={sheet().rows}>{row =>
                  <tr>
                    <For each={row}>{cell => <td>{cell}</td>}</For>
                  </tr>}
                </For>
              </tbody>
            </table>
          </div>}
        </Match>
        <Match when={kind === "pdf" && pdfUrl()}>{url =>
          <iframe class={css.pdfFrame} src={url()} title={fileName(file.path)} />}
        </Match>
        <Match when={isText}>
          <CodePreview
            path={file.path}
            lines={visible()}
            firstLine={first()}
            currentLine={file.line}
            currentColumn={file.column}
            wrap
            onRef={el => {
              body = el;
              el.addEventListener("scroll", grow, { passive: true });
            }}
          />
        </Match>
      </Switch>

    </div>
  );
}
