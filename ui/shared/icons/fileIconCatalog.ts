/**
 * Lazy on-demand SVG file & folder icon catalog.
 *
 * Adding or replacing icons requires zero code changes: drop any `<id>.svg` into
 * `ui/shared/assets/file-icons/` and Vite registers a lazy loader for it.
 * Only icons actually rendered on screen are fetched and mounted into the `<svg><defs>` sprite.
 */
import { createSignal } from "solid-js";

export interface FileIconEntry {
  /** File stem of `<id>.svg` under `ui/shared/assets/file-icons/`. */
  id: string;
}

type SvgLoader = () => Promise<string>;

const lazyModules = import.meta.glob<string>("../assets/file-icons/*.svg", {
  query: "?raw",
  import: "default",
});

const loaderById = new Map<string, SvgLoader>();
for (const [filePath, loader] of Object.entries(lazyModules)) {
  const file = filePath.split("/").pop() ?? "";
  const id = file.replace(/\.svg$/i, "");
  if (id) loaderById.set(id, loader);
}

/** Alphabetically sorted catalog entries derived directly from `assets/file-icons/*.svg` filenames. */
export const FILE_ICON_CATALOG: readonly FileIconEntry[] = Array.from(loaderById.keys())
  .sort((a, b) => a.localeCompare(b))
  .map((id): FileIconEntry => ({ id }));

export function hasFileIcon(id: string): boolean {
  return loaderById.has(id);
}

const SYMBOL_PREFIX = "loom-fi-";
const loadedSymbols = new Set<string>();
const pendingSymbols = new Set<string>();
const [spriteVersion, setSpriteVersion] = createSignal(0);

let spriteDefs: SVGDefsElement | null = null;

function ensureSpriteDefs(): SVGDefsElement | null {
  if (spriteDefs) return spriteDefs;
  if (typeof document === "undefined") return null;
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.position = "fixed";
  host.style.width = "0";
  host.style.height = "0";
  host.style.overflow = "hidden";
  host.style.pointerEvents = "none";
  host.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0"><defs></defs></svg>`;
  document.body.append(host);
  spriteDefs = host.querySelector("defs");
  return spriteDefs;
}

/** Namespaces internal SVG ids (`id="..."`, `url(#...)`, `href="#..."`) so gradients/clipPaths never collide in the sprite. */
function namespaceSvgIds(id: string, inner: string): string {
  const prefix = `fi-${id}-`;
  const found = new Set<string>();
  for (const m of inner.matchAll(/\bid="([^"]+)"/g)) {
    if (m[1]) found.add(m[1]);
  }
  if (found.size === 0) return inner;
  let out = inner;
  for (const localId of found) {
    const safe = localId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out
      .replace(new RegExp(`\\bid="${safe}"`, "g"), `id="${prefix}${localId}"`)
      .replace(new RegExp(`url\\(#${safe}\\)`, "g"), `url(#${prefix}${localId})`)
      .replace(new RegExp(`(href|xlink:href)="#${safe}"`, "g"), `$1="#${prefix}${localId}"`);
  }
  return out;
}

const ROOT_ATTRS = /\b(viewBox|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|fill-rule|clip-rule)\s*=\s*"[^"]*"/gi;

/** Extracts `<svg ...>inner</svg>` into a collision-free `<symbol>` preserving root presentation attributes (e.g. `fill="none"`). */
function toSymbol(id: string, raw: string): string {
  const openTag = raw.match(/<svg\b([^>]*)>/i)?.[1] ?? "";
  const attrs = openTag.match(ROOT_ATTRS) ?? [];
  const hasViewBox = attrs.some(a => /^viewBox\s*=/i.test(a));
  const attrStr = [hasViewBox ? "" : 'viewBox="0 0 16 16"', ...attrs].filter(Boolean).join(" ");
  const inner = raw
    .replace(/^[\s\S]*?<svg\b[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "");
  return `<symbol id="${SYMBOL_PREFIX}${id}" ${attrStr}>${namespaceSvgIds(id, inner)}</symbol>`;
}

/** Resolves a requested icon id to an existing catalog id (falling back to `document` / `folder` / `folder-open`). */
export function resolveCatalogIconId(id: string, folder?: boolean, open?: boolean): string {
  if (loaderById.has(id)) return id;
  if (folder) {
    if (open && loaderById.has("folder-open")) return "folder-open";
    if (loaderById.has("folder")) return "folder";
  }
  if (loaderById.has("document")) return "document";
  return id;
}

/** Lazily loads a single SVG asset on demand and appends its `<symbol>` into the shared sprite. */
export function requestFileIcon(id: string): void {
  if (loadedSymbols.has(id) || pendingSymbols.has(id)) return;
  const loader = loaderById.get(id);
  if (!loader) return;
  pendingSymbols.add(id);
  void loader()
    .then(raw => {
      const defs = ensureSpriteDefs();
      if (defs && !loadedSymbols.has(id)) {
        defs.insertAdjacentHTML("beforeend", toSymbol(id, raw));
        loadedSymbols.add(id);
        setSpriteVersion(v => v + 1);
      }
    })
    .catch(() => {})
    .finally(() => {
      pendingSymbols.delete(id);
    });
}

/** Reactive symbol href (`#loom-fi-<id>`) once loaded, or `undefined` while its chunk is still loading. */
export function loadedFileIconHref(id: string): string | undefined {
  spriteVersion();
  return loadedSymbols.has(id) ? `#${SYMBOL_PREFIX}${id}` : undefined;
}
