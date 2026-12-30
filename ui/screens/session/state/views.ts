import { createSignal, onCleanup } from "solid-js";
import { previewPath } from "../../../services/files";
import { localDesktop } from "../../../services/host";
import type { SourcePreview } from "../../../services/terminal";
import { onWebMoved, webStep } from "../../../services/web";
import type { Audience, KeptPin, PaneSide } from "../../../services/workspaces";
import { openAppWindow } from "../../../shared/state/appWindows";
import type { Here } from "../../../shared/state/pinRules";
import { homeOf, keepHomes, keepPins } from "../../../shared/state/pins";
import { meetPlugins, showPlugin } from "./pluginScripts";
import { reloadFileDocument } from "./fileDocument";
import { workspaceFolderPath } from "./folderTreeState";
import { isFilesAddress, previewAddress } from "./previewAddress";
import { addressOf, isWeb, type PreviewView } from "./previewView";
import { defaultSystemPins } from "./systemViews";
import { add, change, EMPTY, pinChanges, pinned as pinnedIn, prune, putBack, record, remove, setRoom, SIDES, tabsOf, toPin, toTab, turnOff, type OpenView, type Place, type Room, type Views } from "./viewList";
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
// What the stage shows, which decides the pinned views to see and the default root for file/folder views.
export type Scene = Here & { folder?: string | null };
const emptyScene: Scene = { workspace: null, session: null, folder: null };
let sceneSource: (() => Scene) | undefined;
const shownScene = () => sceneSource?.() ?? emptyScene;
export const shownFolder = () => shownScene().folder ?? null;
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
export const allPins = () => views().list.filter(v => v.place !== "tab");
/** Whether a view in the footer is lined up to its right end. */
export const atEnd = (id: string) => !!pinAt(viewOf(id))?.end;
/** Says where every pane is; differs whenever one of them moved. */
export const arrangement = () => {
  return JSON.stringify([SIDES.map(side => pinned(side).map(v => [v.id, v.weight, !!pinAt(v)?.end])), views().room]);
};

// Changing a view, wherever it is.

/** View `id` moves on to `view`; what it showed goes on its back history. */
export function navigate(id: string, view: PreviewView) {
  commit(change(latest, id, v => ({ ...v, view, back: [...v.back, v.view].slice(-HISTORY), forward: [] })));
}
/** View `id` shows `file` at `line` (from 0); its back history gets the file it showed as it stood, at line `here`. */
export async function jumpTo(id: string, file: string, line: number, here: number) {
  const view = await readPath(`${file}:${line + 1}`, null);
  const open = latest.list.find(v => v.id === id);
  if (!view || !open) return false;
  const from = open.view.kind === "file" ? { ...open.view, source: { ...open.view.source, line: here + 1, column: null } } : open.view;
  commit(change(latest, id, v => ({ ...v, view, back: [...v.back, from].slice(-HISTORY), forward: [] })));
  return true;
}
export const replace = (id: string, view: PreviewView) => commit(change(latest, id, v => ({ ...v, view })));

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
  else if (view.kind === "file") {
    await reloadFileDocument(view.source.path);
  } else if (view.kind === "none") {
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
export const canPin = (view: PreviewView) => view.kind !== "web" || localDesktop;

export function bindScene(source: () => Scene) {
  sceneSource = source;
  onCleanup(() => { if (sceneSource === source) sceneSource = undefined; });
}

/** Initial pin audience: always starts narrow on the shown session, falling back only when no session is open. */
function firstFor(scene: Here): Audience {
  if (scene.session !== null) return { scope: { session: scene.session }, since: Date.now() };
  return { scope: scene.workspace === null ? "all" : { workspace: scene.workspace } };
}
const pinAt = (open: OpenView | undefined) => open && open.place !== "tab" ? open.place : null;
const find = (id: string) => latest.list.find(v => v.id === id);

/** Pins a view to a side, or moves a pinned one there as it is; `at` counts among the others of a side that
 * holds many, and in the footer among those at the same `end`. The right column lies under the preview, which folds to show it. */
export function pin(id: string, side: PaneSide, at?: number, end?: boolean) {
  const open = find(id);
  if (!open || !canPin(open.view)) return;
  const scene = shownScene();
  const others = pinnedIn(latest, side, scene).filter(v => v.id !== id && (side !== "footer" || !!pinAt(v)?.end === !!end));
  const next = toPin(latest, id, { ...(pinAt(open) ?? firstFor(scene)), side, end: end || undefined }, scene, homeOf, at === undefined ? undefined : others[at]?.id ?? null);
  commit(side === "sidebar_right" ? setRoom(next, { visible: false }) : next);
}
/** Puts a pinned view back among the preview's tabs. */
export const unpin = (id: string, at?: number) => commit(toTab(turnOff(latest, id, homeOf), id, at));
export const close = (id: string) => commit(remove(turnOff(latest, id, homeOf), id));

/** For whom a view can be pinned, by the narrowest first. */
export type Reach = "session" | "workspace" | "all";
/** Whom a pinned view is for: how far it reaches, and its role beside that of the shown session. */
export function audienceOf(view: OpenView | undefined): { reach: Reach; role?: string; shownRole?: string } {
  const { scope = "all", role } = pinAt(view) ?? {};
  return { reach: scope === "all" ? "all" : "workspace" in scope ? "workspace" : "session", role, shownRole: shownScene().role };
}
/** Pins a pinned view along the two axes (reach × role) in one step. */
export function aim(id: string, reach: Reach, role?: string) {
  const open = find(id), own = pinAt(open);
  if (!open || !own) return;
  const scene = shownScene();
  const { session, workspace } = scene;
  const scope = reach === "all" ? "all" : reach === "workspace" ? workspace !== null && { workspace } : session !== null && { session };
  if (!scope) return;
  commit(toPin(latest, id, {
    side: own.side,
    end: own.end,
    scope,
    role: reach === "session" ? undefined : role,
    since: reach === "session" ? Date.now() : undefined,
  }, scene, homeOf));
}
/** Closes the views pinned for a workspace or a session that is no more. */
export function keepPinsFor(workspaces: readonly { id: string; tabs: readonly { id: string }[] }[]) {
  keepHomes(workspaces);
  commit(prune(latest, scope => workspaces.some(w => "workspace" in scope ? w.id === scope.workspace : w.tabs.some(t => t.id === scope.session))));
}

/** The folder views on screen, which follow the shown workspace. */
const folders = new Set<string>();
/** Folder view `id` follows the shown workspace until the returned function is called. */
export function followWorkspace(id: string) {
  folders.add(id);
  return () => { folders.delete(id); };
}
/** The stage goes to another workspace: its folder views go to where that one was last browsed, or its `root`.
 * Called with the layout's own write, so the scene and its views change in one flush. */
export function moveFolders(workspace: string | null, root: string | null) {
  const saved = workspaceFolderPath(workspace);
  const path = saved !== undefined ? saved : root;
  for (const id of folders) replace(id, { kind: "folder", path });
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

const isUsage = ({ view }: { view: { kind: string } }) => view.kind === "usage";
export const usageShown = () => views().list.some(isUsage);
/** Shows the usage where it was, or hides it. */
export function showUsage(on: boolean) {
  const open = latest.list.find(isUsage);
  if (on) keepPins(record(latest).map(pin => isUsage(pin) ? { ...pin, on } : pin));
  else if (open) close(open.id);
}

const sameScope = (a: Audience["scope"], b: Audience["scope"]) =>
  a === b || (a !== "all" && b !== "all" && ("workspace" in a ? "workspace" in b && a.workspace === b.workspace : "session" in b && a.session === b.session));

/** Shows the record as it is now. A pin that is still there keeps its view, running on as it was. */
export function showPins(kept: readonly KeptPin[], manage: boolean) {
  const missing = defaultSystemPins().filter(def => !kept.some(pin => pin.view.kind === def.view.kind));
  const pins = missing.length ? [...missing, ...kept] : kept;
  const changes = pinChanges(latest, pins, manage, canPin);
  if (!changes) return;
  const before = latest.list.filter(pinAt);
  const files: string[] = [];
  const sameView = (v: OpenView, view: PreviewView) => (v.view.kind === view.kind || view.kind === "none") && addressOf(v.view) === addressOf(view);
  const now = changes.visible.map(({ side, scope, role, since, end, weight, view: kept }) => {
    const view = kept as PreviewView, place = { side, scope, role, since, end };
    // Prefer an existing view with the same audience (scope + role) so per-session/per-workspace instances stay bound to their own scene.
    let at = before.findIndex(v => { const own = pinAt(v); return !!own && sameView(v, view) && sameScope(own.scope, scope) && own.role === role; });
    if (at < 0) at = before.findIndex(v => sameView(v, view));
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

// Global preview tabs.

const [dropped, setDropped] = createSignal<readonly Parameters<typeof putBack>[1][]>([]);
const set = (room: Partial<Room>) => commit(setRoom(latest, room));

/** An already open file takes the new position in its own tab. */
function open(view: PreviewView) {
  const same = view.kind === "file"
    ? tabsOf(latest).find(t => t.view.kind === "file" && addressOf(t.view) === addressOf(view)) : undefined;
  const tab = same ?? made(view, "tab");
  commit(setRoom(same ? change(latest, same.id, t => ({ ...t, view })) : add(latest, tab), { active: tab.id, visible: true }));
}

/** Opens `target` in tab `into`, or in a tab of its own. A web address opens in a web tab, or in
 * the system browser with `browser`. `picked`: the user chose `target` here (folder, address bar,
 * bookmark), not from a session's output. Relative paths and `files` use `base` (defaults to the
 * shown scene's folder). False when there was nothing to show here. */
async function go(target: string, how: {
  into?: string; browser?: boolean; picked?: boolean;
  resolve?: (target: string) => Promise<SourcePreview | null>;
  base?: string | null;
} = {}) {
  const { into, browser = false, picked = false, resolve, base = shownFolder() } = how;
  let view: PreviewView | null;
  const trimmed = target.trim();
  const reserved = picked ? previewAddress(trimmed) : null;
  if (picked && isFilesAddress(trimmed)) view = { kind: "folder", path: base };
  else if (reserved) view = reserved;
  else if (isWeb(trimmed) && !browser) view = { kind: "web", url: trimmed, title: "" };
  else if (isWeb(trimmed) && !localDesktop) {
    // A remote device's browser is its own; the host's would open on the PC.
    window.open(trimmed, "_blank", "noopener,noreferrer");
    return false;
  } else if (picked && !isWeb(trimmed)) view = await readPath(trimmed, base);
  else view = resolve ? read(await resolve(target)) : null;
  if (!view) return false;
  if (into !== undefined && latest.list.some(t => t.id === into)) navigate(into, view);
  else open(view);
  return true;
}

/** The app's single global preview: shared across sessions so idle sessions never hold hidden tabs. */
export const globalPreviews = {
  tabs: () => tabsOf(views()),
  active: () => { const id = views().room.active; return views().list.find(t => t.id === id) ?? null; },
  visible: () => views().room.visible,
  show: () => set({ visible: true }),
  hide: () => set({ visible: false }),
  home: () => set({ active: null }),
  select: (id: string | null) => set({ active: id }),
  move: (id: string, at: number) => commit(toTab(latest, id, at)),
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
    const tabs = tabsOf(latest), at = tabs.findIndex(t => t.id === id);
    if (at < 0) return;
    const gone = { view: tabs[at]!, at, active: latest.room.active === id };
    setDropped(list => [...list, gone].slice(-UNDO));
    commit(setRoom(remove(latest, id), { visible: true }));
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
};

export type SessionPreviews = typeof globalPreviews;

/** Binds a session's own link resolver to the global preview (for links clicked inside a chat or terminal). */
export function sessionLinkPreviews(resolve: (target: string) => Promise<SourcePreview | null>): SessionPreviews {
  return {
    ...globalPreviews,
    go: (target, how = {}) => globalPreviews.go(target, { resolve, ...how }),
  };
}

/** Opens what a plugin asks for: one of the app's windows or screens (`app/<name>`), or any address the preview's address
 * bar takes. Answers why it could not, or null. */
export async function openAddress(address: string): Promise<string | null> {
  const app = /^app\/(.*)$/i.exec(address.trim());
  if (app) return openAppWindow(app[1]!.trim()) ? null : "UNKNOWN_WINDOW";
  try {
    const shown = await globalPreviews.go(address, { picked: true });
    // The footer is under every screen, and the preview on one.
    if (shown) openAppWindow("session");
    return null;
  } catch (e) {
    return String(e);
  }
}
