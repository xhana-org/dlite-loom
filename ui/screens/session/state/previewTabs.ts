import { createSignal } from "solid-js";
import { previewAddress } from "./previewAddress";
import { previewPath } from "../../../services/files";
import { native } from "../../../services/native";
import type { SourcePreview } from "../../../services/terminal";

/** What a tab shows. A folder at `path` null is the home and drives list; a blank tab waits for an
 * address; `none` is a file there is no preview of (`reason`: the read's refusal, as `binary` or `large`). */
export type PreviewView =
  | NonNullable<ReturnType<typeof previewAddress>>
  | { kind: "file"; source: SourcePreview }
  | { kind: "folder"; path: string | null }
  | { kind: "none"; path: string; reason: string }
  | { kind: "web"; url: string; title: string }
  | { kind: "blank" };

/** A typed address without its scheme, as a web address: a host name (or localhost, or an IPv4
 * address) with an optional port and path. Null when it does not read as one. A local host goes
 * over http, anything else over https. */
export function webGuess(typed: string): string | null {
  const text = typed.trim();
  const host = /^(localhost|(?:\d{1,3}\.){3}\d{1,3}|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})(:\d{1,5})?(?:[/?#]\S*)?$/i.exec(text);
  if (!host) return null;
  const local = /^(localhost|127\.|10\.|192\.168\.)/i.test(host[1]!);
  return (local ? "http://" : "https://") + text;
}

/** An address the web tab opens (anything else goes through `resolve`). */
export const isWeb = (target: string) => /^https?:\/\/\S+$/i.test(target.trim());


/** A tab and the views it went through: `back` newest last, `forward` the ones stepped back from. */
export type PreviewTab = { id: number; view: PreviewView; back: PreviewView[]; forward: PreviewView[] };

/** Views a tab remembers each way. */
const HISTORY = 50;

/** The tab's address: what its address bar shows and what reopening it would take. */
export const addressOf = (view: PreviewView) =>
  view.kind === "file" ? view.source.path
    : view.kind === "folder" ? view.path ?? ""
    : view.kind === "none" ? view.path
    : view.kind === "web" ? view.url
    : view.kind === "diff" ? "diff"
    : view.kind === "plugin" ? "plugin/" + view.name
    : "";

/** The tabs a session tab has open beside it, and which one shows. `resolve` reads a link from the
 * session's output (only what the output shows): null when there is nothing to show here (a web page
 * went to the browser). A path the user picks or types is read directly, a relative one from `base`. */
export function createPreviewTabs(options: {
  resolve: (target: string) => Promise<SourcePreview | null>;
  base: () => string | null;
  onEmpty?: () => void;
}) {
  const [tabs, setTabs] = createSignal<PreviewTab[]>([]);
  const [activeId, setActiveId] = createSignal<number | null>(null);
  /** The tabs show (beside the session, or full screen in the compact layout) only while this is
   * set; folding the pane clears it and the tabs stay. */
  const [visible, setVisible] = createSignal(false);
  let nextId = 1;

  const update = (id: number, change: (tab: PreviewTab) => PreviewTab) =>
    setTabs(list => list.map(t => t.id === id ? change(t) : t));

  /** An already open file takes the new position in its own tab. */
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
   * A web address opens in a web tab, or in the system browser with `browser`. `picked`: the user
   * chose `target` here (folder tab, address bar, bookmark), not from the session's output. False
   * when there was nothing to show here. */
  async function go(target: string, how: { into?: number; replace?: boolean; browser?: boolean; picked?: boolean } = {}) {
    const { into, replace = false, browser = false, picked = false } = how;
    let view: PreviewView;
    const reserved = picked ? previewAddress(target) : null;
    if (reserved) view = reserved;
    else if (isWeb(target) && !browser) view = { kind: "web", url: target.trim(), title: "" };
    else if (isWeb(target) && !native) {
      // A remote device's browser is its own; the host's would open on the PC.
      window.open(target.trim(), "_blank", "noopener,noreferrer");
      return false;
    } else {
      const found = picked && !isWeb(target) ? await previewPath(target, options.base()) : await options.resolve(target);
      if (!found) return false;
      view = found.kind === "dir" ? { kind: "folder", path: found.path } : { kind: "file", source: found };
    }
    if (into === undefined || !tabs().some(t => t.id === into)) open(view);
    else if (replace) update(into, t => ({ ...t, view }));
    else navigate(into, view);
    return true;
  }

  /** A file picked in a folder tab: one with no preview (or that cannot be read) still opens, saying
   * why, instead of failing out of sight. */
  async function openPicked(path: string) {
    try {
      await go(path, { picked: true });
    } catch (e) {
      open({ kind: "none", path, reason: String(e) });
    }
  }

  /** Web tab `id`'s page moved by itself or retitled: the tab follows without a history step (the
   * page keeps its own). */
  function webMoved(id: number, url: string | null, title: string | null) {
    update(id, t => t.view.kind !== "web" ? t
      : { ...t, view: { kind: "web", url: url ?? t.view.url, title: title ?? (url ? "" : t.view.title) } });
  }

  function move(id: number, at: number) {
    setTabs(list => {
      const from = list.findIndex(tab => tab.id === id);
      if (from < 0 || from === at || at < 0 || at >= list.length) return list;
      const next = list.slice();
      next.splice(from, 1);
      next.splice(at, 0, list[from]!);
      return next;
    });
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
    show: () => setVisible(() => true),
    hide: () => setVisible(() => false),
    open,
    navigate,
    back: (id: number) => step(id, false),
    forward: (id: number) => step(id, true),
    go,
    webMoved,
    openPicked,
    close,
    move,
    select: (id: number) => setActiveId(() => id),
  };
}

export type PreviewTabs = ReturnType<typeof createPreviewTabs>;
