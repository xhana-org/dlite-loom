// Which desktops are there. Each is asked once, when someone wants to know, and what it said stays until it
// says otherwise. No link is opened for it and nothing is tried again: only the desktop chosen has a link.
import { targets } from "./easyTarget";
import type { EasyProblem } from "./easyTarget";
import { ANSWER_MS, openSocket, within } from "./reach";

/** wait: asked for the first time, no answer yet · on: it answered · off: it did not · none: this device could not ask. */
export type Light = "wait"|"on"|"off"|"none";
export type Seen = Record<string, { light:Light; version:string|null }>;
/** The webgate hands its own to the UI (pageWebgate.ts), so this shape never changes. */
export type Presence = {
  /** Asks each of these desktops once. */
  ask(hosts:string[]): void;
  /** Hears of every desktop known of, now and on each change; returns the unsubscribe. */
  watch(heard:(seen:Seen)=>void): ()=>void;
};

/** Kept while the app is open, over the page load that a change of desktop is. `on`: null when it could not be asked. */
const KEY = "loom.presence";
type Fact = { on:boolean|null; version:string|null };
function stored(): Record<string, Fact> {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") ?? {}; } catch { return {}; }
}

/** What a question or a try to connect that failed tells of the desktop. */
const TELLS: Partial<Record<EasyProblem, boolean|null>> =
  { NO_ANSWER:false, NO_RELAY:null, NO_ROUTE:true, DENIED:true, BUSY:true, REMOTE_OFF:true };

/** The version of the page's own host: its first message says it. */
async function askOrigin() {
  const wire = await openSocket().catch(() => { throw "NO_ANSWER"; });
  const first = new Promise<string>((resolve, reject) => { wire.onmessage = resolve; wire.onclose = () => reject("NO_ANSWER"); });
  try { return (JSON.parse(await first).version ?? null) as string|null; } finally { wire.close(); }
}
/** Rejects when no answer came in time; `there` may still hear a late one. */
async function question(host:string, there:(version:string|null)=>void) {
  if (host === "origin") return within(ANSWER_MS, askOrigin().then(there), "NO_ANSWER");
  const target = targets().find(t => t.host === host);
  if (!target) throw "GONE";
  return (await import("./easy")).askEasy(target, there);
}

export function createPresence() {
  let facts = stored();
  const waiting = new Set<string>();
  const watchers = new Set<(seen:Seen)=>void>();

  const light = (host:string): Light => {
    const on = facts[host]?.on ?? null;
    return on === null ? waiting.has(host) ? "wait" : "none" : on ? "on" : "off";
  };
  const seen = (): Seen => Object.fromEntries([...new Set([...Object.keys(facts), ...waiting])]
    .map(host => [host, { light:light(host), version:facts[host]?.version ?? null }]));
  const tell = () => { for (const heard of watchers) heard(seen()); };

  /** The desktop is being tried: its answer comes from there. */
  function asked(host:string) { waiting.add(host); tell(); }
  function learn(host:string, on:boolean|null, version = facts[host]?.version ?? null) {
    waiting.delete(host);
    facts = { ...facts, [host]:{ on, version } };
    sessionStorage.setItem(KEY, JSON.stringify(facts));
    tell();
  }
  function failed(host:string, why:unknown) {
    const on = TELLS[why as EasyProblem];
    if (on !== undefined) return learn(host, on);
    waiting.delete(host);
    tell();
  }

  return {
    ask(hosts:string[]) {
      for (const host of hosts) {
        if (waiting.has(host)) continue;
        asked(host);
        question(host, version => learn(host, true, version)).catch(why => failed(host, why));
      }
    },
    watch(heard:(seen:Seen)=>void) {
      watchers.add(heard);
      heard(seen());
      return () => { watchers.delete(heard); };
    },
    asked, learn, failed,
  };
}
