import MarkdownIt from "markdown-it";
import { mathSyntax } from "./mathSyntax.ts";

export type LinkKind = "url" | "path";

export interface DetectedLink {
  kind: LinkKind;
  target: string;
}

const POSITION_SUFFIX = String.raw`(?::\d+(?::\d+)?|#L\d+(?:C\d+)?(?:-L?\d+)?|\(\d+(?:,\d+)?\))`;
const URL_EXACT = /^https?:\/\/[^\s<>"'`]+$/i;
const URI_PATH_EXACT = /^(?:file:\/\/|vscode:\/\/file\/)[^\s<>"'`]+$/i;
const WIN_ABS_EXACT = new RegExp(`^\\/*[A-Za-z]:[\\\\/][^\\s<>"'\`]+$`);
const HOME_PATH_EXACT = /^~[\\/][^\s<>"'`]+$/;
const REL_DOT_EXACT = new RegExp(`^\\.\\.?[\\\\/][^\\s<>"'\`]+$`);
const SEG_EXT_PATH_EXACT = new RegExp(
  `^(?:\\/)?(?:[A-Za-z0-9._+-]+[\\\\/])+[A-Za-z0-9._@-]+\\.[A-Za-z][A-Za-z0-9]{0,11}(?:${POSITION_SUFFIX})?$`
);
const SEG_POS_PATH_EXACT = new RegExp(
  `^(?:\\/)?(?:[A-Za-z0-9._+-]+[\\\\/])+[A-Za-z0-9._@-]+${POSITION_SUFFIX}$`
);

/** Detects whether a standalone string (e.g. inline code) is a clickable URL or local file path. */
export function detectLinkTarget(raw: string): DetectedLink | null {
  const target = raw.trim();
  if (!target || target.length > 512) return null;
  if (!target.includes("/") && !target.includes("\\")) return null;
  if (/\s/.test(target)) return null;
  if (URL_EXACT.test(target)) return { kind: "url", target };
  if (
    URI_PATH_EXACT.test(target) ||
    WIN_ABS_EXACT.test(target) ||
    HOME_PATH_EXACT.test(target) ||
    REL_DOT_EXACT.test(target) ||
    SEG_EXT_PATH_EXACT.test(target) ||
    SEG_POS_PATH_EXACT.test(target)
  ) {
    return { kind: "path", target };
  }
  return null;
}

// Matches local paths inside plain prose text (URLs are already handled by markdown-it's linkify).
const PATH_CHAR = String.raw`[^\s<>"'\`)\]}]`;
const PATH_IN_TEXT = new RegExp(
  [
    String.raw`(?:file:\/\/|vscode:\/\/file\/)${PATH_CHAR}+(?:${POSITION_SUFFIX})?`,
    String.raw`\/+[A-Za-z]:[\\/]${PATH_CHAR}+(?:${POSITION_SUFFIX})?`,
    String.raw`[A-Za-z]:[\\/]${PATH_CHAR}+(?:${POSITION_SUFFIX})?`,
    String.raw`~[\\/]${PATH_CHAR}+(?:${POSITION_SUFFIX})?`,
    String.raw`\.\.?[\\/]${PATH_CHAR}+(?:${POSITION_SUFFIX})?`,
    String.raw`(?:[A-Za-z0-9._+-]+[\\/])+[A-Za-z0-9._@-]+\.[A-Za-z][A-Za-z0-9]{0,11}(?:${POSITION_SUFFIX})?`,
  ].join("|"),
  "g"
);

const TRAILING_PUNCT = /[.,;:'"!?)\]}]+$/;
const LINE_PAREN = /\(\d+(?:,\d+)?\)$/;

function trimTrailingPunctuation(raw: string): string {
  let value = raw;
  while (value.length > 0) {
    if (LINE_PAREN.test(value)) break;
    const match = value.match(TRAILING_PUNCT);
    if (!match) break;
    value = value.slice(0, -match[0].length);
  }
  return value;
}

function hasValidBoundaryBefore(text: string, index: number): boolean {
  if (index === 0) return true;
  const prev = text[index - 1]!;
  return !/[A-Za-z0-9_@:/\\]/.test(prev);
}

// Agent replies are Markdown. Raw HTML in them is shown as text, never run; links open outside
// the app (the feed hands `data-link` to the host, which opens only what the conversation holds).
const md = new MarkdownIt({ html: false, linkify: true }).use(mathSyntax);
const defaultValidateLink = md.validateLink;
md.validateLink = (url: string) => defaultValidateLink(url) || URI_PATH_EXACT.test(url.trim());
type Token = ReturnType<typeof md.parse>[number];

md.core.ruler.after("linkify", "linkify_paths", state => {
  for (const block of state.tokens) {
    if (block.type !== "inline" || !block.children?.length) continue;
    let linkDepth = 0;
    const next: Token[] = [];
    for (const token of block.children) {
      if (token.type === "link_open") {
        linkDepth++;
        next.push(token);
        continue;
      }
      if (token.type === "link_close") {
        linkDepth = Math.max(0, linkDepth - 1);
        next.push(token);
        continue;
      }
      if (linkDepth > 0 || token.type !== "text") {
        next.push(token);
        continue;
      }

      const content = token.content;
      if (!content.includes("/") && !content.includes("\\")) {
        next.push(token);
        continue;
      }
      PATH_IN_TEXT.lastIndex = 0;
      let cursor = 0;
      let matched = false;
      let m: RegExpExecArray | null;
      while ((m = PATH_IN_TEXT.exec(content)) !== null) {
        if (!hasValidBoundaryBefore(content, m.index)) {
          if (PATH_IN_TEXT.lastIndex <= m.index) PATH_IN_TEXT.lastIndex = m.index + 1;
          continue;
        }
        const candidate = trimTrailingPunctuation(m[0]);
        if (!candidate || !detectLinkTarget(candidate)) {
          if (PATH_IN_TEXT.lastIndex <= m.index) PATH_IN_TEXT.lastIndex = m.index + 1;
          continue;
        }
        matched = true;

        if (m.index > cursor) {
          const before = new state.Token("text", "", 0);
          before.content = content.slice(cursor, m.index);
          next.push(before);
        }

        const open = new state.Token("link_open", "a", 1);
        open.attrSet("href", candidate);
        open.attrSet("data-link", candidate);
        open.attrSet("data-link-kind", "path");
        open.attrSet("rel", "noopener noreferrer");
        open.meta = { rawTarget: candidate, kind: "path" as LinkKind };

        const label = new state.Token("text", "", 0);
        label.content = candidate;

        const close = new state.Token("link_close", "a", -1);

        next.push(open, label, close);
        cursor = m.index + candidate.length;
        PATH_IN_TEXT.lastIndex = Math.max(cursor, m.index + 1);
      }

      if (!matched) {
        next.push(token);
      } else if (cursor < content.length) {
        const rest = new state.Token("text", "", 0);
        rest.content = content.slice(cursor);
        next.push(rest);
      }
    }
    block.children = next;
  }
});

const defaultLinkOpen = md.renderer.rules.link_open
  ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
const defaultLinkClose = md.renderer.rules.link_close
  ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
const defaultCodeInline = md.renderer.rules.code_inline
  ?? ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  if (env) env.linkDepth = Number(env.linkDepth ?? 0) + 1;
  const token = tokens[idx]!;
  const meta = token.meta as { rawTarget?: string; kind?: LinkKind } | null;
  const href = String(meta?.rawTarget ?? token.attrGet("href") ?? "");
  const kind: LinkKind = meta?.kind ?? (URL_EXACT.test(href) ? "url" : "path");
  token.attrSet("data-link", href);
  token.attrSet("data-link-kind", kind);
  token.attrSet("rel", "noopener noreferrer");
  return defaultLinkOpen(tokens, idx, options, env, self);
};

md.renderer.rules.link_close = (tokens, idx, options, env, self) => {
  if (env) env.linkDepth = Math.max(0, Number(env.linkDepth ?? 1) - 1);
  return defaultLinkClose(tokens, idx, options, env, self);
};

md.renderer.rules.code_inline = (tokens, idx, options, env, self) => {
  const token = tokens[idx]!;
  if (!Number(env?.linkDepth ?? 0)) {
    const detected = detectLinkTarget(token.content);
    if (detected) {
      token.attrSet("data-link", detected.target);
      token.attrSet("data-link-kind", detected.kind);
      token.attrSet("tabindex", "0");
      token.attrSet("role", "link");
      token.attrSet("title", detected.target);
    }
  }
  return defaultCodeInline(tokens, idx, options, env, self);
};

/** A growing text rendered in blocks: `html` joined is `renderMarkdown(text)`. */
export interface Blocks {
  text: string;
  html: readonly string[];
  /** Where the blocks that may still change start in `text`: the last one, or an earlier display math opener not
   * closed yet (it becomes one block only once closed). Everything above is final once the text goes on. */
  last: number;
  /** How many blocks of `html` are above `last`; none while the text defines link references. */
  kept: number;
}

const LINE = /\r\n?|\n/g;
/** Where line `line` (from 0, as markdown-it counts them) starts in `text`. */
function lineStart(text: string, line: number) {
  LINE.lastIndex = 0;
  let at = 0;
  for (let n = 0; n < line; n++) {
    if (!LINE.exec(text)) return text.length;
    at = LINE.lastIndex;
  }
  return at;
}

const OPENS_DISPLAY = /^ {0,3}(?:\$\$|\\\[)/;

/** `renderMarkdown` in pieces, one for each top-level block. Given the blocks of a text this one goes on from,
 * only the blocks that may still change are parsed again. A link reference definition can change any block that
 * uses it, above it too: a text with one is parsed whole. */
export function renderBlocks(text: string, before?: Blocks): Blocks {
  const reuse = before && before.kept > 0 && text.startsWith(before.text) ? before : undefined;
  const from = reuse ? reuse.last : 0;
  const env: { linkDepth: number; references?: Record<string, { href: string; title: string }> } = { linkDepth: 0 };
  const tail = from ? text.slice(from) : text;
  const tokens = md.parse(tail, env);
  const local = !Object.keys(env.references ?? {}).length;
  if (reuse && !local) return renderBlocks(text);
  const html = reuse ? reuse.html.slice(0, reuse.kept) : [];
  let depth = 0, start = 0, last = from, kept = html.length, pinned = false;
  tokens.forEach((token, i) => {
    if (!depth && !pinned) {
      const line = token.map?.[0];
      // A block with no line to start from cannot be the start of a later parse.
      last = line === undefined ? 0 : from + lineStart(tail, line);
      kept = line === undefined ? 0 : html.length;
      pinned = token.type !== "math" && OPENS_DISPLAY.test(text.slice(last, last + 8));
    }
    depth += token.nesting;
    if (depth) return;
    html.push(md.renderer.render(tokens.slice(start, i + 1), md.options, env));
    start = i + 1;
  });
  return { text, html, last, kept: local ? kept : 0 };
}

export const renderMarkdown = (text: string) => md.render(text, { linkDepth: 0 });
