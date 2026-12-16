import Check from "@lucide/solid/icons/check";
import ChevronLeft from "@lucide/solid/icons/chevron-left";
import ChevronRight from "@lucide/solid/icons/chevron-right";
import Copy from "@lucide/solid/icons/copy";
import FileCode from "@lucide/solid/icons/file-code";
import ImageIcon from "@lucide/solid/icons/image";
import TextWrap from "@lucide/solid/icons/text-wrap";
import X from "@lucide/solid/icons/x";
import { createCssVariablesTheme, createHighlighterCore, type HighlighterCore, type LanguageRegistration, type ThemedToken } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { SourcePreview } from "../../services/terminal";
import { shouldReduceMotion } from "../../shared/state/settings";
import { animation } from "../../shared/tokens/theme.css";
import * as css from "./SourcePreview.css";

type LangLoader = () => Promise<{ default: LanguageRegistration[] }>;

const LANG_BY_EXT: Record<string, { id: string; load: LangLoader }> = {
  ts: { id: "typescript", load: () => import("shiki/langs/typescript.mjs") },
  mts: { id: "typescript", load: () => import("shiki/langs/typescript.mjs") },
  cts: { id: "typescript", load: () => import("shiki/langs/typescript.mjs") },
  tsx: { id: "tsx", load: () => import("shiki/langs/tsx.mjs") },
  js: { id: "javascript", load: () => import("shiki/langs/javascript.mjs") },
  mjs: { id: "javascript", load: () => import("shiki/langs/javascript.mjs") },
  cjs: { id: "javascript", load: () => import("shiki/langs/javascript.mjs") },
  jsx: { id: "jsx", load: () => import("shiki/langs/jsx.mjs") },
  rs: { id: "rust", load: () => import("shiki/langs/rust.mjs") },
  json: { id: "json", load: () => import("shiki/langs/json.mjs") },
  css: { id: "css", load: () => import("shiki/langs/css.mjs") },
  scss: { id: "scss", load: () => import("shiki/langs/scss.mjs") },
  html: { id: "html", load: () => import("shiki/langs/html.mjs") },
  htm: { id: "html", load: () => import("shiki/langs/html.mjs") },
  xml: { id: "xml", load: () => import("shiki/langs/xml.mjs") },
  svg: { id: "xml", load: () => import("shiki/langs/xml.mjs") },
  md: { id: "markdown", load: () => import("shiki/langs/markdown.mjs") },
  yaml: { id: "yaml", load: () => import("shiki/langs/yaml.mjs") },
  yml: { id: "yaml", load: () => import("shiki/langs/yaml.mjs") },
  toml: { id: "toml", load: () => import("shiki/langs/toml.mjs") },
  py: { id: "python", load: () => import("shiki/langs/python.mjs") },
  sh: { id: "shellscript", load: () => import("shiki/langs/shellscript.mjs") },
  bash: { id: "shellscript", load: () => import("shiki/langs/shellscript.mjs") },
  ps1: { id: "powershell", load: () => import("shiki/langs/powershell.mjs") },
  sql: { id: "sql", load: () => import("shiki/langs/sql.mjs") },
  c: { id: "c", load: () => import("shiki/langs/c.mjs") },
  h: { id: "c", load: () => import("shiki/langs/c.mjs") },
  cpp: { id: "cpp", load: () => import("shiki/langs/cpp.mjs") },
  hpp: { id: "cpp", load: () => import("shiki/langs/cpp.mjs") },
  go: { id: "go", load: () => import("shiki/langs/go.mjs") },
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>();

function getHighlighter() {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      langs: [],
      themes: [createCssVariablesTheme()],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterPromise;
}

function langForPath(path: string) {
  const ext = path.split(/[\\/]/).pop()?.split(".").pop()?.toLowerCase() ?? "";
  return LANG_BY_EXT[ext] ?? null;
}

const fileName = (path: string) => path.split(/[\\/]/).pop() || path;

export function SourceDialog(props: { source: SourcePreview; close: () => void }) {
  let dialog!: HTMLDialogElement;
  let body: HTMLDivElement | undefined;
  const file = props.source;
  const isImage = file.kind === "image";
  const lines = isImage ? [] : file.text.split(/\r?\n/);

  const [at, setAt] = createSignal(Math.min(lines.length, file.line));
  const [wrap, setWrap] = createSignal(true);
  const [copied, setCopied] = createSignal(false);
  const [tokens, setTokens] = createSignal<ThemedToken[][] | null>(null);

  const first = () => Math.max(0, at() - 101);
  const last = () => Math.min(lines.length, at() + 100);
  const visible = createMemo(() => lines.slice(first(), last()), { name: "SourceDialog.visible" });
  const lang = langForPath(file.path);

  createEffect(() => (!isImage && lang ? visible().join("\n") : null), slice => {
    if (!slice || !lang) return;
    let cancelled = false;
    void (async () => {
      try {
        const hl = await getHighlighter();
        if (!loadedLangs.has(lang.id)) {
          const mod = await lang.load();
          await hl.loadLanguage(mod.default);
          loadedLangs.add(lang.id);
        }
        if (cancelled) return;
        const result = hl.codeToTokens(slice, { lang: lang.id, theme: "css-variables" });
        if (!cancelled) setTokens(() => result.tokens);
      } catch {
        // Fall back silently to plain text when syntax highlighting fails.
      }
    })();
    return () => { cancelled = true; };
  });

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
    if (isImage) return;
    try {
      await navigator.clipboard.writeText(file.text);
      setCopied(() => true);
      setTimeout(() => setCopied(() => false), 1200);
    } catch {}
  }

  onSettled(() => {
    dialog.showModal();
    if (!isImage) center();
    if (!shouldReduceMotion()) {
      dialog.animate(
        [{ opacity: 0, transform: "translateY(-10px)" }, { opacity: 1, transform: "translateY(0)" }],
        { ...animation.enter },
      );
    }
    return () => dialog.close();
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
          <Show when={isImage} fallback={<FileCode />}><ImageIcon /></Show>
        </span>
        <div class={css.heading}>
          <strong class={css.title}>{fileName(file.path)}</strong>
          <span class={css.path} data-tip={file.path}>{file.path}</span>
        </div>
        <div class={css.actions}>
          <Show when={!isImage}>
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

      <Show
        when={!isImage}
        fallback={
          <div class={css.imageStage}>
            <img
              class={css.image}
              alt={fileName(file.path)}
              src={`data:${file.mime ?? "image/png"};base64,${file.text}`}
            />
          </div>
        }
      >
        <div ref={body} class={css.code} data-wrap={wrap() ? "yes" : "no"} tabindex={0}>
          <For each={visible()} keyed={false}>{(line, i) => {
            const n = () => first() + i + 1;
            const isCurrent = () => n() === file.line;
            const lineTokens = () => tokens()?.[i] ?? null;
            const chars = () => Array.from(line());
            const col = () => Math.min(chars().length, (file.column ?? 1) - 1);
            return (
              <div class={css.row} data-current={isCurrent() ? "yes" : "no"}>
                <span class={css.gutter} aria-hidden="true">{n()}</span>
                <span class={css.lineText}>
                  <Show
                    when={isCurrent() && file.column}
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
        </div>
      </Show>

      <footer class={css.footer}>
        <Show
          when={!isImage}
          fallback={
            <>
              <span>{file.mime ?? "image"}</span>
              <span class={css.position}>이미지 미리보기</span>
            </>
          }
        >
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
        </Show>
      </footer>
    </dialog>
  );
}
