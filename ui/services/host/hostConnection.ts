import { createSignal } from "solid-js";
import { localSession, desktop } from "../native";
import { dropTicket, shareLink, type Target, type EasyProblem } from "./easyTarget";
import { ELSEWHERE, keepLink, type Why, type Wire } from "./keepLink";
import * as deviceKey from "./deviceKey";

/** Must match web_host::PROTOCOL_VERSION. */
export const PROTOCOL = 4;

export type Scope = "view"|"manage";
export type Principal = { kind:"local" } | { kind:"device"; device:string; scope:Scope } | { kind:"anonymous" };
/**
 * connecting: not signed in yet · open: signed in · pairing: reachable, but this device is not
 * paired · offline: lost, retrying · revoked: this device was removed · outdated: the host has
 * another UI than this page runs, or speaks another protocol · elsewhere: another window of this device took the
 * connection, and this one leaves it there until the user asks.
 */
export type Link = "connecting"|"open"|"pairing"|"offline"|"revoked"|"outdated"|"elsewhere";
/** `bundle`: the UI the host has, once it is not the one it served this page. `problem`: why the page is not getting through, when Easy Connect knows. */
export type Status = { link:Link; principal:Principal; bundle:string|null; problem:EasyProblem|null };

// Match web_host::CALLS_IN_FLIGHT per connection.
const CALLS_IN_FLIGHT = 32;
const REPLY_MS = { normal:120_000, extended:600_000 };

export function createHost(easy:Target|null) {
  const local = desktop && !easy;
  const id = easy?.host ?? "origin";
  /** Transport and authentication belong to the target, independent of window type. */
  const viaEasy = easy !== null;
  /** The QR link's one-time ticket, which pairs this device in place of the code. */
  const easyTicket = easy?.ticket ?? null;
  /** The QR link again, for pasting into the home-screen app (which may not share this storage). */
  const easyShareLink = easy ? shareLink(easy) : null;
  /** The page's own desktop is reached over the link of the webgate this UI runs in, when there is one. */
  const link = !easy ? keepLink(openSocket)
    : globalThis.loomWebgate?.host === easy.host ? globalThis.loomWebgate.link
    : keepLink(async () => (await import("./easy")).openEasy(easy));

  /** The ticket is spent: this device signed in with the key it paired, or the desktop refused it. */
  function spendTicket() {
    if (easy) dropTicket(easy);
  }
  /** Which desktop this device's key is for. */
  const KEY_NAME = easy ? `loom.device.${easy.host}` : "loom.device";
  const NAME_KEY = `loom.hostName.${id}`;
  const [hostName, setHostName] = createSignal(savedName());
  /** The host computer's name as it last told this device, kept for while it is offline. */
  function savedName(): string {
    try { return localStorage.getItem(NAME_KEY) ?? ""; } catch { return ""; }
  }
  function keepName(name: unknown) {
    if (typeof name !== "string" || !name) return;
    setHostName(() => name);
    try { localStorage.setItem(NAME_KEY, name); } catch { /* told again on the next connection */ }
  }
  const RANK: Record<Scope,number> = { view:0, manage:1 };

  let status: Status = { link:"connecting", principal:{ kind:"anonymous" }, bundle:null, problem:null };
  const [hostStatus, setHostStatus] = createSignal(status);

  const watchers = new Set<(status:Status)=>void>();
  const events = new Map<string, Set<(data:unknown)=>void>>();
  const pending = new Map<number, { timer:number; resolve:(value:unknown)=>void; reject:(reason:unknown)=>void }>();
  let socket: Wire|null = null;
  let sequence = 0;
  let started = false;
  /** The UI the host had when it served this page. */
  let served: string|null = null;

  function set(next: Partial<Status>) {
    const snapshot = { ...status, ...next };
    if (snapshot.link !== "open") snapshot.principal = { kind:"anonymous" };
    status = snapshot;
    setHostStatus(() => snapshot);
    for (const watch of watchers) watch(snapshot);
  }

  const currentStatus = () => status;
  /** Calls `watch` now and on every change; returns the unsubscribe. */
  function watchStatus(watch:(status:Status)=>void) {
    watchers.add(watch);
    watch(status);
    return () => { watchers.delete(watch); };
  }

  function allows(snapshot: Status, scope: Scope) {
    if (snapshot.link !== "open") return false;
    const p = snapshot.principal;
    return p.kind === "local" || (p.kind === "device" && RANK[p.scope] >= RANK[scope]);
  }
  const can = (scope: Scope) => allows(hostStatus(), scope);
  /** Check a write against the current host status, including changes pending a UI flush. */
  const canNow = (scope: Scope) => allows(status, scope);

  /** The public key this device pairs with. */
  const pairingKey = () => deviceKey.pairingKey(KEY_NAME);
  /** Keeps the device id the desktop approved this device's key as, then signs in with it. */
  async function signIn(device: string) {
    await deviceKey.approved(KEY_NAME, device);
    link.retry();
  }
  function forget() { void deviceKey.forgetKey(KEY_NAME); }

  async function credential(challenge: string): Promise<string|null> {
    if (local) return (await localSession()).secret;
    return deviceKey.signedHello(KEY_NAME, challenge);
  }

  /** Answers the connection's challenge with this client's credential. */
  async function hello(wire: Wire, challenge: string) {
    let secret: string|null;
    try { secret = await credential(challenge); } catch { wire.close(); return; }
    if (socket === wire) wire.send(JSON.stringify({ t:"hello", protocol:PROTOCOL, credential:secret }));
  }

  function take(id:number) {
    const call = pending.get(id);
    if (call) {
      pending.delete(id);
      clearTimeout(call.timer);
    }
    return call;
  }

  function fail(reason: unknown) {
    for (const id of pending.keys()) take(id)?.reject(reason);
  }

  function receive(message: any, wire: Wire) {
    switch (message?.t) {
      case "challenge": {
        const bundle = String(message.bundle);
        served ??= bundle;
        // Only a page from this host itself runs the host's UI; Easy Connect's webgate keeps its own page on it.
        if (!easy && served !== bundle) { set({ link:"outdated", bundle }); return; }
        void hello(wire, String(message.nonce));
        return;
      }
      case "welcome": {
        if (message.rejected && !local) forget();
        const principal: Principal = message.principal;
        keepName(message.name);
        // Signed in as a paired device: its key is bound now, so the ticket is no longer needed.
        if (principal.kind === "device") spendTicket();
        set({ principal, problem:null, link: principal.kind === "anonymous" ? "pairing" : "open" });
        return;
      }
      case "incompatible":
        set({ link:"outdated" });
        return;
      case "reply": {
        const call = take(message.id);
        if (!call) return;
        if ("err" in message) call.reject(message.err); else call.resolve(message.ok);
        return;
      }
      case "event":
        for (const heard of events.get(message.name) ?? []) heard(message.data);
        return;
    }
  }

  /** These stay on screen until the host lets the page in, however often it connects again. */
  const lasting = () => status.link === "revoked" || status.link === "outdated";

  function trying() {
    lose();
    if (!lasting()) set({ link:"connecting" });
  }

  function opened(wire: Wire) {
    socket = wire;
    wire.onmessage = text => {
      if (socket !== wire) return;
      let message;
      try { message = JSON.parse(text); } catch { return; }
      receive(message, wire);
    };
  }

  function ended(why: Why) {
    lose();
    const problem = typeof why === "string" ? why : null;
    if (why === 4001) { forget(); set({ link:"revoked", problem }); }
    else if (why === ELSEWHERE) set({ link:"elsewhere", problem });
    else if (why === "OUTDATED") set({ link:"outdated", problem });
    else if (why === "DENIED") void denied();
    else set({ link: lasting() ? status.link : "offline", problem });
  }

  async function denied() {
    spendTicket();
    set({ link: status.link === "revoked" ? "revoked" : "offline", problem:"DENIED" });
    const before = status;
    if (await deviceKey.paired(KEY_NAME) && status === before) { forget(); set({ link:"revoked" }); }
  }

  /** The link is gone: nothing asked over it will be answered. */
  function lose() {
    socket = null;
    fail("OFFLINE");
  }

  function startHost() {
    if (started) return;
    started = true;
    link.start({ trying, opened, ended });
  }

  function stopHost() {
    started = false;
    link.stop();
    lose();
    set({ link:"offline" });
  }

  /**
   * Runs a host command. Without a signed-in connection it fails at once with "OFFLINE": nothing
   * asked while away is sent later on its own. The shell opens the connection (startHost) and
   * shows the screens that call only once the host has let the page in.
   */
  async function call<T>(name: string, args: Record<string, unknown> = {}, wait: keyof typeof REPLY_MS = "normal"): Promise<T> {
    const ws = socket;
    if (!ws || (status.link !== "open" && status.link !== "pairing")) throw "OFFLINE";
    if (pending.size >= CALLS_IN_FLIGHT) throw "BUSY";
    const id = ++sequence;
    return new Promise<T>((resolve, reject) => {
      // Only expire the reply. The host may still complete the command.
      const timer = window.setTimeout(() => take(id)?.reject("UNCONFIRMED"), REPLY_MS[wait]);
      pending.set(id, { timer, resolve: resolve as (value:unknown)=>void, reject });
      try { ws.send(JSON.stringify({ t:"call", id, name, args })); }
      catch (error) { take(id)?.reject(error); }
    });
  }

  /** Hears a host event; resolves to the unsubscribe. */
  function listen<T>(name: string, heard:(data:T)=>void): Promise<() => void> {
    const set = events.get(name) ?? new Set();
    events.set(name, set);
    const handler = heard as (data:unknown)=>void;
    set.add(handler);
    return Promise.resolve(() => { set.delete(handler); });
  }

  /** Events invalidate a snapshot. Every authenticated connection starts with a fresh read. */
  function watchRecord(event:string, refresh:(revision?:number)=>void) {
    const off = listen<number>(event, refresh);
    const stop = watchStatus(s => { if (s.link === "open") refresh(); });
    return () => { stop(); void off.then(dispose=>dispose()); };
  }

  return { id, local, viaEasy, hostName, easyTicket, easyShareLink, hostStatus, currentStatus, watchStatus, can, canNow,
    pairingKey, signIn, retryNow:link.retry, startHost, stopHost, call, listen, watchRecord };
}

export type Host = ReturnType<typeof createHost>;

/** A WebSocket to the page's own host. */
function openSocket(): Promise<Wire> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`);
    const wire: Wire = { send: text => ws.send(text), close: () => ws.close(), onmessage: () => {}, onclose: () => {} };
    ws.onopen = () => resolve(wire);
    ws.onmessage = event => wire.onmessage(String(event.data));
    ws.onclose = event => { reject(event.code); wire.onclose(event.code); };
  });
}
