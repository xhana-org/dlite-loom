import Code from "@lucide/solid/icons/code";
import Eye from "@lucide/solid/icons/eye";
import ImageIcon from "@lucide/solid/icons/image";
import { createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { SourcePreview } from "../../services/terminal";
import { CodePreview } from "./preview/CodePreview";
import { isMarkdown } from "./preview/markdownFile";
import { MarkdownView } from "./preview/MarkdownView";
import { ModelViewport } from "./preview/ModelViewport";
import { homeState, setHomeBackground } from "./state/bookmarks";
import * as css from "./SourcePreview.css";

export const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

function base64ToBlobUrl(b64: string, mime: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

const MARKDOWN_KEY = "loom.markdownSource";
/** This device last read Markdown files as their source. */
function markdownSource() {
  try { return localStorage.getItem(MARKDOWN_KEY) !== null; } catch { return false; }
}
function keepMarkdownSource(on: boolean) {
  try { if (on) localStorage.setItem(MARKDOWN_KEY, ""); else localStorage.removeItem(MARKDOWN_KEY); } catch { /* as shown until the file is opened again */ }
}

/** Lines text adds at an edge when scrolled near it. */
const STEP = 150;
/** How near an edge (px) the scroll gets before more lines come in. */
const EDGE = 240;

/** A file drawn by its kind. Text starts with 200 lines around the asked line, wrapped, and grows
 * toward whichever end is scrolled near. Markdown shows as it reads, with a button over it to its source and back;
 * one opened at a line starts at its source, where the line is. */
export function SourceView(props: { source: SourcePreview; onOpen: (target: string) => void }) {
  let body: HTMLDivElement | undefined;
  const file = props.source;
  const kind = file.kind ?? "text";
  const isText = kind === "text";
  const lines = isText ? file.text.split(/\r?\n/) : [];

  const start = Math.min(lines.length, file.line);
  const [range, setRange] = createSignal([Math.max(0, start - 101), Math.min(lines.length, start + 100)] as const);
  const [pdfUrl, setPdfUrl] = createSignal<string | null>(null);
  const markdown = isText && isMarkdown(file.path);
  const [reading, setReading] = createSignal(markdown && file.line <= 1 && !markdownSource());
  function toggleReading() {
    const next = !reading();
    setReading(() => next);
    keepMarkdownSource(!next);
    if (!next) requestAnimationFrame(center);
  }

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
        <Match when={reading()}>
          <MarkdownView path={file.path} text={file.text} onOpen={target => props.onOpen(target)} />
        </Match>
        <Match when={isText}>
          <CodePreview
            path={file.path}
            lines={lines}
            shown={range()}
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
      <Show when={markdown}>
        <button type="button" class={css.reading} aria-label={reading() ? "원문 보기" : "렌더링해서 보기"}
          data-tip={reading() ? "원문 보기" : "렌더링해서 보기"} onClick={toggleReading}>
          <Show when={reading()} fallback={<Eye aria-hidden="true" />}><Code aria-hidden="true" /></Show>
        </button>
      </Show>
      <Show when={kind === "image"}>
        <button
          type="button"
          class={css.reading}
          data-active={homeState().background === file.path ? "yes" : undefined}
          aria-label={homeState().background === file.path ? "홈 배경 해제" : "홈 배경으로 설정"}
          data-tip={homeState().background === file.path ? "홈 배경 해제" : "홈 배경으로 설정"}
          onClick={() => void setHomeBackground(homeState().background === file.path ? null : file.path)}
        >
          <ImageIcon aria-hidden="true" />
        </button>
      </Show>
    </div>
  );
}
