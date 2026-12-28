// Which desktop an Easy Connect page reaches. Kept apart from easy.ts (the WebRTC and Nostr
// side), which only an Easy Connect page loads.
//
// The QR link opens this web app with `#h=<desktop key>&t=<ticket>&r=<relays>`. The fragment never
// reaches the site's server, and the page takes it out of the address at once: what it carries is
// kept in this browser's storage, the ticket only until it is used. A home-screen app may not
// share that storage (iOS) and opens without the fragment, so it takes the same link pasted in.

//
// The desktop app's window has them from the app instead (desktopKey.ts), read once as the page loads.

import { desktop as inApp } from "../native.ts";
import * as app from "./desktopKey.ts";

const KEY = "loom.targets";

/**
 * The desktop's public key, its relays and the QR link's ticket. `secret`: this device's secret key
 * (hex), in a browser; the app keeps its own (`targetSecret`). `runtime`: the one there that seats run
 * on, kept by the app alone.
 */
export type Target = { host:string; relays:string[]; ticket:string|null; secret?:string; runtime?:string|null };

/** What the app keeps, as this page last knew it; null in a browser. */
let kept: Target[]|null = inApp ? await app.list().catch(() => []) : null;
let saving: Promise<unknown> = Promise.resolve();

/** Has the app keep a change, after the ones before it. */
function save(change:() => Promise<void>) {
  saving = saving.catch(() => {}).then(change);
  saving.catch(() => {});
}
/** Settles once the last change is kept; rejects when it could not be. A page about to load again waits for it. */
export const targetsSaved = () => saving;

function put(list:Target[]) {
  if (kept) kept = list; else localStorage.setItem(KEY, JSON.stringify(list));
}

/**
 * Why an Easy Connect attempt failed. DENIED: not let in (unpaired, or a ticket that expired) ·
 * REMOTE_OFF: Easy Connect is off on the desktop · OUTDATED: the desktop reads another form of offer ·
 * NO_RELAY: no relay reachable · NO_ANSWER: the desktop did not answer · NO_ROUTE: no direct path
 * between the two (Private Connect is the way then) · BUSY, BAD, OFFER, FAILED: from the desktop.
 */
const PROBLEMS = ["DENIED", "REMOTE_OFF", "OUTDATED", "NO_RELAY", "NO_ANSWER", "NO_ROUTE", "BUSY", "BAD", "OFFER", "FAILED"] as const;
export type EasyProblem = typeof PROBLEMS[number];
/** The one a desktop names by `code`. */
export const heardProblem = (code:unknown): EasyProblem => PROBLEMS.find(problem => problem === code) ?? "FAILED";

export function targets(): Target[] {
  if (kept) return kept.map(t => ({ ...t }));
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

/** This device's secret key for a desktop. */
export const targetSecret = async (target:Target) => target.secret ?? app.linkKey(target.host);

/** Seats of `runtime` run on this desktop. Only the app carries them there. */
export function setTargetRuntime(host:string, runtime:string) {
  if (!kept?.some(t => t.host === host)) return;
  put(kept.map(t => t.host === host ? { ...t, runtime } : t));
  save(() => app.setRuntime(host, runtime));
}

/** Where this device keeps the name the user gave a desktop, and the one the desktop told, each before its key. */
export const ALIAS_PREFIX = "loom.hostAlias.", NAME_PREFIX = "loom.hostName.";
export const targetName = (host:string) =>
  localStorage.getItem(ALIAS_PREFIX + host) || localStorage.getItem(NAME_PREFIX + host) || host.slice(0, 10);

/** This window opens the desktop `id` from here on. A paired one goes first in the list, where a new window starts. */
export function selectTarget(id:string) {
  sessionStorage.setItem("loom.selected", id);
  put(targets().sort((a, b) => Number(b.host === id) - Number(a.host === id)));
}

export function selectedTarget(desktop:boolean): Target|null {
  if (typeof location === "undefined") return null;
  if (!desktop && location.hash && adoptLink(location.hash)) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  const id = sessionStorage.getItem("loom.selected");
  const list = targets();
  return list.find(t => t.host === id) ?? (desktop || id === "origin" ? null : list[0] ?? null);
}

const hex = (bytes:Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Keeps what an Easy Connect link carries after `#`; false if it is not one. */
function adopt(fragment:string): boolean {
  const hash = new URLSearchParams(fragment);
  const host = hash.get("h");
  if (!host || !/^[0-9a-f]{64}$/.test(host)) return false;
  const list = targets();
  const saved = list.find(t => t.host === host);
  const relays = (hash.get("r") ?? "").split(",").filter((r) => /^wss?:\/\//.test(r));
  // A secp256k1 key: 32 random bytes (one outside the curve's range is too unlikely to matter).
  const secret = kept ? undefined : saved?.secret ?? hex(crypto.getRandomValues(new Uint8Array(32)));
  const ticket = hash.get("t");
  const next: Target = {
    host,
    relays: relays.length ? relays : saved?.relays ?? [],
    secret,
    runtime: saved?.runtime,
    ticket: ticket && /^[0-9a-f]{1,64}$/.test(ticket) ? ticket : null,
  };
  if (!next.relays.length) return false;
  put([next, ...list.filter(t => t.host !== host)]);
  if (kept) save(() => app.add(next));
  selectTarget(host);
  return true;
}

/** Takes a pasted Easy Connect link (or just what follows its `#`); false if it is not one. */
export function adoptLink(text:string): boolean {
  const at = text.indexOf("#");
  return adopt((at < 0 ? text : text.slice(at + 1)).trim());
}

/** Forgets the ticket: used for pairing, or refused. */
export function dropTicket(target:Target) {
  if (!target.ticket) return;
  const list = targets();
  const saved = list.find(t => t.host === target.host);
  if (saved && saved.ticket === target.ticket) {
    const spent = saved.ticket;
    saved.ticket = null;
    put(list);
    if (kept) save(() => app.spend(target.host, spent));
  }
  target.ticket = null;
}

/**
 * The user will not open this desktop: one whose link was not used yet is forgotten, a paired one goes
 * behind the others. False when it is the only one.
 */
export function passOver(target:Target): boolean {
  const others = targets().filter(t => t.host !== target.host);
  const next = target.ticket ? others : [...others, target];
  put(next);
  if (next[0]) selectTarget(next[0].host);
  return next[0]?.host !== target.host;
}

/** The link to paste into the home-screen app: this page with what the QR link carried. */
export function shareLink(target:Target): string|null {
  if (!target.ticket) return null;
  const relays = target.relays.map(encodeURIComponent).join(",");
  return `${location.origin}${location.pathname}#h=${target.host}&t=${target.ticket}&r=${relays}`;
}
