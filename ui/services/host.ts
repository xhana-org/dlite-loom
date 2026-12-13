import { localSession, native } from "./native";

// The one connection to the host, for the desktop window and paired devices alike: commands
// and events over a WebSocket to the page's own origin. Who may do what is decided by the host;
// `can` only spares the screen from offering what the host would refuse.

/** Must match web_host::PROTOCOL_VERSION. */
export const PROTOCOL = 1;

export type Scope = "view"|"input"|"manage";
export type Principal = { kind:"local" } | { kind:"device"; device:string; scope:Scope } | { kind:"anonymous" };
export type Versions = { app:string; protocol:number; asset:string };
/**
 * connecting: not signed in yet · open: signed in · pairing: reachable, but this device is not
 * paired · offline: lost, retrying · revoked: this device was removed · outdated: the host runs
 * another version and reloading did not help.
 */
export type Link = "connecting"|"open"|"pairing"|"offline"|"revoked"|"outdated";
export type Status = { link:Link; principal:Principal; versions:Versions|null };

const TOKEN_KEY = "loom.device";
const RELOAD_KEY = "loom.reloadedFor";
const RANK: Record<Scope,number> = { view:0, input:1, manage:2 };

let status: Status = { link:"connecting", principal:{ kind:"anonymous" }, versions:null };
const watchers = new Set<(status:Status)=>void>();
const events = new Map<string, Set<(data:unknown)=>void>>();
const pending = new Map<number, { resolve:(value:unknown)=>void; reject:(reason:unknown)=>void }>();
const leaving = new Set<()=>void>();
let socket: WebSocket|null = null;
let signedIn = false;
let sequence = 0;
let retry = 500;
let started = false;
/** The UI build the host served when this page loaded; a later one means the host was updated. */
let firstAsset: string|null = null;

function set(next: Partial<Status>) {
  status = { ...status, ...next };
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
  const p = status.principal;
  return p.kind === "local" || (p.kind === "device" && RANK[p.scope] >= RANK[scope]);
}

type Saved = { token:string; device:string };
function savedToken(): Saved|null {
  try { return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? "null"); } catch { return null; }
}
/** Keeps the token this device got from pairing, then signs in with it. */
export function signIn(saved: Saved) {
  localStorage.setItem(TOKEN_KEY, JSON.stringify(saved));
  reconnect();
}
function forget() { localStorage.removeItem(TOKEN_KEY); }

async function credential(): Promise<string|null> {
  if (native) return (await localSession()).secret;
  return savedToken()?.token ?? null;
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

function receive(message: any) {
  switch (message?.t) {
    case "welcome": {
      const versions: Versions = message.versions;
      if (firstAsset && firstAsset !== versions.asset) { void reloadFor(versions.asset); return; }
      firstAsset ??= versions.asset;
      sessionStorage.removeItem(RELOAD_KEY);
      retry = 500;
      if (message.rejected && !native) forget();
      signedIn = true;
      const principal: Principal = message.principal;
      set({ principal, versions, link: principal.kind === "anonymous" && !native ? "pairing" : "open" });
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

async function connect() {
  set({ link: signedIn ? "offline" : status.link === "revoked" ? "revoked" : "connecting" });
  let secret: string|null;
  try { secret = await credential(); } catch { schedule(); return; }
  const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
  socket = ws;
  ws.onopen = () => ws.send(JSON.stringify({ t:"hello", protocol:PROTOCOL, credential:secret }));
  ws.onmessage = event => { try { receive(JSON.parse(String(event.data))); } catch { /* not ours */ } };
  ws.onclose = event => {
    if (socket !== ws) return;
    socket = null;
    signedIn = false;
    fail("OFFLINE");
    if (event.code === 4001) { forget(); set({ link:"revoked", principal:{ kind:"anonymous" } }); }
    else if (status.link !== "outdated") set({ link:"offline" });
    if (status.link !== "outdated") schedule();
  };
}

let timer: number|undefined;
function schedule() {
  clearTimeout(timer);
  timer = window.setTimeout(() => void connect(), retry);
  retry = Math.min(retry * 2, 5000);
}

function reconnect() {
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
    if (document.visibilityState === "visible" && !socket) { retry = 500; schedule(); }
  });
}

/**
 * Runs a host command. Without a signed-in connection it fails at once with "OFFLINE": nothing
 * asked while away is sent later on its own. The shell opens the connection (startHost) and
 * shows the screens that call only once the host has let the page in.
 */
export async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const ws = socket;
  if (!ws || !signedIn || ws.readyState !== WebSocket.OPEN) throw "OFFLINE";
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
