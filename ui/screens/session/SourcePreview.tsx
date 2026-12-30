import Code from "@lucide/solid/icons/code";
import Eye from "@lucide/solid/icons/eye";
import FileDiff from "@lucide/solid/icons/file-diff";
import FileX from "@lucide/solid/icons/file-x";
import ImageIcon from "@lucide/solid/icons/image";
import { createEffect, createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { GitPatch } from "../../services/git";
import { can } from "../../services/host";
import type { SourcePreview } from "../../services/terminal";
import { Diff } from "../../shared/components/Diff";
import { gitChangeForFile, gitOverviews } from "../../shared/state/gitOverviews";
import { CodePreview } from "./preview/CodePreview";
import { isMarkdown } from "./preview/markdownFile";
import { MarkdownView } from "./preview/MarkdownView";
import { ModelViewport } from "./preview/ModelViewport";
import { TextEditor } from "./preview/TextEditor";
import { homeState, setHomeBackground } from "./state/bookmarks";
import {
  fileDocument,
  loadFilePatch,
  loadFileSource,
  resolveFileMode,
  seedFileSource,
  setFileViewMode,
} from "./state/fileDocument";
import * as css from "./SourcePreview.css";

export const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

export const FILE_ERROR_REASON: Record<string, string> = {
  binary: "이 형식은 미리 볼 수 없습니다.",
  large: "파일이 너무 커서 미리 볼 수 없습니다.",
  path: "파일을 찾거나 읽을 수 없습니다.",
  reading: "파일을 읽는 중…",
  DENIED: "이 기기에는 파일을 열 권한이 없습니다.",
};

function base64ToBlobUrl(b64: string, mime: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

const MARKDOWN_KEY = "loom.markdownSource";
function markdownSource() {
  try { return localStorage.getItem(MARKDOWN_KEY) !== null; } catch { return false; }
}
function keepMarkdownSource(on: boolean) {
  try { if (on) localStorage.setItem(MARKDOWN_KEY, ""); else localStorage.removeItem(MARKDOWN_KEY); } catch {}
}

/** Lines text adds at an edge when scrolled near it. */
const STEP = 150;
/** How near an edge (px) the scroll gets before more lines come in. */
const EDGE = 240;

/** Renders a loaded SourcePreview by its kind (text, markdown, image, 3D model, spreadsheet, PDF). */
function SourceContent(props: {
  source: SourcePreview;
  patch: GitPatch | null;
  hasGitChange: boolean;
  onShowDiff: () => void;
  onOpen: (target: string) => void;
  /** Shows a place code navigation found, remembering where it was asked from; without it the place is opened. */
  onJump?: (file: string, line: number, here: number) => void;
  onBack?: () => void;
}) {
  let body: HTMLDivElement | undefined;
  const file = props.source;
  const kind = file.kind ?? "text";
  const isText = kind === "text";
  const [text, setText] = createSignal(file.text);
  const lines = createMemo(() => isText ? text().split(/\r?\n/) : [], { name: "SourceContent.lines" });

  const start = Math.min(lines().length, file.line);
  const [range, setRange] = createSignal([Math.max(0, start - 101), Math.min(lines().length, start + 100)] as const);
  const shown = createMemo(() => { const [a, b] = range(), n = lines().length; return [Math.min(a, n), Math.min(b, n)] as const; },
    { name: "SourceContent.shown" });
  const [pdfUrl, setPdfUrl] = createSignal<string | null>(null);
  const markdown = isText && isMarkdown(file.path);
  const [reading, setReading] = createSignal(markdown && file.line <= 1 && !markdownSource());
  /** Text is edited where it is shown, unless this device may not or the host would not write it back as read. */
  const editable = () => isText && file.revision !== undefined && can("manage");

  /** Kept on the loaded source as well, so this file opened again here shows and edits from what was saved. */
  function saved(next: string, revision: string) {
    file.text = next;
    file.revision = revision;
    setText(() => next);
  }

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
    const [a, b] = shown(), total = lines().length;
    if (b < total && pane.scrollTop + pane.clientHeight > pane.scrollHeight - EDGE) {
      setRange(() => [a, Math.min(total, b + STEP)] as const);
    } else if (a > 0 && pane.scrollTop < EDGE) {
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
    if (isText) requestAnimationFrame(center);
    return () => { if (createdUrl) URL.revokeObjectURL(createdUrl); };
  });

  return <>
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
        <MarkdownView path={file.path} text={text()} onOpen={target => props.onOpen(target)} />
      </Match>
      <Match when={editable()}>
        <TextEditor path={file.path} text={text()} revision={file.revision!} line={file.line} onSaved={saved}
          onJump={props.onJump ?? ((target, line) => props.onOpen(`${target}:${line + 1}`))} onBack={props.onBack} />
      </Match>
      <Match when={isText}>
        <CodePreview
          path={file.path}
          lines={lines()}
          shown={shown()}
          patch={props.patch}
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
    <Show when={props.hasGitChange || markdown || kind === "image"}>
      <div class={css.floatingTools}>
        <Show when={props.hasGitChange}>
          <button type="button" class={css.reading} aria-label="변경 부분만 보기" data-tip="변경 부분만 보기" onClick={props.onShowDiff}>
            <FileDiff aria-hidden="true" />
          </button>
        </Show>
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
    </Show>
  </>;
}

/**
 * Unified file document viewer shared by preview tabs, pinned panes, and the chat file overlay.
 * Automatically renders Git Diff for staged/unstaged files (unless opened at a specific line)
 * and lets the user toggle between Diff and Source view.
 */
export function SourceView(props: {
  path: string;
  initialSource?: SourcePreview;
  onOpen: (target: string) => void;
  /** Shows a place code navigation found, remembering where it was asked from; without it the place is opened. */
  onJump?: (file: string, line: number, here: number) => void;
  onBack?: () => void;
}) {
  createEffect(() => props.initialSource, initial => {
    if (initial) seedFileSource(initial);
  });

  const doc = createMemo(() => fileDocument(props.path), { name: "SourceView.doc" });
  const gitChange = createMemo(() => gitChangeForFile(gitOverviews(), props.path), { name: "SourceView.gitChange" });
  const mode = createMemo(() => resolveFileMode(doc(), !!gitChange()), { name: "SourceView.mode" });

  createEffect(
    () => ({ path: props.path, mode: mode(), hasChange: !!gitChange() }),
    ({ path, mode, hasChange }) => {
      if (hasChange) void loadFilePatch(path);
      if (mode === "source") void loadFileSource(path);
    },
  );

  return (
    <div class={css.frame}>
      <Show
        when={mode() === "diff"}
        fallback={
          <Switch>
            <Match when={doc().source} keyed>{source =>
              <SourceContent
                source={source}
                patch={gitChange() ? doc().patch : null}
                hasGitChange={!!gitChange()}
                onShowDiff={() => setFileViewMode(props.path, "diff")}
                onOpen={props.onOpen}
                onJump={props.onJump}
                onBack={props.onBack}
              />}
            </Match>
            <Match when={doc().loadingSource}>
              <div class={css.blank}>파일을 읽는 중…</div>
            </Match>
            <Match when={doc().sourceError}>{err =>
              <div class={css.blank}>
                <FileX class={css.noneIcon} aria-hidden="true" />
                <strong>{fileName(props.path)}</strong>
                <span>{FILE_ERROR_REASON[err()] ?? "파일을 읽을 수 없습니다."}</span>
              </div>}
            </Match>
          </Switch>
        }
      >
        <Show
          when={doc().patch && doc().patchRelPath ? { patch: doc().patch!, relPath: doc().patchRelPath! } : null}
          fallback={<div class={css.blank}>파일을 읽는 중…</div>}
        >
          {diff => (
            <div class={css.diffBody} data-text-region="">
              <Diff patch={diff().patch} path={diff().relPath} />
            </div>
          )}
        </Show>
        <div class={css.floatingTools}>
          <button type="button" class={css.reading} aria-label="전체 코드 보기" data-tip="전체 코드 보기"
            onClick={() => setFileViewMode(props.path, "source")}>
            <Code aria-hidden="true" />
          </button>
        </div>
      </Show>
    </div>
  );
}
