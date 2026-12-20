import {
  createCssVariablesTheme,
  createHighlighterCore,
  type GrammarState,
  type HighlighterCore,
  type LanguageRegistration,
  type ThemedToken,
} from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

export type { GrammarState, ThemedToken };

type LangLoader = () => Promise<{ default: LanguageRegistration[] }>;

interface LangSpec {
  id: string;
  load: LangLoader;
}

const ts: LangSpec = { id: "typescript", load: () => import("shiki/langs/typescript.mjs") };
const tsx: LangSpec = { id: "tsx", load: () => import("shiki/langs/tsx.mjs") };
const js: LangSpec = { id: "javascript", load: () => import("shiki/langs/javascript.mjs") };
const jsx: LangSpec = { id: "jsx", load: () => import("shiki/langs/jsx.mjs") };
const rs: LangSpec = { id: "rust", load: () => import("shiki/langs/rust.mjs") };
const json: LangSpec = { id: "json", load: () => import("shiki/langs/json.mjs") };
const cssLang: LangSpec = { id: "css", load: () => import("shiki/langs/css.mjs") };
const scss: LangSpec = { id: "scss", load: () => import("shiki/langs/scss.mjs") };
const html: LangSpec = { id: "html", load: () => import("shiki/langs/html.mjs") };
const xml: LangSpec = { id: "xml", load: () => import("shiki/langs/xml.mjs") };
const md: LangSpec = { id: "markdown", load: () => import("shiki/langs/markdown.mjs") };
const yaml: LangSpec = { id: "yaml", load: () => import("shiki/langs/yaml.mjs") };
const toml: LangSpec = { id: "toml", load: () => import("shiki/langs/toml.mjs") };
const py: LangSpec = { id: "python", load: () => import("shiki/langs/python.mjs") };
const sh: LangSpec = { id: "shellscript", load: () => import("shiki/langs/shellscript.mjs") };
const ps1: LangSpec = { id: "powershell", load: () => import("shiki/langs/powershell.mjs") };
const sql: LangSpec = { id: "sql", load: () => import("shiki/langs/sql.mjs") };
const c: LangSpec = { id: "c", load: () => import("shiki/langs/c.mjs") };
const cpp: LangSpec = { id: "cpp", load: () => import("shiki/langs/cpp.mjs") };
const go: LangSpec = { id: "go", load: () => import("shiki/langs/go.mjs") };
const diff: LangSpec = { id: "diff", load: () => import("shiki/langs/diff.mjs") };

const LANG_BY_KEY: Record<string, LangSpec> = {
  ts, typescript: ts, mts: ts, cts: ts,
  tsx,
  js, javascript: js, mjs: js, cjs: js,
  jsx,
  rs, rust: rs,
  json, jsonc: json,
  css: cssLang,
  scss,
  html, htm: html,
  xml, svg: xml,
  md, markdown: md,
  yaml, yml: yaml,
  toml,
  py, python: py,
  sh, bash: sh, zsh: sh, shell: sh, shellscript: sh,
  ps1, powershell: ps1, pwsh: ps1,
  sql,
  c, h: c,
  cpp, cc: cpp, cxx: cpp, hpp: cpp, "c++": cpp,
  go, golang: go,
  diff, patch: diff,
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadedLangs = new Set<string>();
const loadingLangs = new Map<string, Promise<void>>();

function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      langs: [],
      themes: [createCssVariablesTheme()],
      engine: createJavaScriptRegexEngine(),
    });
  }
  return highlighterPromise;
}

export function resolveLang(pathOrLang: string): LangSpec | null {
  const trimmed = pathOrLang.trim().toLowerCase();
  if (!trimmed) return null;
  if (LANG_BY_KEY[trimmed]) return LANG_BY_KEY[trimmed]!;
  const file = trimmed.split(/[\\/]/).pop() ?? "";
  const dot = file.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = file.slice(dot + 1);
  return LANG_BY_KEY[ext] ?? null;
}

export async function highlightLines(text: string, pathOrLang: string): Promise<ThemedToken[][] | null> {
  return (await highlightPart(text, pathOrLang))?.tokens ?? null;
}

/** Highlights one part of a file, going on from the grammar state the part above it ended in (none: from scratch),
 * and hands back the state this part ends in, for the part below. */
export async function highlightPart(text: string, pathOrLang: string, from?: GrammarState):
  Promise<{ tokens: ThemedToken[][]; state: GrammarState | undefined } | null> {
  const spec = resolveLang(pathOrLang);
  if (!spec || !text) return null;
  try {
    const hl = await getHighlighter();
    if (!loadedLangs.has(spec.id)) {
      let pending = loadingLangs.get(spec.id);
      if (!pending) {
        pending = spec.load().then(async mod => {
          await hl.loadLanguage(mod.default);
          loadedLangs.add(spec.id);
        }).finally(() => {
          loadingLangs.delete(spec.id);
        });
        loadingLangs.set(spec.id, pending);
      }
      await pending;
    }
    const result = hl.codeToTokens(text, { lang: spec.id, theme: "css-variables", grammarState: from });
    return { tokens: result.tokens, state: result.grammarState };
  } catch {
    return null;
  }
}

/** Applies Shiki syntax token spans to fenced code blocks inside a rendered Markdown container. */
export async function highlightMarkdownCodeBlocks(root: HTMLElement, isCancelled: () => boolean) {
  const blocks = root.querySelectorAll<HTMLElement>("pre > code[class*='language-']");
  for (const el of blocks) {
    if (isCancelled()) return;
    const match = el.className.match(/language-([A-Za-z0-9_+-]+)/);
    const lang = match?.[1];
    if (!lang || !resolveLang(lang)) continue;
    const raw = el.textContent ?? "";
    if (!raw || raw.length > 100_000) continue;
    const lines = await highlightLines(raw, lang);
    if (!lines || isCancelled() || !el.isConnected) return;
    const frag = document.createDocumentFragment();
    lines.forEach((line, idx) => {
      if (idx > 0) frag.appendChild(document.createTextNode("\n"));
      for (const token of line) {
        const span = document.createElement("span");
        if (token.color) span.dataset.syntax = token.color;
        span.textContent = token.content;
        frag.appendChild(span);
      }
    });
    el.replaceChildren(frag);
  }
}
