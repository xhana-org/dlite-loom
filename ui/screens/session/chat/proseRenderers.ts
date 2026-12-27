import { highlightLines } from "../../../shared/codeHighlight";

type Cancelled = () => boolean;
type Renderer = (source: string, element: HTMLElement, cancelled: Cancelled) => Promise<Node | null>;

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

const diagram: Renderer = async (source, _element, cancelled) => {
  const { render } = await import("mermaid");
  if (cancelled()) return null;
  // An image keeps diagram styles, links and IDs outside the app's DOM.
  const { svg, width } = await render("diagram", source);
  if (cancelled()) return null;
  const image = new Image();
  image.width = Math.ceil(width);
  image.alt = source;
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  return image;
};

// First matching renderer owns the region. Language fences share the code fallback.
const regions: readonly { selector: string; render: Renderer; limit: number }[] = [
  { selector: '[data-math], pre > code:is([class~="language-math" i], [class~="language-latex" i])', render: math, limit: 16_384 },
  { selector: 'pre > code[class~="language-mermaid" i]', render: diagram, limit: 50_000 },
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
