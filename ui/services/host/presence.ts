// Which desktops are there, for someone who looks at a list of them. Each is asked once (`ask`, answered by
// `here`), and what it said stays until it says otherwise. No link is opened for it and nothing is tried
// again: only the desktop chosen has a link. That one answers when called is all it says, not that a command
// gets through to it: nothing but a list reads this.
import { targets } from "./easyTarget";
import type { EasyProblem } from "./easyTarget";
import { ANSWER_MS, openSocket, within } from "./reach";
import { heardVersion } from "./version";

/** wait: asked for the first time, no answer yet · on: it answered · off: it did not · none: this device could not ask. */
export type Light = "wait"|"on"|"off"|"none";
export type Seen = Record<string, { light:Light; version:string|null }>;
/** The webgate hands its own to the UI (pageWebgate.ts), so this shape never changes. */
export type Presence = {
  /** Asks each of these desktops once. */
  ask(hosts:string[]): void;
  /** Hears of every desktop known of, now and on each change. */
  watch(heard:(seen:Seen)=>void): void;
};

/** Kept while the app is open, over the page load that a change of desktop is. */
const KEY = "loom.presence";

/** What a question or a try to connect that failed tells of the desktop. */
const TELLS: Partial<Record<EasyProblem, Light>> =
  { NO_ANSWER:"off", NO_RELAY:"none", NO_ROUTE:"on", DENIED:"on", BUSY:"on", REMOTE_OFF:"on" };

/** The version of the page's own host: its first message says it. */
async function askOrigin() {
  const wire = await openSocket();
  const first = await new Promise<string>(resolve => { wire.onmessage = resolve; });
  wire.close();
  return heardVersion(JSON.parse(first).version);
}
/** Rejects when no answer came in time; `there` may still hear a late one. */
async function question(host:string, there:(version:string|null)=>void) {
  if (host === "origin") return within(ANSWER_MS, askOrigin().then(there), "").catch(() => { throw "NO_ANSWER"; });
  return (await import("./easy")).askEasy(targets().find(t => t.host === host)!, there);
}

export function createPresence() {
  let seen: Seen = JSON.parse(sessionStorage.getItem(KEY) ?? "{}");
  const watchers: ((seen:Seen)=>void)[] = [];
  /** The question each was asked last: one before it that runs out of time tells nothing any more. */
  const last: Record<string, object> = {};
  /** What it last said, if anything. */
  const said = (host:string) => { const light = seen[host]?.light; return light === "on" || light === "off" ? light : null; };

  function learn(host:string, light:Light, version = seen[host]?.version ?? null) {
    seen = { ...seen, [host]:{ light, version } };
    sessionStorage.setItem(KEY, JSON.stringify(seen));
    for (const heard of watchers) heard(seen);
  }
  /** The desktop is being asked, or tried: its answer comes from there. */
  const asked = (host:string) => learn(host, said(host) ?? "wait");
  const failed = (host:string, why:unknown) => learn(host, TELLS[why as EasyProblem] ?? said(host) ?? "none");

  return {
    ask(hosts:string[]) {
      for (const host of hosts) {
        asked(host);
        const mine = last[host] = {};
        question(host, version => learn(host, "on", version)).catch(why => { if (last[host] === mine) failed(host, why); });
      }
    },
    watch(heard:(seen:Seen)=>void) { watchers.push(heard); heard(seen); },
    asked, learn, failed,
  };
}
