import { rtcWire } from "./rtcWire";
import type { Wire } from "./keepLink";
import { finalizeEvent, getPublicKey, verifyEvent } from "nostr-tools/pure";
import { decrypt, encrypt, getConversationKey } from "nostr-tools/nip44";
import { bytesToHex, hexToBytes } from "nostr-tools/utils";
import { targetSecret, type Target } from "./easyTarget";

// Easy Connect, on a device: a direct WebRTC link to the desktop, negotiated over public Nostr
// relays with messages only the two keys can read and both sides sign. The link then carries the
// same messages as the WebSocket; the host decides who may do what.
//
// Loaded when the first Easy Connect subscription starts.

/** Must match nostr_signal::KIND. */
const KIND = 25050;
/** Must match loom_remote::EASY_VERSION. */
const VERSION = 1;
/** Must match nostr_signal::FRESH_SECS. */
const FRESH_S = 120;
/** Must match rtc_host::CHANNEL. */
const CHANNEL = "preset";
const STUN = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];
/**
 * The longest one step may take the first time: a relay to open, the desktop to answer, the channel to
 * open. They wait for nothing but the network: the first two are a few round trips, and the channel's
 * handshake was measured at 1 to 2.2 s with no distance at all, so this is about twice the slowest. Every
 * failed try doubles it, so a slow network gets there in a later one.
 */
const STEP_MS = 4000;
const MOST_STEP_MS = 16_000;

const now = () => Math.floor(Date.now() / 1000);
const randomHex = (bytes:number) => bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));

/** Candidates found this close together go out as one message. */
const BATCH_MS = 100;

/** A promise settled from outside. It may reject before anyone waits for it. */
function later<T>() {
  let resolve!: (value:T)=>void, reject!: (why:unknown)=>void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

/** `work`, or a rejection with `why` when it takes longer than `ms`. */
function within<T>(ms:number, work:Promise<T>, why:string) {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(reject, ms, why); })]).finally(() => clearTimeout(timer));
}

/**
 * One negotiation's talk with the desktop over every relay: `opened` once one is; `offer` sends the offer
 * and waits for the desktop's signed answer to it; `send` sends a later message of the same session; the
 * desktop's later candidates arrive at `onCandidates`.
 */
function signaling(target:Target, secret:Uint8Array) {
  const me = getPublicKey(secret);
  const key = getConversationKey(secret, target.host);
  const session = randomHex(16);
  const sockets: WebSocket[] = [];
  const seen = new Set<string>();
  const ready: string[] = [];
  let failed = 0;
  const opened = later<void>(), answer = later<string>();
  const refused = (problem:string) => { opened.reject(problem); answer.reject(problem); };
  const talk = {
    opened: opened.promise,
    onCandidates: (_candidates:string[]) => {},
    send(body:object) {
      const event = finalizeEvent({ kind:KIND, created_at:now(), tags:[["p", target.host]], content:encrypt(JSON.stringify({ v:VERSION, session, ...body }), key) }, secret);
      const frame = JSON.stringify(["EVENT", event]);
      // A relay still connecting sends it once open (the desktop drops the copies).
      if (sockets.some((socket) => socket.readyState === WebSocket.CONNECTING)) ready.push(frame);
      for (const socket of sockets) if (socket.readyState === WebSocket.OPEN) socket.send(frame);
    },
    offer(sdp:string, ticket:string|null) {
      talk.send({ type:"offer", sdp, ticket });
      return answer.promise;
    },
    close() { for (const socket of sockets) socket.close(); },
  };
  const heard = (event:any) => {
    if (!event || event.kind !== KIND || event.pubkey !== target.host || seen.has(event.id)) return;
    if (Math.abs(event.created_at - now()) > FRESH_S || !verifyEvent(event)) return;
    seen.add(event.id);
    let message: any;
    try { message = JSON.parse(decrypt(event.content, key)); } catch { return; }
    if (message?.session !== session) return;
    if (message.type === "answer" && typeof message.sdp === "string") answer.resolve(message.sdp);
    else if (message.type === "candidates" && Array.isArray(message.candidates)) talk.onCandidates(message.candidates.filter((c:unknown) => typeof c === "string"));
    else if (message.type === "error") refused(message.code ?? "FAILED");
  };
  for (const url of target.relays) {
    let socket: WebSocket;
    try { socket = new WebSocket(url); } catch { continue; }
    sockets.push(socket);
    socket.onopen = () => {
      socket.send(JSON.stringify(["REQ", "preset", { kinds:[KIND], "#p":[me], authors:[target.host], since:now() - 10 }]));
      for (const frame of ready) socket.send(frame);
      opened.resolve();
    };
    socket.onmessage = (message) => {
      try {
        const parts = JSON.parse(String(message.data));
        if (parts[0] === "EVENT") heard(parts[2]);
      } catch { /* not ours */ }
    };
    socket.onerror = () => { if (++failed === sockets.length) refused("NO_RELAY"); };
  }
  if (!sockets.length) refused("NO_RELAY");
  return talk;
}

/**
 * Opens a link to the desktop: a new connection each time (a changed network, or a phone back
 * from sleep, negotiates afresh). Neither side waits for its candidates: those found after its message
 * went out follow it. `failed` is how many tries before this one failed in a row.
 * Rejects with an EasyProblem (easyTarget.ts).
 */
export async function openEasy(target:Target, failed:number): Promise<Wire> {
  const step = Math.min(STEP_MS * 2 ** failed, MOST_STEP_MS);
  const secret = hexToBytes(await targetSecret(target));
  const peer = new RTCPeerConnection({ iceServers:[{ urls:STUN }] });
  const channel = peer.createDataChannel(CHANNEL);
  channel.binaryType = "arraybuffer";
  const talk = signaling(target, secret);
  const found: string[] = [];
  let offered = false;
  peer.addEventListener("icecandidate", (event) => {
    if (!offered || !event.candidate?.candidate) return;
    if (!found.length) setTimeout(() => talk.send({ type:"candidates", candidates:found.splice(0, 32) }), BATCH_MS);
    found.push(event.candidate.candidate);
  });
  // The desktop's later candidates, kept until its answer is in place.
  let theirs: string[] = [];
  let placed = false;
  const add = (candidate:string) => peer.addIceCandidate({ candidate, sdpMLineIndex:0 }).catch(() => {});
  talk.onCandidates = (candidates) => { if (placed) candidates.forEach(add); else theirs.push(...candidates); };
  try {
    await peer.setLocalDescription(await peer.createOffer());
    await within(step, talk.opened, "NO_RELAY");
    offered = true;
    const answer = await within(step, talk.offer(peer.localDescription!.sdp, target.ticket), "NO_ANSWER");
    await peer.setRemoteDescription({ type:"answer", sdp:answer });
    placed = true;
    theirs.forEach(add);
    theirs = [];
    await within(step, new Promise<void>((resolve, reject) => {
      channel.onopen = () => resolve();
      peer.addEventListener("connectionstatechange", () => { if (peer.connectionState === "failed") reject("NO_ROUTE"); });
    }), "NO_ROUTE");
  } catch (problem) {
    peer.close();
    throw typeof problem === "string" ? problem : "FAILED";
  } finally {
    talk.close();
  }
  return rtcWire(peer, channel);
}
