import { highlightLines } from "../../../shared/codeHighlight";
import { mermaidTheme } from "../../../shared/tokens/mermaid";

type Cancelled = () => boolean;
type Renderer = (source: string, element: HTMLElement, cancelled: Cancelled) => Promise<Node | null>;

const DIAGRAM_SELECTOR = 'pre > code[class~="language-mermaid" i]';
const DIAGRAM_LIMIT = 50_000;
const DIAGRAM_CACHE_LIMIT = 64;

interface CachedDiagram {
  src: string;
  width: number;
  height: number;
}

const diagramCache = new Map<string, CachedDiagram>();

function diagramSpec(source: string, element: HTMLElement) {
  const config = mermaidTheme(element);
  const rawWidth = Math.floor(element.closest("pre")?.clientWidth ?? element.clientWidth);
  const availableWidth = rawWidth > 0 ? rawWidth : undefined;
  const widthBucket = availableWidth ? Math.round(availableWidth / 32) * 32 : 0;
  return {
    config,
    availableWidth,
    key: `${widthBucket}\0${JSON.stringify(config.themeVariables)}\0${source}`,
  };
}

function makeDiagramImage(source: string, cached: CachedDiagram) {
  const image = new Image();
  image.width = cached.width;
  image.height = cached.height;
  image.alt = source;
  image.src = cached.src;
  return image;
}

function rememberDiagram(key: string, value: CachedDiagram) {
  diagramCache.delete(key);
  diagramCache.set(key, value);
  if (diagramCache.size > DIAGRAM_CACHE_LIMIT) {
    const oldest = diagramCache.keys().next().value;
    if (oldest !== undefined) diagramCache.delete(oldest);
  }
}

const code: Renderer = async (source, element, cancelled) => {
  const lang = element.className.match(/\blanguage-([\w+-]+)/)?.[1];
  if (!lang) return null;
  const lines = await highlightLines(source, lang);
  if (!lines || cancelled()) return null;
  const fragment = document.createDocumentFragment();
  lines.forEach((line, index) => {
    if (index) fragment.append("\n");
    for (const token of line) {
      const span = document.createElement("span");
      if (token.color) span.dataset.syntax = token.color;
      span.textContent = token.content;
      fragment.append(span);
    }
  });
  return fragment;
};

const math: Renderer = async (source, element, cancelled) => {
  const [{ default: katex }] = await Promise.all([import("katex"), import("katex/dist/katex.min.css")]);
  if (cancelled()) return null;
  const trim = Number(element.dataset.trim);
  const output = document.createElement("span");
  katex.render(trim ? source.slice(trim, -trim) : source, output, {
    displayMode: element.dataset.math !== "inline",
    trust: false, throwOnError: true, maxSize: 20, maxExpand: 1000,
  });
  return output;
};

const diagram: Renderer = async (source, element, cancelled) => {
  const { config, availableWidth, key } = diagramSpec(source, element);
  const hit = diagramCache.get(key);
  if (hit) {
    element.dataset.diagramSource = source;
    return makeDiagramImage(source, hit);
  }
  const { render } = await import("mermaid");
  if (cancelled()) return null;
  // An image keeps diagram styles, links and IDs outside the app's DOM.
  const { svg, width, height } = await render("diagram", source, { config, availableWidth });
  const cached: CachedDiagram = {
    src: "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg),
    width: Math.ceil(width),
    height: Math.ceil(height),
  };
  rememberDiagram(key, cached);
  if (cancelled()) return null;
  element.dataset.diagramSource = source;
  const image = makeDiagramImage(source, cached);
  await image.decode();
  return image;
};

// First matching renderer owns the region. Language fences share the code fallback.
const regions: readonly { selector: string; render: Renderer; limit: number }[] = [
  { selector: '[data-math], pre > code:is([class~="language-math" i], [class~="language-latex" i])', render: math, limit: 16_384 },
  { selector: DIAGRAM_SELECTOR, render: diagram, limit: DIAGRAM_LIMIT },
  { selector: "pre > code[class*='language-']", render: code, limit: 100_000 },
];
const targets = regions.map(region => region.selector).join(", ");

// Load independent engines concurrently, with just one active render per engine in this view.
export async function enhanceProse(root: HTMLElement, cancelled: Cancelled) {
  const groups = new Map<typeof regions[number], HTMLElement[]>();
  for (const element of root.querySelectorAll<HTMLElement>(targets)) {
    const region = regions.find(({ selector }) => element.matches(selector))!;
    const group = groups.get(region);
    if (group) group.push(element);
    else groups.set(region, [element]);
  }

  await Promise.all(Array.from(groups, async ([{ render, limit }, elements]) => {
    let start = performance.now();
    for (const element of elements) {
      // Cached imports resolve as microtasks. Yield between batches so scrolling can proceed.
      if (performance.now() - start >= 8) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
        start = performance.now();
      }
      if (cancelled() || !root.contains(element)) return;
      const source = element.textContent ?? "";
      if (!source || source.length > limit) continue;
      try {
        const result = await render(source, element, cancelled);
        if (cancelled() || !root.contains(element)) return;
        if (result) element.replaceChildren(result);
      } catch {
        // Keep escaped source for an invalid expression, diagram or unavailable chunk.
      }
    }
  }));
}

/** Synchronously restores cached Mermaid diagrams after a live innerHTML update. Returns whether any remain uncached. */
export function hydrateCachedDiagrams(root: HTMLElement): boolean {
  let hasPending = false;
  for (const element of root.querySelectorAll<HTMLElement>(DIAGRAM_SELECTOR)) {
    const source = element.dataset.diagramSource ?? element.textContent ?? "";
    if (!source || source.length > DIAGRAM_LIMIT) continue;
    const { key } = diagramSpec(source, element);
    const hit = diagramCache.get(key);
    if (hit) {
      element.dataset.diagramSource = source;
      element.replaceChildren(makeDiagramImage(source, hit));
    } else {
      hasPending = true;
    }
  }
  return hasPending;
}

/** Renders uncached Mermaid diagrams during live streaming. */
export async function enhanceDiagrams(root: HTMLElement, cancelled: Cancelled) {
  for (const element of root.querySelectorAll<HTMLElement>(DIAGRAM_SELECTOR)) {
    if (cancelled() || !root.contains(element)) return;
    if (element.dataset.diagramSource) continue;
    const source = element.textContent ?? "";
    if (!source || source.length > DIAGRAM_LIMIT) continue;
    try {
      const result = await diagram(source, element, cancelled);
      if (cancelled() || !root.contains(element)) return;
      if (result) element.replaceChildren(result);
    } catch {
      // Partial or invalid diagram syntax during streaming stays readable as source.
    }
  }
}

/** Re-renders already-mounted Mermaid diagrams after contrast or text-size changes. */
export async function rethemeDiagrams(root: HTMLElement, cancelled: Cancelled) {
  const elements = root.querySelectorAll<HTMLElement>("[data-diagram-source]");
  for (const element of elements) {
    if (cancelled() || !root.contains(element)) return;
    const source = element.dataset.diagramSource;
    if (!source) continue;
    try {
      const result = await diagram(source, element, cancelled);
      if (cancelled() || !root.contains(element)) return;
      if (result) element.replaceChildren(result);
    } catch {
      // Keep the previously rendered diagram if re-rendering fails.
    }
  }
}
