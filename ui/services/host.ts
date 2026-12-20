import { createSignal } from "solid-js";
import { localSession, native } from "./native";
import { adoptLink, dropTicket, easyTarget, shareLink, type EasyProblem, type Wire } from "./easyTarget";
import * as deviceKey from "./deviceKey";

// The one connection to the host, for the desktop window and paired devices alike: commands
// and events over a WebSocket to the page's own origin, or over Easy Connect's WebRTC link when
// this page was opened from its QR link (the web app is then hosted apart from the desktop).
// Who may do what is decided by the host; `can` only spares the screen from offering what the
// host would refuse.

/** Must match web_host::PROTOCOL_VERSION. */
export const PROTOCOL = 3;

export type Scope = "view"|"manage";
export type Principal = { kind:"local" } | { kind:"device"; device:string; scope:Scope } | { kind:"anonymous" };
export type Versions = { app:string; protocol:number; asset:string };
/**
 * connecting: not signed in yet · open: signed in · pairing: reachable, but this device is not
 * paired · offline: lost, retrying · revoked: this device was removed · outdated: the host runs
 * another version and reloading did not help.
 */
export type Link = "connecting"|"open"|"pairing"|"offline"|"revoked"|"outdated";
/**
 * Why the page is not getting through: an EasyProblem, or NO_TARGET for the separately hosted
 * web app opened without a QR link (no desktop to reach); null otherwise.
 */
export type Status = { link:Link; principal:Principal; versions:Versions|null; problem:EasyProblem|"NO_TARGET"|null };

/** Easy Connect's desktop, when this page is the separately hosted web app. */
const easy = native ? null : easyTarget();
/** Whether this page reaches its desktop over Easy Connect. */
export const viaEasy = easy !== null;
/** The QR link's one-time ticket, which pairs this device in place of the code. */
export const easyTicket = easy?.ticket ?? null;
/** The QR link again, for pasting into the home-screen app (which may not share this storage). */
export const easyShareLink = easy ? shareLink(easy) : null;
/** Easy Connect tries in a row before waiting for the user (or the app coming back to the front). */
const EASY_TRIES = 6;
let easyMisses = 0;

/** Takes a pasted Easy Connect link and starts over with it; false if it is not one. */
export function openEasyLink(text:string): boolean {
  if (!adoptLink(text)) return false;
  location.reload();
  return true;
}

/** The ticket is spent: this device signed in with the key it paired, or the desktop refused it. */
function spendTicket() {
  dropTicket();
  if (easy) easy.ticket = null;
}
/** Which desktop this device's key is for. */
const KEY_NAME = easy ? `loom.device.${easy.host}` : "loom.device";
const RELOAD_KEY = "loom.reloadedFor";
const RANK: Record<Scope,number> = { view:0, manage:1 };

let status: Status = { link:"connecting", principal:{ kind:"anonymous" }, versions:null, problem:null };
const [hostStatus, setHostStatus] = createSignal(status);
export { hostStatus };
const watchers = new Set<(status:Status)=>void>();
const events = new Map<string, Set<(data:unknown)=>void>>();
const pending = new Map<number, { resolve:(value:unknown)=>void; reject:(reason:unknown)=>void }>();
const leaving = new Set<()=>void>();
let socket: Wire|null = null;
let signedIn = false;
let sequence = 0;
let retry = 500;
let started = false;
/** The UI build the host served when this page loaded; a later one means the host was updated. */
let firstAsset: string|null = null;

/** The signed-in principal as a signal, so what `can` allows follows a changed scope on screen. */
const [principal, setPrincipal] = createSignal<Principal>({ kind:"anonymous" });

function set(next: Partial<Status>) {
  status = { ...status, ...next };
  setHostStatus(() => status);
  if (next.principal) setPrincipal(() => status.principal);
  for (const watch of watchers) watch(status);
}

export const currentStatus = () => status;
/** Calls `watch` now and on every change; returns the unsubscribe. */
export function watchStatus(watch:(status:Status)=>void) {
  watchers.add(watch);
  watch(status);
  return () => { watchers.delete(watch); };
}

export function can(scope: Scope) {
  const p = principal();
  return p.kind === "local" || (p.kind === "device" && RANK[p.scope] >= RANK[scope]);
}

/** The public key this device pairs with. */
export const pairingKey = () => deviceKey.pairingKey(KEY_NAME);
/** Keeps the device id the desktop approved this device's key as, then signs in with it. */
export async function signIn(device: string) {
  await deviceKey.approved(KEY_NAME, device);
  reconnect();
}
function forget() { void deviceKey.forgetKey(KEY_NAME); }

async function credential(challenge: string): Promise<string|null> {
  if (native) return (await localSession()).secret;
  return deviceKey.signedHello(KEY_NAME, challenge);
}

/** Answers the connection's challenge with this client's credential. */
async function hello(wire: Wire, challenge: string) {
  let secret: string|null;
  try { secret = await credential(challenge); } catch { wire.close(); return; }
  if (socket === wire) wire.send(JSON.stringify({ t:"hello", protocol:PROTOCOL, credential:secret }));
}

/** Called before the page reloads for a new host version, to keep what is being typed. */
export function beforeReload(keep:()=>void) {
  leaving.add(keep);
  return () => { leaving.delete(keep); };
}

/**
 * Reloads once for the host's version: refreshes the service worker first so the new page is
 * fetched. A second mismatch for the same version stops at `outdated` instead of looping.
 */
async function reloadFor(version: string) {
  if (sessionStorage.getItem(RELOAD_KEY) === version) { set({ link:"outdated" }); return; }
  sessionStorage.setItem(RELOAD_KEY, version);
  for (const keep of leaving) { try { keep(); } catch { /* keep going */ } }
  try { await (await navigator.serviceWorker?.getRegistration())?.update(); } catch { /* reload anyway */ }
  location.reload();
}

function fail(reason: unknown) {
  for (const [, call] of pending) call.reject(reason);
  pending.clear();
}

function receive(message: any, wire: Wire) {
  switch (message?.t) {
    case "challenge":
      void hello(wire, String(message.nonce));
      return;
    case "welcome": {
      const versions: Versions = message.versions;
      // The Easy Connect web app is its own build: only the protocol has to match.
      if (!easy && firstAsset && firstAsset !== versions.asset) { void reloadFor(versions.asset); return; }
      firstAsset ??= versions.asset;
      sessionStorage.removeItem(RELOAD_KEY);
      retry = 500;
      easyMisses = 0;
      if (message.rejected && !native) forget();
      signedIn = true;
      const principal: Principal = message.principal;
      // Signed in as a paired device: its key is bound now, so the ticket is no longer needed.
      if (principal.kind === "device") spendTicket();
      set({ principal, versions, problem:null, link: principal.kind === "anonymous" && !native ? "pairing" : "open" });
      return;
    }
    case "incompatible":
      void reloadFor(`protocol-${message.versions?.protocol}-${message.versions?.asset}`);
      return;
    case "reply": {
      const call = pending.get(message.id);
      if (!call) return;
      pending.delete(message.id);
      if ("err" in message) call.reject(message.err); else call.resolve(message.ok);
      return;
    }
    case "event":
      for (const heard of events.get(message.name) ?? []) heard(message.data);
      return;
  }
}

/** A WebSocket to the page's own host. */
function socketWire(): Wire {
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  const wire: Wire = {
    send: (text) => ws.send(text),
    close: () => ws.close(),
    onmessage: () => {},
    onclose: () => {},
  };
  ws.onmessage = (event) => wire.onmessage(String(event.data));
  ws.onclose = (event) => wire.onclose(event.code);
  return wire;
}

/** No host behind this page (the Easy Connect web app opened by itself): the host's version is not there. */
async function hostless() {
  try { return (await fetch("api/version", { cache:"no-store" })).status === 404; }
  catch { return false; }
}

/** Easy Connect's answer to a failed attempt: what the screen shows and whether to retry. */
async function missed(problem: EasyProblem) {
  socket = null;
  if (problem === "OUTDATED") { set({ link:"outdated", problem }); return; }
  if (problem === "DENIED") spendTicket();
  if (problem === "DENIED" && await deviceKey.paired(KEY_NAME)) { forget(); set({ link:"revoked", principal:{ kind:"anonymous" }, problem }); return; }
  set({ link: signedIn ? "offline" : status.link === "revoked" ? "revoked" : "offline", problem });
  // Not let in without a fresh QR link: retrying only spends the desktop's offer budget. Other
  // misses are retried a few times, then left to the user or the app's return to the front.
  if (problem !== "DENIED" && ++easyMisses < EASY_TRIES) schedule();
}

async function connect() {
  // One attempt at a time: a second offer from this device would replace the first at the desktop.
  if (socket) return;
  set({ link: signedIn ? "offline" : status.link === "revoked" ? "revoked" : "connecting" });
  let wire: Wire;
  if (easy) {
    const attempt: Wire = { send() {}, close() {}, onmessage() {}, onclose() {} };
    socket = attempt;
    try {
      wire = await (await import("./easy")).openEasy(easy);
    } catch (problem) {
      if (socket === attempt) void missed(problem as EasyProblem);
      return;
    }
    if (socket !== attempt) { wire.close(); return; }
  } else {
    wire = socketWire();
  }
  socket = wire;
  wire.onmessage = (text) => { try { receive(JSON.parse(text), wire); } catch { /* not ours */ } };
  wire.onclose = (code) => {
    if (socket !== wire) return;
    socket = null;
    signedIn = false;
    fail("OFFLINE");
    if (code === 4001) { forget(); set({ link:"revoked", principal:{ kind:"anonymous" } }); }
    else if (status.link !== "outdated") set({ link:"offline" });
    if (status.link === "outdated") return;
    // Never reached a host: if none is behind this page (the web app alone), say so and stop.
    if (!easy && !native && !status.versions) {
      void hostless().then((none) => { if (none) set({ problem:"NO_TARGET" }); else schedule(); });
      return;
    }
    schedule();
  };
}

let timer: number|undefined;
function schedule() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void connect(), retry);
  // Each Easy Connect try is an offer through public relays and the desktop takes a few a minute.
  retry = Math.min(retry * 2, easy ? 15000 : 5000);
}

/** Tries again now (the user asked). */
export function retryNow() {
  easyMisses = 0;
  reconnect();
}

function reconnect() {
  clearTimeout(timer);
  const old = socket;
  socket = null;
  signedIn = false;
  fail("OFFLINE");
  old?.close();
  retry = 500;
  void connect();
}

/** Opens the connection (once). Phones reconnect as soon as the app comes back to the front. */
export function startHost() {
  if (started) return;
  started = true;
  void connect();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && !socket && status.problem !== "DENIED") { retry = 500; easyMisses = 0; schedule(); }
  });
  // A new network: a WebRTC path made on the old one is gone, so negotiate a new one now.
  if (easy) window.addEventListener("online", () => { if (status.problem !== "DENIED") retryNow(); });
}

/**
 * Runs a host command. Without a signed-in connection it fails at once with "OFFLINE": nothing
 * asked while away is sent later on its own. The shell opens the connection (startHost) and
 * shows the screens that call only once the host has let the page in.
 */
export async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const ws = socket;
  if (!ws || !signedIn) throw "OFFLINE";
  const id = ++sequence;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (value:unknown)=>void, reject });
    ws.send(JSON.stringify({ t:"call", id, name, args }));
  });
}

/** Hears a host event; resolves to the unsubscribe. */
export function listen<T>(name: string, heard:(data:T)=>void): Promise<() => void> {
  const set = events.get(name) ?? new Set();
  events.set(name, set);
  const handler = heard as (data:unknown)=>void;
  set.add(handler);
  return Promise.resolve(() => { set.delete(handler); });
}

/** Events invalidate a snapshot. Every authenticated connection starts with a fresh read. */
export function watchRecord(event:string, refresh:(revision?:number)=>void) {
  const off = listen<number>(event, refresh);
  const stop = watchStatus(s => { if (s.link === "open") refresh(); });
  return () => { stop(); void off.then(dispose=>dispose()); };
}
