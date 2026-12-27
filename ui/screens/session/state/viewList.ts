import type { Audience, KeptPin, Scope, PaneSide } from "../../../services/workspaces";
import { besides, holds, holdsMany, shown, signOf, width, type Here, type Home } from "../../../shared/state/pinRules.ts";
import type { PreviewView } from "./previewView";
import { systemViewOf } from "./systemViews.ts";

// Every open view and where it sits, as plain values. What the changes mean to the host and the
// screen is views.ts.

/** The sides a view shows at. */
export const SIDES = ["header", "footer", "composer", "sidebar_right"] as const satisfies readonly PaneSide[];
/** A view is a tab in the global preview, or pinned to a side for an audience. */
export type Pin = Audience & { side: PaneSide; end?: boolean };
export type Place = "tab" | Pin;

/** An open view and the views it went through: `back` newest last, `forward` the ones stepped back from. */
export interface OpenView {
  id: string;
  place: Place;
  view: PreviewView;
  back: PreviewView[];
  forward: PreviewView[];
  /** Rises when the user reloads it. */
  loads: number;
  /** Its share of the right column, against its neighbours'; in the footer, its width against the first one it had. */
  weight: number;
}

/** The global preview: which tab shows, and whether the pane is up. Folded, its tabs stay. */
export interface Room { active: string | null; visible: boolean }

export interface Views {
  list: readonly OpenView[];
  /** The pins with no view open here: turned off, or in the background, or of a kind this device cannot show. */
  rest: readonly KeptPin[];
  room: Room;
}

const CLOSED: Room = { active: null, visible: false };
export const EMPTY: Views = { list: [], rest: [], room: CLOSED };

export const tabsOf = (views: Views) => views.list.filter(v => v.place === "tab");
const pinOf = (view: OpenView): Pin | null => view.place === "tab" ? null : view.place;

/** A pinned view as it is kept: a file by its path, read again where it shows. */
const keptAs = ({ view, weight }: OpenView, pin: Pin, on = true): KeptPin => ({ ...pin, on, weight,
  view: view.kind === "file" ? { kind: "none", path: view.source.path, reason: "reading" } as PreviewView : view });
const standing = (views: Views) => views.list.flatMap(v => { const pin = pinOf(v); return pin ? [{ ...keptAs(v, pin), id: v.id }] : []; });
/** The record of pins these views make. */
export const record = (views: Views): KeptPin[] => [...standing(views).map(({ id: _, ...pin }) => pin), ...views.rest];

/** The same saved pins can move between open and hidden when the device's scope changes. */
export function pinChanges(views: Views, pins: readonly KeptPin[], manage: boolean, canPin: (view: PreviewView) => boolean) {
  const visible: (KeptPin & { side: PaneSide })[] = [], rest: KeptPin[] = [];
  for (const pin of pins) {
    if (pin.on && pin.side !== "background" && canPin(pin.view as PreviewView) && (pin.view.kind !== "plugin" || manage)) {
      visible.push({ ...pin, side: pin.side });
    } else rest.push(pin);
  }
  if (rest.length === views.rest.length && signOf([...visible, ...rest]) === signOf(record(views))) return null;
  return { visible, rest };
}

/** The pins the scene shows, over those turned off or with nothing to show for it. */
const shownIn = (views: Views, scene: Here) => shown<KeptPin & { id?: string }>([...standing(views), ...views.rest.filter(p => !p.on || p.side === "background")], scene);
/** The pinned views to see on a side, in order. */
export const pinned = (views: Views, side: PaneSide, scene: Here): OpenView[] =>
  shownIn(views, scene).filter(p => p.side === side).flatMap(p => views.list.find(v => v.id === p.id) ?? []);
/** Drops what view `id`, pinned as `pin`, has the last word on. */
function claim(views: Views, id: string, pin: KeptPin, home: Home): Views {
  const left = new Set(besides(standing(views), pin, home).map(p => p.id));
  return { ...views, list: views.list.filter(v => v.id === id || !pinOf(v) || left.has(v.id)), rest: besides(views.rest, pin, home) };
}
/** A pinned plugin (or built-in system view) that leaves its place keeps it, for when it is on again. */
export function turnOff(views: Views, id: string, home: Home): Views {
  const view = views.list.find(v => v.id === id);
  const pin = view && pinOf(view);
  if (!pin || view.view.kind !== "plugin" && !systemViewOf(view.view.kind)?.persistPinOff) return views;
  const off = keptAs(view, pin, false);
  const next = claim(views, id, off, home);
  return { ...next, rest: [...next.rest, off] };
}
export const setRoom = (views: Views, room: Partial<Room>): Views =>
  ({ ...views, room: { ...views.room, ...room } });
export const change = (views: Views, id: string, next: (view: OpenView) => OpenView): Views =>
  ({ ...views, list: views.list.map(v => v.id === id ? next(v) : v) });

/** Puts `view` in the list, before the view `before` (at the end without it). */
export function add(views: Views, view: OpenView, before?: string): Views {
  const at = before === undefined ? -1 : views.list.findIndex(v => v.id === before);
  const list = views.list.slice();
  list.splice(at < 0 ? list.length : at, 0, view);
  return { ...views, list };
}

/** Takes a view out. If the shown tab goes, shows its right neighbour, or the left one at the end;
 * with none left the preview stays open on its home screen (`active: null`). */
export function remove(views: Views, id: string): Views {
  const view = views.list.find(v => v.id === id);
  if (!view) return views;
  const next = { ...views, list: views.list.filter(v => v !== view) };
  if (view.place !== "tab") return next;
  const at = tabsOf(views).indexOf(view);
  const left = tabsOf(next);
  const { room } = views;
  return setRoom(next, {
    active: room.active === id ? left[Math.min(at, left.length - 1)]?.id ?? null : room.active,
  });
}

/** Puts a tab taken out back where it was, `at` among the tabs, shown again if it was. The pane stays up. */
export function putBack(views: Views, { view, at, active }: { view: OpenView; at: number; active: boolean }): Views {
  if (view.place !== "tab" || views.list.some(v => v.id === view.id)) return views;
  const next = add(views, view, tabsOf(views)[at]?.id);
  return setRoom(next, { active: active ? view.id : views.room.active ?? view.id });
}

/** Moves a view to the preview's tabs, at `at` among them, and shows it if it was not one of them. */
export function toTab(views: Views, id: string, at = Infinity): Views {
  const view = views.list.find(v => v.id === id);
  if (!view) return views;
  const own = view.place === "tab";
  if (own && tabsOf(views)[at] === view) return views;
  const rest = own ? { ...views, list: views.list.filter(v => v !== view) } : remove(views, id);
  const next = add(rest, { ...view, place: "tab" }, tabsOf(rest)[at]?.id);
  return own ? next : setRoom(next, { active: id, visible: true });
}

/** Pins a view, so that `scene` shows it there. Where one fits, those that would hide it or be on the
 * same terms go: to the side the newcomer leaves if that holds one too, or else to the preview tabs.
 * One pinned for more stays under it, for the other sessions. It goes before the view `before`, or last of all (null). */
export function toPin(all: Views, id: string, pin: Pin, scene: Here, home: Home, before?: string | null): Views {
  const view = all.list.find(v => v.id === id);
  if (!view) return all;
  const views = claim(all, id, keptAs(view, pin), home);
  const from = pinOf(view);
  let next = from?.side === pin.side && holdsMany(pin.side) && before === undefined
    ? change(views, id, v => ({ ...v, place: pin }))
    : add(remove(views, id), { ...view, place: pin, weight: from?.side === pin.side ? view.weight : 1 }, before ?? undefined);
  if (holdsMany(pin.side)) return next;
  const free = from && !holdsMany(from.side) && from.side !== pin.side ? from.side : null;
  for (const other of next.list) {
    const own = pinOf(other);
    if (other.id === id || own?.side !== pin.side || !holds(own, scene) || width(own) > width(pin)) continue;
    if (free) next = change(next, other.id, v => ({ ...v, place: { ...own, side: free } }));
    else {
      next = add(remove(next, other.id), { ...other, place: "tab" });
      if (next.room.active === null) next = setRoom(next, { active: other.id });
    }
  }
  return next;
}

/** Takes out the views pinned for workspaces and sessions that are gone. */
export function prune(views: Views, exists: (scope: Exclude<Scope, "all">) => boolean): Views {
  const stays = (pin: Audience | null) => !pin || pin.scope === "all" || exists(pin.scope);
  const list = views.list.filter(v => stays(pinOf(v))), rest = views.rest.filter(stays);
  return list.length === views.list.length && rest.length === views.rest.length ? views : { ...views, list, rest };
}
