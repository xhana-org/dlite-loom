import { createSignal } from "solid-js";
import { previewPath } from "../../../services/files";
import { native } from "../../../services/native";
import type { SourcePreview } from "../../../services/terminal";
import { onWebMoved, webStep } from "../../../services/web";
import { showPlugin } from "./pluginCollectors";
import { previewAddress } from "./previewAddress";
import { addressOf, isWeb, type PreviewView } from "./previewView";
import { add, change, closeRoom, EMPTY, pinned as pinnedIn, prune, remove, roomOf, setRoom, SIDES, tabsOf, toPin, toTab, type OpenView, type Place, type Room, type Scene, type Scope, type Side, type Views } from "./viewList";
import { closeWeb, webMoved } from "./webViews";

// Every open view of the app in one list: the sessions' preview tabs and the views pinned around
// the chat. A view keeps its id wherever it moves, so its native webview and its plugin's
// collector live exactly as long as the list has it.

/** Views a tab remembers each way. */
const HISTORY = 50;
const PINS_KEY = "loom.pins";

// `latest` is the same value outside signals, so changes chain without reading back (UI 4-2).
let latest: Views = EMPTY;
const [views, publish] = createSignal<Views>(latest);
// What the stage shows, which decides the pinned views to see.
let scene: Scene = { workspace: null, session: null };
const [shownScene, publishScene] = createSignal(scene);
let nextId = 1;
let restored = false;

function commit(next: Views) {
  if (next === latest) return;
  const moved = next.list !== latest.list;
  latest = next;
  publish(() => next);
  if (!moved) return;
  settleWebs();
  settlePlugins();
  if (restored) keepPins();
}

// What the list keeps alive.

let webs = new Set<string>();
function settleWebs() {
  const now = new Set(latest.list.filter(v => v.view.kind === "web").map(v => v.id));
  for (const id of webs) if (!now.has(id)) closeWeb(id);
  webs = now;
}

const plugins = new Map<string, () => void>();
/** A plugin some view shows, in front or not, stays open until the last of them is gone. */
function settlePlugins() {
  const now = new Set(latest.list.flatMap(({ view }) => view.kind === "plugin" && view.name ? [view.name] : []));
  for (const [name, release] of plugins) if (!now.has(name)) { plugins.delete(name); release(); }
  for (const name of now) if (!plugins.has(name)) plugins.set(name, showPlugin(name));
}

// Reading.

export const viewOf = (id: string) => views().list.find(v => v.id === id);
/** The pinned views the scene shows on a side. */
export const pinned = (side: Side) => pinnedIn(views(), side, shownScene());
/** Every pinned view, the ones of other scenes too: they go on running. */
export const allPins = () => views().list.filter(v => "side" in v.place);
/** Says where every pane is; differs whenever one of them moved. */
export const arrangement = () => {
  return JSON.stringify([SIDES.map(side => pinned(side).map(v => [v.id, v.weight])), views().rooms]);
};

// Changing a view, wherever it is.

/** View `id` moves on to `view`; what it showed goes on its back history. */
export function navigate(id: string, view: PreviewView) {
  commit(change(latest, id, v => ({ ...v, view, back: [...v.back, v.view].slice(-HISTORY), forward: [] })));
}
const replace = (id: string, view: PreviewView) => commit(change(latest, id, v => ({ ...v, view })));

/** A web page keeps its own history (desktop only); other views step through theirs. */
export function canStep(view: OpenView | null | undefined, direction: "back" | "forward") {
  return !!view && (view.view.kind === "web" ? native : view[direction].length > 0);
}
export function step(id: string, direction: "back" | "forward") {
  const open = latest.list.find(v => v.id === id);
  if (!open) return;
  if (open.view.kind === "web") { void webStep(id, direction).catch(() => {}); return; }
  const view = open[direction].at(-1);
  if (!view) return;
  const other = direction === "back" ? "forward" : "back";
  commit(change(latest, id, v => ({
    ...v, view, [direction]: v[direction].slice(0, -1), [other]: [...v[other], v.view].slice(-HISTORY),
  })));
}

/** Reads the view again. A file is read here; the others see `loads` rise. */
export async function reload(id: string) {
  const open = latest.list.find(v => v.id === id);
  if (!open) return;
  const { view } = open;
  if (view.kind === "web") { if (native) await webStep(id, "reload").catch(() => {}); }
  else if (view.kind === "file" || view.kind === "none") {
    const path = addressOf(view);
    try {
      const next = await readPath(path, null);
      if (next && latest.list.find(v => v.id === id)?.view === view) replace(id, next);
    } catch (e) {
      if (latest.list.find(v => v.id === id)?.view === view) replace(id, { kind: "none", path, reason: String(e) });
    }
  } else commit(change(latest, id, v => ({ ...v, loads: v.loads + 1 })));
}

export const close = (id: string) => commit(remove(latest, id));

/** What is at `path` on the host; null when there is nothing to show here. */
async function readPath(path: string, base: string | null): Promise<PreviewView | null> {
  return read(await previewPath(path, base));
}
const read = (found: SourcePreview | null): PreviewView | null =>
  !found ? null : found.kind === "dir" ? { kind: "folder", path: found.path } : { kind: "file", source: found };

// Pinned views.

/** A web page shows only on the desktop, so only there is it worth a place of its own. */
export const canPin = (view: PreviewView) => view.kind !== "blank" && (view.kind !== "web" || native);

/** The stage shows another session. */
export function setScene(next: Scene) {
  scene = next;
  publishScene(() => next);
}

/** Pins a view to a side, for the shown workspace, or moves a pinned one there as it is; `at` counts
 * among the others of the right column. That column lies under the preview, which folds to show it. */
export function pin(id: string, side: Side, at?: number) {
  const open = latest.list.find(v => v.id === id);
  if (!open || !canPin(open.view)) return;
  const { session, workspace } = scene;
  const scope: Scope = "side" in open.place ? open.place.scope : workspace === null ? "all" : { workspace };
  const others = at === undefined ? [] : pinnedIn(latest, side, scene).filter(v => v.id !== id);
  // Dropped last, it goes past the views of other scenes too.
  const base = at !== undefined && at >= others.length && side === "right" ? remove(latest, id) : latest;
  const next = base === latest ? toPin(latest, id, { side, scope }, scene, at === undefined ? undefined : others[at]?.id)
    : add(base, { ...open, place: { side, scope }, weight: "side" in open.place && open.place.side === side ? open.weight : 1 });
  commit(side === "right" && session !== null ? setRoom(next, session, { visible: false }) : next);
}
/** Puts a pinned view back among a session's tabs. */
export const unpin = (id: string, session: string, at?: number) => commit(toTab(latest, id, session, at));

/** For whom a view can be pinned, by the narrowest first. */
export type Reach = "session" | "workspace" | "all";
export const reachOf = (view: OpenView | undefined): Reach | null =>
  !view || !("side" in view.place) ? null : view.place.scope === "all" ? "all" : "workspace" in view.place.scope ? "workspace" : "session";
/** Shows a pinned view with every session, or only with the shown workspace or session. */
export function setReach(id: string, reach: Reach) {
  const open = latest.list.find(v => v.id === id);
  if (!open || !("side" in open.place)) return;
  const { session, workspace } = scene;
  const scope: Scope | null = reach === "all" ? "all" : reach === "workspace" ? workspace === null ? null : { workspace } : session === null ? null : { session };
  if (scope) commit(toPin(latest, id, { side: open.place.side, scope }, scene));
}
/** Closes the views pinned for a workspace or a session that is no more. */
export function keepPinsFor(workspaces: readonly { id: string; tabs: readonly { id: string }[] }[]) {
  commit(prune(latest, scope => workspaces.some(w => "workspace" in scope ? w.id === scope.workspace : w.tabs.some(t => t.id === scope.session))));
}

/** Shares the height of two neighbours in the right column: `part` of both to the first. */
export function share(first: string, second: string, part: number) {
  const a = latest.list.find(v => v.id === first), b = latest.list.find(v => v.id === second);
  if (!a || !b) return;
  const both = a.weight + b.weight;
  const weight = both * Math.min(0.9, Math.max(0.1, part));
  commit(change(change(latest, first, v => ({ ...v, weight })), second, v => ({ ...v, weight: both - weight })));
}

/** A pinned view as this device keeps it: a file by its path, read again when it comes back. */
type Kept = { side: Side; scope: Scope; weight: number; view: PreviewView };

let keeping = 0;
function keepPins() {
  clearTimeout(keeping);
  keeping = window.setTimeout(() => {
    const pins = latest.list.flatMap(({ place, weight, view }): Kept[] => "side" in place
      ? [{ ...place, weight, view: view.kind === "file" ? { kind: "none", path: view.source.path, reason: "reading" } : view }] : []);
    try { localStorage.setItem(PINS_KEY, JSON.stringify(pins)); } catch {}
  }, 200);
}

const isScope = (scope: unknown): scope is Scope => scope === "all" || (typeof scope === "object" && scope !== null &&
  ("workspace" in scope ? typeof scope.workspace : "session" in scope ? typeof scope.session : null) === "string");

/** Brings back the pinned views and starts hearing the web pages. Once, as the stage comes up. */
export function startViews() {
  if (restored) return;
  let kept: Kept[] = [];
  try {
    const read = JSON.parse(localStorage.getItem(PINS_KEY) ?? "[]");
    if (Array.isArray(read)) kept = read.filter(p => SIDES.includes(p?.side) && isScope(p.scope) && typeof p.view?.kind === "string");
  } catch {}
  let next = latest;
  const files: string[] = [];
  for (const { side, scope, weight, view } of kept) {
    if (!canPin(view)) continue;
    const open = made(view, { side, scope });
    next = add(next, { ...open, weight: weight > 0 ? weight : 1 });
    if (view.kind === "none") files.push(open.id);
  }
  commit(next);
  restored = true;
  for (const id of files) void reload(id);
  if (native) void onWebMoved(({ id, url, title }) => {
    if (url) webMoved(id, url);
    commit(change(latest, id, v => v.view.kind !== "web" ? v
      : { ...v, view: { kind: "web", url: url ?? v.view.url, title: title ?? (url ? "" : v.view.title) } }));
  });
}

function made(view: PreviewView, place: Place): OpenView {
  return { id: "v" + nextId++, place, view, back: [], forward: [], loads: 0, weight: 1 };
}

// A session's tabs.

/** The tabs a session has open in its preview, and which one shows. `resolve` reads a link from the
 * session's output (only what the output shows): null when there is nothing to show here (a web page
 * went to the browser). A path the user picks or types is read directly, a relative one from `base`. */
export function sessionPreviews(session: string, options: {
  resolve: (target: string) => Promise<SourcePreview | null>;
  base: () => string | null;
}) {
  const place = { session };
  const set = (room: Partial<Room>) => commit(setRoom(latest, session, room));

  /** An already open file takes the new position in its own tab. */
  function open(view: PreviewView) {
    const same = view.kind === "file"
      ? tabsOf(latest, session).find(t => t.view.kind === "file" && addressOf(t.view) === addressOf(view)) : undefined;
    const tab = same ?? made(view, place);
    commit(setRoom(same ? change(latest, same.id, t => ({ ...t, view })) : add(latest, tab), session, { active: tab.id, visible: true }));
  }

  /** Opens `target` in tab `into`, or in a tab of its own. A web address opens in a web tab, or in
   * the system browser with `browser`. `picked`: the user chose `target` here (folder, address bar,
   * bookmark), not from the session's output. False when there was nothing to show here. */
  async function go(target: string, how: { into?: string; browser?: boolean; picked?: boolean } = {}) {
    const { into, browser = false, picked = false } = how;
    let view: PreviewView | null;
    const reserved = picked ? previewAddress(target) : null;
    if (reserved) view = reserved;
    else if (isWeb(target) && !browser) view = { kind: "web", url: target.trim(), title: "" };
    else if (isWeb(target) && !native) {
      // A remote device's browser is its own; the host's would open on the PC.
      window.open(target.trim(), "_blank", "noopener,noreferrer");
      return false;
    } else if (picked && !isWeb(target)) view = await readPath(target, options.base());
    else view = read(await options.resolve(target));
    if (!view) return false;
    if (into !== undefined && latest.list.some(t => t.id === into)) navigate(into, view);
    else open(view);
    return true;
  }

  return {
    session,
    tabs: () => tabsOf(views(), session),
    active: () => { const id = roomOf(views(), session).active; return views().list.find(t => t.id === id) ?? null; },
    visible: () => roomOf(views(), session).visible,
    show: () => set({ visible: true }),
    hide: () => set({ visible: false }),
    select: (id: string) => set({ active: id }),
    move: (id: string, at: number) => commit(toTab(latest, id, session, at)),
    open,
    go,
    /** A file picked in a folder: one with no preview (or that cannot be read) still opens, saying
     * why, instead of failing out of sight. */
    async openPicked(path: string) {
      try { await go(path, { picked: true }); }
      catch (e) { open({ kind: "none", path, reason: String(e) }); }
    },
    /** The session is gone, and its tabs with it. */
    end: () => commit(closeRoom(latest, session)),
  };
}

export type SessionPreviews = ReturnType<typeof sessionPreviews>;
