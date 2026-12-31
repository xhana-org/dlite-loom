import type { SyntaxKind, SyntaxSpan } from "./syntaxKinds";

const HIGHLIGHT_PREFIX = "syn-";

interface RegisteredRange {
  highlight: Highlight;
  range: AbstractRange;
}

/** True when the runtime supports CSS Custom Highlight API + StaticRange. */
export function supportsCssHighlights(): boolean {
  return (
    typeof CSS !== "undefined" &&
    "highlights" in CSS &&
    typeof Highlight !== "undefined" &&
    typeof StaticRange !== "undefined"
  );
}

function getHighlight(kind: SyntaxKind): Highlight {
  const name = `${HIGHLIGHT_PREFIX}${kind}`;
  let hl = CSS.highlights.get(name);
  if (!hl) {
    hl = new Highlight();
    CSS.highlights.set(name, hl);
  }
  return hl;
}

function releaseRanges(registered: RegisteredRange[]) {
  for (const { highlight, range } of registered) {
    highlight.delete(range);
  }
  registered.length = 0;
}

/** Builds a DocumentFragment with plain text nodes for unstyled regions and `<span data-syntax>` only for styled spans. */
function buildSpanFragment(text: string, spans: readonly SyntaxSpan[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  let cursor = 0;
  for (const span of spans) {
    const start = Math.max(cursor, Math.min(span.start, text.length));
    const end = Math.max(start, Math.min(span.end, text.length));
    if (start > cursor) fragment.append(text.slice(cursor, start));
    if (end > start) {
      const el = document.createElement("span");
      el.dataset.syntax = span.kind;
      el.textContent = text.slice(start, end);
      fragment.append(el);
    }
    cursor = end;
  }
  if (cursor < text.length) fragment.append(text.slice(cursor));
  return fragment;
}

/**
 * Paints a single code line into `el`.
 * - With CSS Custom Highlight API: keeps a single Text node (zero `<span>` DOM nodes) and returns a cleanup that
 *   unregisters its StaticRanges on unmount/update.
 * - Without CSS Custom Highlight API: falls back to minimal `<span data-syntax>` fragments (default-color text stays raw).
 */
export function paintSyntaxLine(
  el: HTMLElement,
  text: string,
  spans: readonly SyntaxSpan[] | null | undefined,
): (() => void) | undefined {
  const display = text || " ";
  if (!spans || spans.length === 0) {
    if (el.childNodes.length !== 1 || el.firstChild?.nodeType !== Node.TEXT_NODE || el.firstChild.nodeValue !== display) {
      el.textContent = display;
    }
    return undefined;
  }

  if (!supportsCssHighlights()) {
    el.replaceChildren(buildSpanFragment(text, spans));
    return undefined;
  }

  let node = el.firstChild;
  if (el.childNodes.length !== 1 || !node || node.nodeType !== Node.TEXT_NODE) {
    el.textContent = display;
    node = el.firstChild;
  } else if (node.nodeValue !== display) {
    node.nodeValue = display;
  }
  if (!node) return undefined;

  const limit = display.length;
  const registered: RegisteredRange[] = [];
  for (const span of spans) {
    const start = Math.max(0, Math.min(span.start, limit));
    const end = Math.max(start, Math.min(span.end, limit));
    if (end <= start) continue;
    const range = new StaticRange({
      startContainer: node,
      startOffset: start,
      endContainer: node,
      endOffset: end,
    });
    const highlight = getHighlight(span.kind);
    highlight.add(range);
    registered.push({ highlight, range });
  }
  return registered.length > 0 ? () => releaseRanges(registered) : undefined;
}

/**
 * Paints a multi-line code block (e.g. Markdown `<pre><code>`) into `el`.
 * - With CSS Custom Highlight API: keeps a single Text node (zero `<span>` DOM nodes) and returns a cleanup function.
 * - Without CSS Custom Highlight API: falls back to minimal `<span data-syntax>` fragments.
 * - When `range` (`[startLine, endLine)`, 0-based) is given, only lines inside that window receive syntax highlights.
 */
export function paintSyntaxBlock(
  el: HTMLElement,
  source: string,
  lineSpans: readonly (readonly SyntaxSpan[])[],
  range?: readonly [number, number],
): (() => void) | undefined {
  const from = range ? Math.max(0, range[0]) : 0;
  const to = range ? Math.min(lineSpans.length, range[1]) : lineSpans.length;

  if (!supportsCssHighlights()) {
    const lines = source.split("\n");
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) fragment.append("\n");
      const line = lines[i] ?? "";
      const spans = i >= from && i < to ? lineSpans[i] : undefined;
      if (!spans || spans.length === 0) fragment.append(line);
      else fragment.append(buildSpanFragment(line, spans));
    }
    el.replaceChildren(fragment);
    return undefined;
  }

  // The same text keeps its node, and with it a selection made in it.
  if (el.childNodes.length !== 1 || el.firstChild!.nodeType !== Node.TEXT_NODE || el.firstChild!.nodeValue !== source) el.textContent = source;
  const node = el.firstChild;
  if (!node) return undefined;

  const limit = source.length;
  const registered: RegisteredRange[] = [];
  let lineStart = 0;
  let lineIndex = 0;
  while (lineIndex < from && lineStart <= limit) {
    const nl = source.indexOf("\n", lineStart);
    if (nl === -1) return undefined;
    lineStart = nl + 1;
    lineIndex++;
  }
  for (let i = lineIndex; i < to && lineStart <= limit; i++) {
    const nl = source.indexOf("\n", lineStart);
    const lineEnd = nl === -1 ? limit : nl;
    const spans = lineSpans[i];
    if (spans) {
      for (const span of spans) {
        const start = Math.max(lineStart, Math.min(lineStart + span.start, lineEnd));
        const end = Math.max(start, Math.min(lineStart + span.end, lineEnd));
        if (end <= start) continue;
        const range = new StaticRange({
          startContainer: node,
          startOffset: start,
          endContainer: node,
          endOffset: end,
        });
        const highlight = getHighlight(span.kind);
        highlight.add(range);
        registered.push({ highlight, range });
      }
    }
    if (nl === -1) break;
    lineStart = nl + 1;
  }
  return registered.length > 0 ? () => releaseRanges(registered) : undefined;
}
