import { rtcWire } from "./rtcWire";
import type { Wire } from "./keepLink";
import { ANSWER_MS, patience, within } from "./reach";
import { finalizeEvent, getPublicKey, verifyEvent } from "nostr-tools/pure";
import { decrypt, encrypt, getConversationKey } from "nostr-tools/nip44";
import { bytesToHex, hexToBytes } from "nostr-tools/utils";
import { heardProblem, targetSecret, type EasyProblem, type Target } from "./easyTarget";
import { heardVersion } from "./version";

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
 * The channel's handshake was measured at 1 to 2.2 s with no distance at all, so this is about twice that.
 * It and `ANSWER_MS` grow with every failed try (`patience`).
 */
const OPEN_MS = 4000;
/** How long an answer that is only late is still heard. */
const LATE_MS = 12_000;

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

/**
 * One talk with the desktop over every relay: `opened` once one is; `request` sends its first message and
 * waits for the desktop's signed answer to it, an SDP to an offer and its version to an ask; `send` sends a
 * later message of the same session; the desktop's later candidates arrive at `onCandidates`, and its word
 * that it is up, which belongs to no session, at `onUp`.
 */
function signaling(target:Target, secret:Uint8Array) {
  const me = getPublicKey(secret);
  const key = getConversationKey(secret, target.host);
  const session = randomHex(16);
  const sockets: WebSocket[] = [];
  const seen = new Set<string>();
  const ready: string[] = [];
  let failed = 0;
  const opened = later<void>(), answer = later<string|null>();
  const refused = (problem:EasyProblem) => { opened.reject(problem); answer.reject(problem); };
  const talk = {
    opened: opened.promise,
    onCandidates: (_candidates:string[]) => {},
    onUp: () => {},
    send(body:object) {
      const event = finalizeEvent({ kind:KIND, created_at:now(), tags:[["p", target.host]], content:encrypt(JSON.stringify({ v:VERSION, session, ...body }), key) }, secret);
      const frame = JSON.stringify(["EVENT", event]);
      // A relay still connecting sends it once open (the desktop drops the copies).
      if (sockets.some((socket) => socket.readyState === WebSocket.CONNECTING)) ready.push(frame);
      for (const socket of sockets) if (socket.readyState === WebSocket.OPEN) socket.send(frame);
    },
    request(body:object) {
      talk.send(body);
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
    if (message?.type === "up") return talk.onUp();
    if (message?.session !== session) return;
    if (message.type === "answer" && typeof message.sdp === "string") answer.resolve(message.sdp);
    else if (message.type === "here") answer.resolve(heardVersion(message.version));
    else if (message.type === "candidates" && Array.isArray(message.candidates)) talk.onCandidates(message.candidates.filter((c:unknown) => typeof c === "string"));
    else if (message.type === "error") refused(heardProblem(message.code));
  };
  for (const url of target.relays) {
    let socket: WebSocket;
    try { socket = new WebSocket(url); } catch { continue; }
    sockets.push(socket);
    socket.onopen = () => {
      socket.send(JSON.stringify(["REQ", "preset", { kinds:[KIND], "#p":[me], authors:[target.host], since:now() - FRESH_S }]));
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
 * Asks the desktop whether it is there: `there` hears its version. Rejects with `NO_ANSWER` when it takes too
 * long, though an answer that is only late is still heard; or with `NO_RELAY` when it could not be asked.
 */
export async function askEasy(target:Target, there:(version:string|null)=>void) {
  const talk = signaling(target, hexToBytes(await targetSecret(target)));
  setTimeout(talk.close, LATE_MS);
  await within(ANSWER_MS, talk.opened, "NO_RELAY");
  await within(ANSWER_MS, talk.request({ type:"ask" }).then(there).finally(talk.close), "NO_ANSWER");
}

/** Hears the desktop say that it is up, asking it nothing. Resolves to what ends the listening. */
export async function listenEasy(target:Target, up:()=>void) {
  const talk = signaling(target, hexToBytes(await targetSecret(target)));
  talk.onUp = up;
  return talk.close;
}

/**
 * Opens a link to the desktop: a new connection each time (a changed network, or a phone back
 * from sleep, negotiates afresh). Neither side waits for its candidates: those found after its message
 * went out follow it. `failed` is how many tries before this one failed in a row.
 * Rejects with an EasyProblem (easyTarget.ts).
 */
export async function openEasy(target:Target, failed:number): Promise<Wire> {
  const times = patience(failed);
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
    await within(ANSWER_MS * times, talk.opened, "NO_RELAY");
    offered = true;
    const answer = await within(ANSWER_MS * times, talk.request({ type:"offer", sdp:peer.localDescription!.sdp, ticket:target.ticket }), "NO_ANSWER");
    await peer.setRemoteDescription({ type:"answer", sdp:answer! });
    placed = true;
    theirs.forEach(add);
    theirs = [];
    await within(OPEN_MS * times, new Promise<void>((resolve, reject) => {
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
