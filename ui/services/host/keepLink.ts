import type { EasyProblem } from "./easyTarget";
import { desktop } from "../native.ts";

/** A message link, open. */
export type Wire = {
  send(text:string): void;
  close(code?:number): void;
  onmessage: (text:string)=>void;
  onclose: (code:number)=>void;
};

/** Another window of this device took the connection (rtc_host::CLOSE_ELSEWHERE). */
export const ELSEWHERE = 4010;
/** Why a link did not open. UNREACHED: the page's own host could not be connected to (reach.ts); the rest are Easy Connect's. */
export type Problem = EasyProblem|"UNREACHED";
/** Why there is no link: the close code of one that was open, or why it did not open. */
export type Why = number|Problem;
/** The one the link is kept for. */
export type LinkUser = {
  /** One is being opened. */
  trying(): void;
  /** Open, nothing heard on it yet. The user sets `onmessage` at once and leaves `onclose` alone. */
  opened(wire:Wire): void;
  ended(why:Why): void;
};
/**
 * A link kept open. The webgate of one version hands its own to the UI of another (pageWebgate.ts),
 * so this shape, `LinkUser` and `Wire` never change.
 */
export type KeptLink = {
  /** Starts keeping it for `user`. When it is kept already, `user` takes over and hears where it stands. */
  start(user:LinkUser): void;
  stop(): void;
  /** Drops what there is and connects now (the user asked, or signs in anew). */
  retry(): void;
};

/** The close codes of a link on which something came that cannot be read, or is too large (rtcWire.ts). */
export const UNREADABLE: ReadonlySet<Why> = new Set<Why>([1002, 1009]);
/** Connecting again by itself would not help: another window has it, the desktop refused, or what it sends cannot be read. */
const FOR_THE_USER = new Set<Why>([ELSEWHERE, "DENIED", ...UNREADABLE]);
/** No word from the desktop. In a page nobody looks at that tells nothing of it: the device may hold the page back. */
const UNHEARD = new Set<Why>(["NO_ANSWER", "NO_RELAY", "NO_ROUTE", "UNREACHED", "FAILED"]);
const FIRST_MS = 500;
/**
 * The longest wait between tries: while the page is looked at, and while it is not. The desktop's window in
 * the tray looks as often as an open one: its agents work on, and wait for the other computer.
 */
const MOST_MS = { visible:10_000, hidden:desktop ? 10_000 : 300_000 };
/** The longest wait while the desktop is listened for: it says so itself when it is up, so a try only makes up for a word that was lost. */
const LISTENING_MS = 60_000;
/** A link that lasted this long was a good one: the waits start over. */
const STEADY_MS = 10_000;

/**
 * Keeps a link from `open` for as long as it is wanted. The only place that decides when to connect
 * again: always, waiting longer each time, except for `FOR_THE_USER`. `open` hears how many tries failed
 * in a row. A page back in front, or a
 * network that is back, does not wait; a link that looks open then is given to `check`, which closes
 * it if it is dead. `missed` hears why a try did not open, unless a later one took its place
 * or it was `UNHEARD` while hidden, which `user` hears as a plain drop. `listen` hears a desktop that did not
 * answer say that it is up, which is tried at once; it resolves to what ends the listening.
 */
export function keepLink(open:(failed:number)=>Promise<Wire>, check?:()=>void, missed?:(why:Why)=>void, listen?:(up:()=>void)=>Promise<()=>void>): KeptLink {
  let user: LinkUser|null = null;
  let started = false;
  let wire: Wire|null = null;
  /** How the last one ended; null while one is open or being opened. */
  let last: Why|null = null;
  let turn = 0, failed = 0;
  let timer: number|undefined;
  /** Ends the listening; null while there is none. */
  let unlisten: (()=>void)|null = null;

  function deafen() {
    unlisten?.();
    unlisten = null;
  }

  function hear() {
    deafen();
    const ear = listen!(() => { if (unlisten === end) retry(); });
    const end = () => void ear.then(close => close(), () => {});
    unlisten = end;
  }

  async function attempt() {
    const mine = ++turn;
    last = null;
    user!.trying();
    let next: Wire;
    try { next = await open(failed); }
    catch (why) {
      if (mine !== turn) return;
      if (listen && why === "NO_ANSWER") hear(); else deafen();
      if (document.visibilityState === "hidden" && UNHEARD.has(why as Why)) return ended(1006);
      missed?.(why as Why);
      ended(why as Why);
      return;
    }
    if (mine !== turn) { next.close(); return; }
    deafen();
    const since = Date.now();
    wire = next;
    next.onclose = code => {
      if (wire !== next) return;
      wire = null;
      if (Date.now() - since > STEADY_MS) failed = 0;
      ended(code);
    };
    user!.opened(next);
  }

  function ended(why:Why) {
    last = why;
    if (!FOR_THE_USER.has(why)) {
      const most = Math.max(MOST_MS[document.visibilityState], unlisten ? LISTENING_MS : 0);
      timer = window.setTimeout(() => void attempt(), Math.min(FIRST_MS * 2 ** failed++, most));
    }
    user!.ended(why);
  }

  function drop() {
    turn++;
    clearTimeout(timer);
    deafen();
    const old = wire;
    wire = null;
    old?.close();
    failed = 0;
  }

  function retry() {
    if (!started) return;
    drop();
    void attempt();
  }

  function back() {
    if (document.visibilityState === "hidden") return;
    if (wire) check?.();
    else if (last === null || !FOR_THE_USER.has(last)) retry();
  }

  return {
    start(next) {
      user = next;
      if (!started) {
        started = true;
        document.addEventListener("visibilitychange", back);
        window.addEventListener("online", back);
        void attempt();
      } else if (wire) next.opened(wire);
      else if (last !== null) next.ended(last);
      else next.trying();
    },
    stop() {
      started = false;
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("online", back);
      drop();
    },
    retry,
  };
}
