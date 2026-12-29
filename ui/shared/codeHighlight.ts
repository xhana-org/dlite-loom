import {
  createCssVariablesTheme,
  createHighlighterCore,
  type GrammarState,
  type HighlighterCore,
  type LanguageRegistration,
  type ThemedToken,
} from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { shikiColorToKind, type SyntaxKind, type SyntaxSpan } from "./syntaxKinds.ts";

export type { GrammarState, SyntaxKind, SyntaxSpan };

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

/** Converts Shiki line tokens into compact engine-neutral spans, dropping default-color tokens and merging adjacent peers. */
export function tokensToSpans(lines: readonly (readonly Pick<ThemedToken, "content" | "color">[])[]): SyntaxSpan[][] {
  return lines.map(tokens => {
    const spans: SyntaxSpan[] = [];
    let offset = 0;
    for (const token of tokens) {
      const len = token.content.length;
      const start = offset;
      const end = offset + len;
      offset = end;
      if (len === 0) continue;
      const kind = token.color ? shikiColorToKind[token.color] : undefined;
      if (!kind) continue;
      // Whitespace-only tokens need no foreground highlight unless continuing the same span (e.g. inside strings/comments).
      const prev = spans[spans.length - 1];
      if (prev && prev.kind === kind && prev.end === start) {
        prev.end = end;
      } else if (token.content.trim().length > 0) {
        spans.push({ start, end, kind });
      }
    }
    return spans;
  });
}

export async function highlightLines(text: string, pathOrLang: string): Promise<SyntaxSpan[][] | null> {
  return (await highlightPart(text, pathOrLang))?.spans ?? null;
}

/** Highlights one part of a file, going on from the grammar state the part above it ended in (none: from scratch),
 * and hands back the state this part ends in, for the part below. */
export async function highlightPart(text: string, pathOrLang: string, from?: GrammarState):
  Promise<{ spans: SyntaxSpan[][]; state: GrammarState | undefined } | null> {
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
    return { spans: tokensToSpans(result.tokens), state: result.grammarState };
  } catch {
    return null;
  }
}
