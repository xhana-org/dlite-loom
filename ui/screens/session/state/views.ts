import { createSignal, onCleanup } from "solid-js";
import { previewPath } from "../../../services/files";
import { localDesktop } from "../../../services/host";
import type { SourcePreview } from "../../../services/terminal";
import { onWebMoved, webStep } from "../../../services/web";
import type { Audience, KeptPin, PaneSide } from "../../../services/workspaces";
import { openAppWindow } from "../../../shared/state/appWindows";
import type { Here } from "../../../shared/state/pinRules";
import { homeOf, keepHomes, keepPins } from "../../../shared/state/pins";
import { meetPlugins, showPlugin, usedByAgents } from "./pluginScripts";
import { isFilesAddress, previewAddress } from "./previewAddress";
import { addressOf, isWeb, type PreviewView } from "./previewView";
import { add, change, closeRoom, EMPTY, pinChanges, pinned as pinnedIn, prune, putBack, record, remove, roomOf, setRoom, SIDES, tabsOf, toPin, toTab, turnOff, type OpenView, type Place, type Room, type Views } from "./viewList";
import { closeWeb, watchOverlays, webMoved } from "./webViews";

// Every open view of the app in one list: the sessions' preview tabs and the views pinned around
// the chat. A view keeps its id wherever it moves, so its native webview and its plugin's
// view live exactly as long as the list has it.

/** Tabs closed from the list of tabs that can come back. */
const UNDO = 3;
/** Views a tab remembers each way. */
const HISTORY = 50;

// `latest` is the same value outside signals, so changes chain without reading back (UI 4-2).
let latest: Views = EMPTY;
const [views, publish] = createSignal<Views>(latest);
// What the stage shows, which decides the pinned views to see.
const emptyScene: Here = { workspace: null, session: null };
let sceneSource: (() => Here) | undefined;
const shownScene = () => sceneSource?.() ?? emptyScene;
let nextId = 1;

function commit(next: Views) {
  if (next === latest) return;
  const moved = next.list !== latest.list || next.rest !== latest.rest;
  latest = next;
  publish(() => next);
  if (!moved) return;
  settleWebs();
  settlePlugins();
  keepPins(record(latest));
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
  meetPlugins(latest.rest.flatMap(({ view, side, on }) => on && side === "background" && view.kind === "plugin" && view.name ? [view.name] : []));
}

// Reading.

export const viewOf = (id: string) => views().list.find(v => v.id === id);
/** The workspace the stage shows. */
export const shownWorkspaceId = () => shownScene().workspace;
export const shownSessionId = () => shownScene().session;
/** The pinned views the scene shows on a side. */
export const pinned = (side: PaneSide) => pinnedIn(views(), side, shownScene());
/** Every pinned view, the ones of other scenes too: they go on running. */
export const allPins = () => views().list.filter(v => "side" in v.place);
/** Whether a view in the footer is lined up to its right end. */
export const atEnd = (id: string) => !!pinAt(viewOf(id))?.end;
/** Says where every pane is; differs whenever one of them moved. */
export const arrangement = () => {
  return JSON.stringify([SIDES.map(side => pinned(side).map(v => [v.id, v.weight, !!pinAt(v)?.end])), views().rooms]);
};

// Changing a view, wherever it is.

/** View `id` moves on to `view`; what it showed goes on its back history. */
export function navigate(id: string, view: PreviewView) {
  commit(change(latest, id, v => ({ ...v, view, back: [...v.back, v.view].slice(-HISTORY), forward: [] })));
}
const replace = (id: string, view: PreviewView) => commit(change(latest, id, v => ({ ...v, view })));

/** A web page keeps its own history (desktop only); other views step through theirs. */
export function canStep(view: OpenView | null | undefined, direction: "back" | "forward") {
  return !!view && (view.view.kind === "web" ? localDesktop : view[direction].length > 0);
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
  if (view.kind === "web") { if (localDesktop) await webStep(id, "reload").catch(() => {}); }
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

/** What is at `path` on the host; null when there is nothing to show here. */
async function readPath(path: string, base: string | null): Promise<PreviewView | null> {
  return read(await previewPath(path, base));
}
const read = (found: SourcePreview | null): PreviewView | null =>
  !found ? null : found.kind === "dir" ? { kind: "folder", path: found.path } : { kind: "file", source: found };

// Pinned views.

/** A web page shows only on the desktop, so only there is it worth a place of its own. */
export const canPin = (view: PreviewView) => view.kind !== "blank" && (view.kind !== "web" || localDesktop);

export function bindScene(source: () => Here) {
  sceneSource = source;
  onCleanup(() => { if (sceneSource === source) sceneSource = undefined; });
}

/** Whom a view is pinned for at first: the shown workspace, and for a plugin agents use, the sessions of the shown one's
 * role; a session with no role keeps such a one to itself. */
function firstFor(view: PreviewView, scene: Here): Audience {
  const { session, workspace, role } = scene;
  const used = view.kind === "plugin" && usedByAgents(view.name);
  if (used && role === undefined && session !== null) return { scope: { session }, since: Date.now() };
  return { scope: workspace === null ? "all" : { workspace }, role: used ? role : undefined };
}
const pinAt = (open: OpenView | undefined) => open && "side" in open.place ? open.place : null;
const find = (id: string) => latest.list.find(v => v.id === id);

/** Pins a view to a side, or moves a pinned one there as it is; `at` counts among the others of a side that
 * holds many, and in the footer among those at the same `end`. The right column lies under the preview, which folds to show it. */
export function pin(id: string, side: PaneSide, at?: number, end?: boolean) {
  const open = find(id);
  if (!open || !canPin(open.view)) return;
  const scene = shownScene();
  const others = pinnedIn(latest, side, scene).filter(v => v.id !== id && (side !== "footer" || !!pinAt(v)?.end === !!end));
  const next = toPin(latest, id, { ...(pinAt(open) ?? firstFor(open.view, scene)), side, end: end || undefined }, scene, homeOf, at === undefined ? undefined : others[at]?.id ?? null);
  commit(side === "sidebar_right" && scene.session !== null ? setRoom(next, scene.session, { visible: false }) : next);
}
/** Puts a pinned view back among a session's tabs. */
export const unpin = (id: string, session: string, at?: number) => commit(toTab(turnOff(latest, id, homeOf), id, session, at));
export const close = (id: string) => commit(remove(turnOff(latest, id, homeOf), id));

/** For whom a view can be pinned, by the narrowest first. */
export type Reach = "session" | "workspace" | "all";
/** Whom a pinned view is for: how far it reaches, and its role beside that of the shown session. */
export function audienceOf(view: OpenView | undefined): { reach: Reach; role?: string; shownRole?: string } {
  const { scope = "all", role } = pinAt(view) ?? {};
  return { reach: scope === "all" ? "all" : "workspace" in scope ? "workspace" : "session", role, shownRole: shownScene().role };
}
/** Pins a pinned view where it is for others: as far as `reach`, or for one role (undefined: any). */
export function aim(id: string, to: { reach: Reach } | { role: string | undefined }) {
  const open = find(id), own = pinAt(open);
  if (!open || !own) return;
  const scene = shownScene();
  const { session, workspace } = scene;
  // A session has one role, so a pin for one says none; for more again, it says whose as at first.
  const role = "role" in to ? to.role : to.reach === "session" ? undefined : audienceOf(open).reach === "session" ? firstFor(open.view, scene).role : own.role;
  const scope = "role" in to ? own.scope : to.reach === "all" ? "all" : to.reach === "workspace" ? workspace !== null && { workspace } : session !== null && { session };
  if (scope) commit(toPin(latest, id, { side: own.side, end: own.end, scope, role, since: scope !== "all" && "session" in scope ? Date.now() : undefined }, scene, homeOf));
}
/** Closes the views pinned for a workspace or a session that is no more. */
export function keepPinsFor(workspaces: readonly { id: string; tabs: readonly { id: string }[] }[]) {
  keepHomes(workspaces);
  commit(prune(latest, scope => workspaces.some(w => "workspace" in scope ? w.id === scope.workspace : w.tabs.some(t => t.id === scope.session))));
}

/** Makes a view in the footer `weight` times as wide as at first. */
export const widen = (id: string, weight: number) => commit(change(latest, id, v => ({ ...v, weight })));

/** Shares the height of two neighbours in the right column: `part` of both to the first. */
export function share(first: string, second: string, part: number) {
  const a = latest.list.find(v => v.id === first), b = latest.list.find(v => v.id === second);
  if (!a || !b) return;
  const both = a.weight + b.weight;
  const weight = both * Math.min(0.9, Math.max(0.1, part));
  commit(change(change(latest, first, v => ({ ...v, weight })), second, v => ({ ...v, weight: both - weight })));
}

/** The usage is always somewhere in the footer, on or off: first of all until the record says where. */
const USAGE: KeptPin = { side: "footer", scope: "all", on: true, weight: 1, view: { kind: "usage" } };
const isUsage = ({ view }: { view: { kind: string } }) => view.kind === "usage";
export const usageShown = () => views().list.some(isUsage);
/** Shows the usage where it was, or hides it. */
export function showUsage(on: boolean) {
  const open = latest.list.find(isUsage);
  if (on) keepPins(record(latest).map(pin => isUsage(pin) ? { ...pin, on } : pin));
  else if (open) close(open.id);
}

/** Shows the record as it is now. A pin that is still there keeps its view, running on as it was. */
export function showPins(kept: readonly KeptPin[], manage: boolean) {
  const pins = kept.some(isUsage) ? kept : [USAGE, ...kept];
  const changes = pinChanges(latest, pins, manage, canPin);
  if (!changes) return;
  const before = latest.list.filter(pinAt);
  const files: string[] = [];
  const now = changes.visible.map(({ side, scope, role, since, end, weight, view: kept }) => {
    const view = kept as PreviewView, place = { side, scope, role, since, end };
    const at = before.findIndex(v => (v.view.kind === view.kind || view.kind === "none") && addressOf(v.view) === addressOf(view));
    const own = at < 0 ? made(view, place) : before.splice(at, 1)[0]!;
    if (at < 0 && view.kind === "none") files.push(own.id);
    return { ...own, place, weight };
  });
  commit({ ...latest, list: [...latest.list.filter(v => !pinAt(v)), ...now], rest: changes.rest });
  for (const id of files) void reload(id);
}

let started = false;
/** Starts hearing the web pages. Once, as the stage comes up. */
export function startViews() {
  if (started) return;
  started = true;
  if (!localDesktop) return;
  watchOverlays();
  void onWebMoved(({ id, url, title }) => {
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
  const [dropped, setDropped] = createSignal<readonly Parameters<typeof putBack>[1][]>([]);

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
    const trimmed = target.trim();
    const reserved = picked ? previewAddress(trimmed) : null;
    if (picked && isFilesAddress(trimmed)) view = { kind: "folder", path: options.base() };
    else if (reserved) view = reserved;
    else if (isWeb(trimmed) && !browser) view = { kind: "web", url: trimmed, title: "" };
    else if (isWeb(trimmed) && !localDesktop) {
      // A remote device's browser is its own; the host's would open on the PC.
      window.open(trimmed, "_blank", "noopener,noreferrer");
      return false;
    } else if (picked && !isWeb(trimmed)) view = await readPath(trimmed, options.base());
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
    /** Closes a tab from the list of tabs, which stays up with the pane even after the last one. */
    drop(id: string) {
      const tabs = tabsOf(latest, session), at = tabs.findIndex(t => t.id === id);
      if (at < 0) return;
      const gone = { view: tabs[at]!, at, active: roomOf(latest, session).active === id };
      setDropped(list => [...list, gone].slice(-UNDO));
      commit(setRoom(remove(latest, id), session, { visible: true }));
    },
    /** How many of the tabs dropped last can come back. */
    undoable: () => dropped().length,
    /** The tab dropped last comes back. */
    undrop() {
      const last = dropped().at(-1);
      if (!last) return;
      setDropped(list => list.slice(0, -1));
      commit(putBack(latest, last));
    },
    /** The session is gone, and its tabs with it. */
    end: () => commit(closeRoom(latest, session)),
  };
}

export type SessionPreviews = ReturnType<typeof sessionPreviews>;

/** Opens what a plugin asks for: one of the app's windows or screens (`app/<name>`), or any address the preview's address
 * bar takes, beside `session`. Answers why it could not, or null. */
export async function openAddress(address: string, session: string | null): Promise<string | null> {
  const app = /^app\/(.*)$/i.exec(address.trim());
  if (app) return openAppWindow(app[1]!.trim()) ? null : "UNKNOWN_WINDOW";
  if (session === null) return "NO_SESSION";
  try {
    const shown = await sessionPreviews(session, { resolve: async () => null, base: () => null }).go(address, { picked: true });
    // The footer is under every screen, and the preview on one.
    if (shown) openAppWindow("session");
    return null;
  } catch (e) {
    return String(e);
  }
}
