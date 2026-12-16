import Box from "@lucide/solid/icons/box";
import Check from "@lucide/solid/icons/check";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import Copy from "@lucide/solid/icons/copy";
import FileCode from "@lucide/solid/icons/file-code";
import FileText from "@lucide/solid/icons/file-text";
import ImageIcon from "@lucide/solid/icons/image";
import TableIcon from "@lucide/solid/icons/table";
import TextWrap from "@lucide/solid/icons/text-wrap";
import X from "@lucide/solid/icons/x";
import { createMemo, createSignal, For, Match, onSettled, Show, Switch } from "solid-js";
import type { SourcePreview } from "../../services/terminal";
import { shouldReduceMotion } from "../../shared/state/settings";
import { animation } from "../../shared/tokens/theme.css";
import { CodePreview } from "./preview/CodePreview";
import { ModelViewport } from "./preview/ModelViewport";
import * as css from "./SourcePreview.css";

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

function base64ToBlobUrl(b64: string, mime: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

export function SourceDialog(props: { source: SourcePreview; close: () => void }) {
  let dialog!: HTMLDialogElement;
  let body: HTMLDivElement | undefined;
  const file = props.source;
  const kind = file.kind ?? "text";
  const isText = kind === "text";
  const lines = isText ? file.text.split(/\r?\n/) : [];

  const [at, setAt] = createSignal(Math.min(lines.length, file.line));
  const [wrap, setWrap] = createSignal(true);
  const [copied, setCopied] = createSignal(false);
  const [triangles, setTriangles] = createSignal(0);
  const [pdfUrl, setPdfUrl] = createSignal<string | null>(null);

  const first = () => Math.max(0, at() - 101);
  const last = () => Math.min(lines.length, at() + 100);
  const visible = createMemo(() => lines.slice(first(), last()), { name: "SourceDialog.visible" });

  function center() {
    if (!body) return;
    const current = body.querySelector<HTMLElement>("[data-current=yes]");
    if (!current) return;
    const pane = body.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    body.scrollTop += row.top - pane.top - (pane.height - row.height) / 2;
    if (!wrap()) {
      const mark = current.querySelector("mark")?.getBoundingClientRect();
      if (mark) body.scrollLeft += mark.left - pane.left - pane.width / 2;
    }
  }

  function move(delta: number) {
    setAt(n => Math.max(1, Math.min(lines.length, n + delta)));
    requestAnimationFrame(center);
  }

  async function copyAll() {
    if (!isText) return;
    try {
      await navigator.clipboard.writeText(file.text);
      setCopied(() => true);
      setTimeout(() => setCopied(() => false), 1200);
    } catch {}
  }

  onSettled(() => {
    let createdUrl: string | null = null;
    if (kind === "pdf") {
      createdUrl = base64ToBlobUrl(file.text, file.mime ?? "application/pdf");
      setPdfUrl(() => createdUrl);
    }
    dialog.showModal();
    if (isText) center();
    if (!shouldReduceMotion()) {
      dialog.animate(
        [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "translateY(0)" }],
        { ...animation.enter },
      );
    }
    return () => {
      dialog.close();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  });

  return (
    <dialog
      class={css.dialog}
      ref={dialog}
      aria-label="파일 미리보기"
      onClick={e => { if (e.target === dialog) props.close(); }}
      onCancel={e => { e.preventDefault(); props.close(); }}
    >
      <header class={css.header}>
        <span class={css.badge} aria-hidden="true">
          <Switch fallback={<FileCode />}>
            <Match when={kind === "image"}><ImageIcon /></Match>
            <Match when={kind === "model"}><Box /></Match>
            <Match when={kind === "spreadsheet"}><TableIcon /></Match>
            <Match when={kind === "pdf"}><FileText /></Match>
          </Switch>
        </span>
        <div class={css.heading}>
          <strong class={css.title}>{fileName(file.path)}</strong>
          <span class={css.path} data-tip={file.path}>{file.path}</span>
        </div>
        <div class={css.actions}>
          <Show when={isText}>
            <button
              type="button"
              class={css.actionButton}
              aria-label="줄바꿈"
              aria-pressed={wrap() ? "true" : "false"}
              data-tip={wrap() ? "줄바꿈 켜짐" : "줄바꿈 꺼짐 (가로 스크롤)"}
              onClick={() => setWrap(v => !v)}
            >
              <TextWrap aria-hidden="true" />
            </button>
            <button
              type="button"
              class={css.actionButton}
              aria-label="파일 내용 복사"
              data-tip={copied() ? "복사됨" : "내용 복사"}
              onClick={() => void copyAll()}
            >
              <Show when={copied()} fallback={<Copy aria-hidden="true" />}><Check aria-hidden="true" /></Show>
            </button>
          </Show>
          <button type="button" class={css.actionButton} aria-label="미리보기 닫기" data-tip="닫기" onClick={props.close}>
            <X aria-hidden="true" />
          </button>
        </div>
      </header>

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
          <ModelViewport base64={file.text} onTriangles={n => setTriangles(() => n)} />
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
            wrap={wrap()}
            onRef={el => { body = el; }}
          />
        </Match>
      </Switch>

      <footer class={css.footer}>
        <Switch>
          <Match when={kind === "image"}>
            <span>{file.mime ?? "image"}</span>
            <span class={css.position}>이미지 미리보기</span>
          </Match>
          <Match when={kind === "model"}>
            <span>{triangles() > 0 ? `삼각형 ${triangles().toLocaleString("ko-KR")}개` : "3D 메시"}</span>
            <span class={css.position}>드래그 회전 · 휠/핀치 확대</span>
          </Match>
          <Match when={kind === "spreadsheet" && file.sheet}>{sheet =>
            <>
              <Show when={sheet().sheetName}>
                <span>
                  {sheet().sheetName}
                  <Show when={sheet().sheetNames.length > 1}> 외 {sheet().sheetNames.length - 1}개 시트</Show>
                </span>
              </Show>
              <Show when={sheet().truncated}><span>앞부분만 표시</span></Show>
              <span class={css.position}>{sheet().rows.length}행</span>
            </>}
          </Match>
          <Match when={kind === "pdf"}>
            <span>PDF 문서</span>
            <span class={css.position}>문서 미리보기</span>
          </Match>
          <Match when={isText}>
            <button type="button" class={css.navButton} disabled={first() === 0} onClick={() => move(-150)}>
              <ChevronLeft aria-hidden="true" />이전
            </button>
            <button type="button" class={css.navButton} disabled={last() >= lines.length} onClick={() => move(150)}>
              다음<ChevronRight aria-hidden="true" />
            </button>
            <span>{first() + 1}–{last()} / {lines.length}줄</span>
            <span class={css.position}>
              {file.line > lines.length ? "지정한 줄이 없습니다" : file.line + "행" + (file.column ? " " + file.column + "열" : "")}
            </span>
          </Match>
        </Switch>
      </footer>
    </dialog>
  );
}
