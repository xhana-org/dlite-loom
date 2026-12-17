import { createSignal } from "solid-js";
import type { SourcePreview } from "../../../services/terminal";

/** What a tab shows. A folder at `path` null is the home and drives list; a blank tab waits for an
 * address; `none` is a file there is no preview of (`reason`: the read's refusal, binary or large). */
export type PreviewView =
  | { kind: "file"; source: SourcePreview }
  | { kind: "folder"; path: string | null }
  | { kind: "none"; path: string; reason: string }
  | { kind: "blank" };

/** Refusals that still name a file: one picked in a folder tab opens as a tab with no preview. */
const UNVIEWABLE = new Set(["binary", "large"]);

/** A tab and the views it went through: `back` newest last, `forward` the ones stepped back from. */
export type PreviewTab = { id: number; view: PreviewView; back: PreviewView[]; forward: PreviewView[] };

/** Views a tab remembers each way. */
const HISTORY = 50;

/** The tab's address: what its address bar shows and what reopening it would take. */
export const addressOf = (view: PreviewView) =>
  view.kind === "file" ? view.source.path : view.kind === "folder" ? view.path ?? "" : view.kind === "none" ? view.path : "";

/** The tabs a session tab has open beside it, and which one shows. `resolve` reads a link or path
 * the way the session reads one from its output: null when there is nothing to show here (a web page
 * goes to the browser). */
export function createPreviewTabs(options: {
  resolve: (target: string) => Promise<SourcePreview | null>;
  onEmpty?: () => void;
}) {
  const [tabs, setTabs] = createSignal<PreviewTab[]>([]);
  const [activeId, setActiveId] = createSignal<number | null>(null);
  /** The compact layout shows the tabs full screen only while this is set. */
  const [visible, setVisible] = createSignal(false);
  let nextId = 1;

  const update = (id: number, change: (tab: PreviewTab) => PreviewTab) =>
    setTabs(list => list.map(t => t.id === id ? change(t) : t));

  /** A file already open takes the new position in its own tab. */
  function open(view: PreviewView) {
    const list = tabs();
    const same = view.kind === "file" ? list.find(t => t.view.kind === "file" && addressOf(t.view) === addressOf(view)) : undefined;
    if (same) {
      update(same.id, t => ({ ...t, view }));
      setActiveId(() => same.id);
    } else {
      const tab = { id: nextId++, view, back: [], forward: [] };
      setTabs(() => [...list, tab]);
      setActiveId(() => tab.id);
    }
    setVisible(() => true);
  }

  /** Tab `id` moves on to `view`; what it showed goes on its back history. */
  function navigate(id: number, view: PreviewView) {
    update(id, t => ({ id, view, back: [...t.back, t.view].slice(-HISTORY), forward: [] }));
    setActiveId(() => id);
  }

  function step(id: number, forward: boolean) {
    update(id, t => {
      const from = forward ? t.forward : t.back;
      const view = from[from.length - 1];
      if (!view) return t;
      const rest = from.slice(0, -1);
      const to = [...(forward ? t.back : t.forward), t.view].slice(-HISTORY);
      return forward ? { id, view, back: to, forward: rest } : { id, view, back: rest, forward: to };
    });
  }

  /** Opens `target` in tab `into` (as a move, or in place with `replace`), or in a tab of its own.
   * False when there was nothing to show. */
  async function go(target: string, into?: number, replace = false) {
    const found = await options.resolve(target);
    if (!found) return false;
    const view: PreviewView = found.kind === "dir" ? { kind: "folder", path: found.path } : { kind: "file", source: found };
    if (into === undefined || !tabs().some(t => t.id === into)) open(view);
    else if (replace) update(into, t => ({ ...t, view }));
    else navigate(into, view);
    return true;
  }

  /** A file picked in a folder tab: one with no preview still opens, saying so, instead of failing. */
  async function openPicked(path: string) {
    try {
      await go(path);
    } catch (e) {
      if (!UNVIEWABLE.has(String(e))) throw e;
      open({ kind: "none", path, reason: String(e) });
    }
  }

  /** Closing the shown tab shows its right neighbour, or the left one at the end. */
  function close(id: number) {
    const list = tabs();
    const at = list.findIndex(t => t.id === id);
    if (at < 0) return;
    const next = list.filter(t => t.id !== id);
    setTabs(() => next);
    if (activeId() === id) setActiveId(() => next[Math.min(at, next.length - 1)]?.id ?? null);
    if (!next.length) {
      setVisible(() => false);
      options.onEmpty?.();
    }
  }

  return {
    tabs,
    active: () => tabs().find(t => t.id === activeId()) ?? null,
    visible,
    show: () => setVisible(() => tabs().length > 0),
    hide: () => setVisible(() => false),
    open,
    navigate,
    back: (id: number) => step(id, false),
    forward: (id: number) => step(id, true),
    go,
    openPicked,
    close,
    select: (id: number) => setActiveId(() => id),
  };
}

export type PreviewTabs = ReturnType<typeof createPreviewTabs>;
