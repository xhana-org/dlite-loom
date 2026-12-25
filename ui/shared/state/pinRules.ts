import type { Audience, KeptPin, Side } from "../../services/workspaces";

// Which pinned views a session shows, as plain values. The host answers agents by the same rules
// (modules/workspace/src/pins.rs), and tests/pin-cases.json beside it holds the two together.

/** A session, the workspace it is in and its role; no session: the workspace's sessions of that role. */
export interface Here { workspace: string | null; session: string | null; role?: string }
/** The workspace a session is in. */
export type Home = (session: string) => string | undefined;

/** The sides that hold any number of views, none hiding another. */
const HOLDS_MANY: readonly Side[] = ["sidebar_right", "footer", "background"];
export const holdsMany = (side: Side) => HOLDS_MANY.includes(side);

const viewKey = ({ view }: KeptPin) => `${view.kind}:${view.name ?? view.path ?? view.url ?? ""}`;
/** For how many: what is for fewer goes before what is for more. */
export const width = ({ scope, role }: Audience) => (scope === "all" ? 4 : "workspace" in scope ? 2 : 0) + (role === undefined ? 1 : 0);
export const holds = ({ scope, role }: Audience, here: Here) => (role === undefined || role === here.role) &&
  (scope === "all" || ("workspace" in scope ? scope.workspace === here.workspace : scope.session === here.session));
/** Whether all of `other`'s sessions are among `own`'s. */
function covers(own: Audience, other: Audience, home: Home) {
  if (own.role !== undefined && own.role !== other.role) return false;
  if (own.scope === "all") return true;
  if (other.scope === "all") return false;
  if ("session" in own.scope) return "session" in other.scope && own.scope.session === other.scope.session;
  return own.scope.workspace === ("workspace" in other.scope ? other.scope.workspace : home(other.scope.session));
}
const narrowest = <P extends KeptPin>(pins: readonly P[]) => pins.reduce<P | undefined>((a, b) => a && width(a) <= width(b) ? a : b, undefined);

/** What `here` shows: of each view the pin for the fewest, when that is on, and of those at a side which holds one,
 * again the pin for the fewest. */
export function shown<P extends KeptPin>(pins: readonly P[], here: Here): P[] {
  const held = pins.filter(pin => holds(pin, here));
  const stand = held.filter(pin => pin.on && narrowest(held.filter(p => viewKey(p) === viewKey(pin))) === pin);
  return stand.filter(pin => holdsMany(pin.side) || narrowest(stand.filter(p => p.side === pin.side)) === pin);
}

/** The pins left once `pin` is put for its audience. The last word holds: what was said of its view for any of them goes. */
export const besides = <P extends KeptPin>(pins: readonly P[], pin: KeptPin, home: Home) =>
  pins.filter(p => viewKey(p) !== viewKey(pin) || !covers(pin, p, home));

/** The pins with plugin `name` turned on for an audience, where it was last, or off. One never placed, or whose place
 * another view took, goes to the right column; one with no view stands in the background. */
export function turned(pins: readonly KeptPin[], name: string, audience: Audience, on: boolean, here: Here, home: Home, view = true): KeptPin[] {
  const plugin: KeptPin = { side: view ? "sidebar_right" : "background", ...audience, on, weight: 1, view: { kind: "plugin", name } };
  const own = (p: KeptPin) => viewKey(p) === viewKey(plugin);
  const last = narrowest(pins.filter(p => own(p) && covers(p, audience, home)));
  const rest = besides(pins, plugin, home);
  const there = shown(rest, here);
  // What is said for more says the same: no exception to it is needed.
  if (on && last && there.some(p => own(p) && p.side === last.side)) return rest;
  const taken = on && there.some(p => p.side === last?.side && !holdsMany(p.side) && !own(p) && width(p) <= width(audience));
  return [...rest, { ...plugin, side: last && !taken ? last.side : plugin.side, weight: last?.weight ?? 1, ...(last?.end ? { end: true } : {}) }];
}

/** Tells one record from another by what it says, however it is written. */
export const signOf = (pins: readonly KeptPin[]) => JSON.stringify(pins.map(p => [p.side, p.since ?? null, p.scope, p.role ?? null, p.on, p.weight, p.end ?? false, viewKey(p)]));
