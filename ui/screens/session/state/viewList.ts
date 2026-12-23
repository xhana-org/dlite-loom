import type { PreviewView } from "./previewView";

// Every open view and where it sits, as plain values. What the changes mean to the host and the
// screen is views.ts.

/** Where a pinned view sits: above or below the chat or just above its composer (one each), or stacked
 * in the right column. */
export const SIDES = ["top", "bottom", "composer", "right"] as const;
export type Side = typeof SIDES[number];
/** Where a pinned view shows: with every session, with the sessions of a workspace, or with one session. */
export type Scope = "all" | { workspace: string } | { session: string };
/** A view is a tab in a session's preview, or pinned to a side. */
export type Pin = { side: Side; scope: Scope };
export type Place = { session: string } | Pin;
/** What the stage shows now. */
export interface Scene { workspace: string | null; session: string | null }

/** An open view and the views it went through: `back` newest last, `forward` the ones stepped back from. */
export interface OpenView {
  id: string;
  place: Place;
  view: PreviewView;
  back: PreviewView[];
  forward: PreviewView[];
  /** Rises when the user reloads it. */
  loads: number;
  /** Its share of the right column, against its neighbours'. */
  weight: number;
}

/** A session's preview: which tab shows, and whether the pane is up. Folded, its tabs stay. */
export interface Room { active: string | null; visible: boolean }

export interface Views {
  list: readonly OpenView[];
  rooms: Readonly<Record<string, Room>>;
}

const CLOSED: Room = { active: null, visible: false };
export const EMPTY: Views = { list: [], rooms: {} };

export const tabsOf = (views: Views, session: string) => views.list.filter(v => "session" in v.place && v.place.session === session);
const pinOf = (view: OpenView): Pin | null => "side" in view.place ? view.place : null;

const width = (scope: Scope) => scope === "all" ? 2 : "workspace" in scope ? 1 : 0;
const showsIn = (scope: Scope, scene: Scene) => scope === "all" ||
  ("workspace" in scope ? scope.workspace === scene.workspace : scope.session === scene.session);
/** The pinned views `scene` has on a side, in order, seen or not. */
const pinsIn = (views: Views, side: Side, scene: Scene) =>
  views.list.filter(v => { const pin = pinOf(v); return pin?.side === side && showsIn(pin.scope, scene); });
/** The pinned views to see on a side. Where one fits, the one pinned for the least shows, over the others. */
export function pinned(views: Views, side: Side, scene: Scene): OpenView[] {
  const pins = pinsIn(views, side, scene);
  if (side === "right" || pins.length < 2) return pins;
  return [pins.reduce((a, b) => width(pinOf(b)!.scope) < width(pinOf(a)!.scope) ? b : a)];
}
export const roomOf = (views: Views, session: string) => views.rooms[session] ?? CLOSED;
export const setRoom = (views: Views, session: string, room: Partial<Room>): Views =>
  ({ ...views, rooms: { ...views.rooms, [session]: { ...roomOf(views, session), ...room } } });
export const change = (views: Views, id: string, next: (view: OpenView) => OpenView): Views =>
  ({ ...views, list: views.list.map(v => v.id === id ? next(v) : v) });

/** Puts `view` in the list, before the view `before` (at the end without it). */
export function add(views: Views, view: OpenView, before?: string): Views {
  const at = before === undefined ? -1 : views.list.findIndex(v => v.id === before);
  const list = views.list.slice();
  list.splice(at < 0 ? list.length : at, 0, view);
  return { ...views, list };
}

/** Takes a view out. A session whose shown tab goes shows its right neighbour, or the left one at
 * the end; with none left its pane folds. */
export function remove(views: Views, id: string): Views {
  const view = views.list.find(v => v.id === id);
  if (!view) return views;
  const next = { ...views, list: views.list.filter(v => v !== view) };
  if (!("session" in view.place)) return next;
  const { session } = view.place;
  const at = tabsOf(views, session).indexOf(view);
  const left = tabsOf(next, session);
  const room = roomOf(views, session);
  return setRoom(next, session, {
    active: room.active === id ? left[Math.min(at, left.length - 1)]?.id ?? null : room.active,
    visible: room.visible && left.length > 0,
  });
}

/** Moves a view to `session`'s tabs, at `at` among them, and shows it if it was not one of them. */
export function toTab(views: Views, id: string, session: string, at = Infinity): Views {
  const view = views.list.find(v => v.id === id);
  if (!view) return views;
  const own = "session" in view.place && view.place.session === session;
  if (own && tabsOf(views, session)[at] === view) return views;
  const rest = own ? { ...views, list: views.list.filter(v => v !== view) } : remove(views, id);
  const next = add(rest, { ...view, place: { session } }, tabsOf(rest, session)[at]?.id);
  return own ? next : setRoom(next, session, { active: id, visible: true });
}

/** Pins a view, so that `scene` shows it there. Where one fits, those that would hide it or be on the
 * same terms go: to the side the newcomer leaves if that holds one too, or else to the scene's tabs.
 * One pinned for more stays under it, for the other sessions. */
export function toPin(views: Views, id: string, pin: Pin, scene: Scene, before?: string): Views {
  const view = views.list.find(v => v.id === id);
  if (!view) return views;
  const from = pinOf(view);
  let next = from?.side === pin.side && pin.side === "right" && before === undefined
    ? change(views, id, v => ({ ...v, place: pin }))
    : add(remove(views, id), { ...view, place: pin, weight: from?.side === pin.side ? view.weight : 1 }, before);
  if (pin.side === "right") return next;
  const free = from && from.side !== "right" && from.side !== pin.side ? from.side : null;
  for (const other of pinsIn(next, pin.side, scene)) {
    const { scope } = pinOf(other)!;
    if (other.id === id || width(scope) > width(pin.scope)) continue;
    if (free) next = change(next, other.id, v => ({ ...v, place: { side: free, scope } }));
    else if (scene.session === null) return views;
    else {
      const { session } = scene;
      next = add(remove(next, other.id), { ...other, place: { session } });
      if (roomOf(next, session).active === null) next = setRoom(next, session, { active: other.id });
    }
  }
  return next;
}

/** Takes out the views pinned for workspaces and sessions that are gone. */
export function prune(views: Views, exists: (scope: Exclude<Scope, "all">) => boolean): Views {
  const list = views.list.filter(v => { const scope = pinOf(v)?.scope ?? "all"; return scope === "all" || exists(scope); });
  return list.length === views.list.length ? views : { ...views, list };
}

/** A session closed: its tabs go with it. */
export function closeRoom(views: Views, session: string): Views {
  const { [session]: _, ...rooms } = views.rooms;
  return { list: views.list.filter(v => !("session" in v.place) || v.place.session !== session), rooms };
}
