import { createSignal } from "solid-js";
import { localSession, desktop } from "../native";
import { dropTicket, shareLink, type Target, type EasyProblem } from "./easyTarget";
import * as deviceKey from "./deviceKey";

/** A message link, the way host.ts uses a WebSocket. */
export type Wire = {
  send(text:string): void;
  close(code?:number): void;
  onmessage: (text:string)=>void;
  onclose: (code:number)=>void;
};

/** Must match web_host::PROTOCOL_VERSION. */
export const PROTOCOL = 4;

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
  /** Easy Connect tries in a row before waiting for the user (or the app coming back to the front). */
  const EASY_TRIES = 6;
  let easyMisses = 0;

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

  let status: Status = { link:"connecting", principal:{ kind:"anonymous" }, versions:null, problem:null };
  const [hostStatus, setHostStatus] = createSignal(status);

  const watchers = new Set<(status:Status)=>void>();
  const events = new Map<string, Set<(data:unknown)=>void>>();
  const pending = new Map<number, { timer:number; resolve:(value:unknown)=>void; reject:(reason:unknown)=>void }>();
  let socket: Wire|null = null;
  let sequence = 0;
  let retry = 500;
  let started = false;
  /** The UI build the host served when this page loaded; a later one means the host was updated. */
  let firstAsset: string|null = null;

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
    reconnect();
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
      case "closed":
        wire.close(Number(message.code) || 1000);
        return;
      case "challenge":
        void hello(wire, String(message.nonce));
        return;
      case "welcome": {
        const versions: Versions = message.versions;
        // The Easy Connect web app is its own build: only the protocol has to match.
        if (!easy && firstAsset && firstAsset !== versions.asset) { set({ link:"outdated", versions }); return; }
        firstAsset ??= versions.asset;
        retry = 500;
        easyMisses = 0;
        if (message.rejected && !local) forget();
        const principal: Principal = message.principal;
        keepName(message.name);
        // Signed in as a paired device: its key is bound now, so the ticket is no longer needed.
        if (principal.kind === "device") spendTicket();
        set({ principal, versions, problem:null, link: principal.kind === "anonymous" ? "pairing" : "open" });
        return;
      }
      case "incompatible":
        set({ link:"outdated", versions:message.versions ?? null });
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
    if (problem === "DENIED") {
      spendTicket();
      const paired = await deviceKey.paired(KEY_NAME);
      if (!started || socket) return;
      if (paired) { forget(); set({ link:"revoked", problem }); return; }
    }
    set({ link: status.link === "revoked" ? "revoked" : "offline", problem });
    // Not let in without a fresh QR link: retrying only spends the desktop's offer budget. Other
    // misses are retried a few times, then left to the user or the app's return to the front.
    if (problem !== "DENIED" && ++easyMisses < EASY_TRIES) schedule();
  }

  async function connect() {
    // One attempt at a time: a second offer from this device would replace the first at the desktop.
    if (!started || socket) return;
    set({ link: status.link === "revoked" ? "revoked" : "connecting" });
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
    wire.onmessage = text => {
      if (socket !== wire) return;
      let message;
      try { message = JSON.parse(text); } catch { return; }
      receive(message, wire);
    };
    wire.onclose = (code) => {
      if (socket !== wire) return;
      socket = null;
      fail("OFFLINE");
      if (code === 4001) { forget(); set({ link:"revoked" }); }
      else if (status.link !== "outdated") set({ link:"offline" });
      if (status.link === "outdated" || code === 1009 || code === 1002) return;
      // Never reached a host: if none is behind this page (the web app alone), say so and stop.
      if (!easy && !local && !status.versions) {
        void hostless().then((none) => { if (none) set({ problem:"NO_TARGET" }); else schedule(); });
        return;
      }
      schedule();
    };
  }

  let timer: number|undefined;
  function schedule() {
    if (!started) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => void connect(), retry);
    // Each Easy Connect try is an offer through public relays and the desktop takes a few a minute.
    retry = Math.min(retry * 2, easy ? 15000 : 5000);
  }

  /** Tries again now (the user asked). */
  function retryNow() {
    easyMisses = 0;
    reconnect();
  }

  function detach() {
    clearTimeout(timer);
    const old = socket;
    socket = null;
    fail("OFFLINE");
    old?.close();
  }

  function reconnect() {
    detach();
    retry = 500;
    void connect();
  }

  function visible() {
    if (document.visibilityState === "visible" && !socket && status.problem !== "DENIED") { retry = 500; easyMisses = 0; schedule(); }
  }
  function online() {
    if (status.problem !== "DENIED") retryNow();
  }

  function startHost() {
    if (started) return;
    started = true;
    retry = 500;
    easyMisses = 0;
    void connect();
    document.addEventListener("visibilitychange", visible);
    if (easy) window.addEventListener("online", online);
  }

  function stopHost() {
    started = false;
    document.removeEventListener("visibilitychange", visible);
    window.removeEventListener("online", online);
    detach();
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
    pairingKey, signIn, retryNow, startHost, stopHost, call, listen, watchRecord };
}

export type Host = ReturnType<typeof createHost>;
