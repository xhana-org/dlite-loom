import { finalizeEvent, getPublicKey, verifyEvent } from "nostr-tools/pure";
import { decrypt, encrypt, getConversationKey } from "nostr-tools/nip44";
import { bytesToHex, hexToBytes } from "nostr-tools/utils";
import type { Target, Wire } from "./easyTarget";

// Easy Connect, on a device: a direct WebRTC link to the desktop, negotiated over public Nostr
// relays with messages only the two keys can read and both sides sign. The link then carries the
// same messages as the WebSocket; the host decides who may do what.
//
// Loaded only on an Easy Connect page (see easyTarget.ts), so the desktop never carries it.

/** Must match nostr_signal::KIND. */
const KIND = 25050;
/** Must match loom_remote::EASY_VERSION. */
const VERSION = 1;
/** Must match nostr_signal::FRESH_SECS. */
const FRESH_S = 120;
/** Must match rtc_host::CHANNEL. */
const CHANNEL = "preset";
const STUN = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];
const GATHER_MS = 2500;
const ANSWER_MS = 20000;
const OPEN_MS = 20000;
/** A link that stays "disconnected" this long is dropped and negotiated anew. */
const STALL_MS = 5000;
const PIECE = 16 * 1024 - 1;

const now = () => Math.floor(Date.now() / 1000);
const randomHex = (bytes:number) => bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));

/** How long after the offer late candidates are collected before they go out together. */
const LATE_MS = 10000;

/**
 * One negotiation's talk with the desktop over every relay: `offer` sends the offer and waits for
 * the desktop's signed answer to it; `send` sends a later message of the same session; the
 * desktop's late candidates arrive at `onCandidates`.
 */
function signaling(target:Target) {
  const secret = hexToBytes(target.secret);
  const me = getPublicKey(secret);
  const key = getConversationKey(secret, target.host);
  const session = randomHex(16);
  const sockets: WebSocket[] = [];
  const seen = new Set<string>();
  const ready: string[] = [];
  let failed = 0;
  let answered: ((sdp:string)=>void)|null = null;
  let refused: ((problem:string)=>void)|null = null;
  const talk = {
    onCandidates: (_candidates:string[]) => {},
    send(body:object) {
      const event = finalizeEvent({ kind:KIND, created_at:now(), tags:[["p", target.host]], content:encrypt(JSON.stringify({ v:VERSION, session, ...body }), key) }, secret);
      const frame = JSON.stringify(["EVENT", event]);
      // A relay still connecting sends it once open (the desktop drops the copies).
      if (sockets.some((socket) => socket.readyState === WebSocket.CONNECTING)) ready.push(frame);
      for (const socket of sockets) if (socket.readyState === WebSocket.OPEN) socket.send(frame);
    },
    offer(sdp:string, ticket:string|null) {
      return new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject("NO_ANSWER"), ANSWER_MS);
        answered = (sdp) => { clearTimeout(timer); resolve(sdp); };
        refused = (problem) => { clearTimeout(timer); reject(problem); };
        if (failed === sockets.length) refused("NO_RELAY");
        talk.send({ type:"offer", sdp, ticket });
      });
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
    if (message.type === "answer" && typeof message.sdp === "string") answered?.(message.sdp);
    else if (message.type === "candidates" && Array.isArray(message.candidates)) talk.onCandidates(message.candidates.filter((c:unknown) => typeof c === "string"));
    else if (message.type === "error") refused?.(message.code ?? "FAILED");
  };
  for (const url of target.relays) {
    let socket: WebSocket;
    try { socket = new WebSocket(url); } catch { continue; }
    sockets.push(socket);
    socket.onopen = () => {
      socket.send(JSON.stringify(["REQ", "preset", { kinds:[KIND], "#p":[me], authors:[target.host], since:now() - 10 }]));
      for (const frame of ready) socket.send(frame);
    };
    socket.onmessage = (message) => {
      try {
        const parts = JSON.parse(String(message.data));
        if (parts[0] === "EVENT") heard(parts[2]);
      } catch { /* not ours */ }
    };
    socket.onerror = () => { if (++failed === sockets.length) refused?.("NO_RELAY"); };
  }
  return talk;
}

function gathered(peer:RTCPeerConnection, wait:number) {
  return new Promise<void>((resolve) => {
    if (peer.iceGatheringState === "complete") return resolve();
    setTimeout(resolve, wait);
    peer.addEventListener("icegatheringstatechange", () => { if (peer.iceGatheringState === "complete") resolve(); });
  });
}

/**
 * Opens a link to the desktop: a new connection each time (a changed network, or a phone back
 * from sleep, negotiates afresh). Candidates found after the offer went out follow in one batch.
 * Rejects with an EasyProblem (easyTarget.ts).
 */
export async function openEasy(target:Target): Promise<Wire> {
  const peer = new RTCPeerConnection({ iceServers:[{ urls:STUN }] });
  const channel = peer.createDataChannel(CHANNEL);
  channel.binaryType = "arraybuffer";
  const talk = signaling(target);
  const late: string[] = [];
  let offered = false;
  peer.addEventListener("icecandidate", (event) => { if (offered && event.candidate?.candidate) late.push(event.candidate.candidate); });
  // The desktop's late candidates, kept until its answer is in place.
  let theirs: string[] = [];
  let placed = false;
  const add = (candidate:string) => peer.addIceCandidate({ candidate, sdpMLineIndex:0 }).catch(() => {});
  talk.onCandidates = (candidates) => { if (placed) candidates.forEach(add); else theirs.push(...candidates); };
  try {
    await peer.setLocalDescription(await peer.createOffer());
    await gathered(peer, GATHER_MS);
    offered = true;
    const answer = await talk.offer(peer.localDescription!.sdp, target.ticket);
    await peer.setRemoteDescription({ type:"answer", sdp:answer });
    placed = true;
    theirs.forEach(add);
    theirs = [];
    // Sent after the answer, so the desktop has the connection to add them to.
    void gathered(peer, LATE_MS).then(() => {
      if (late.length && peer.connectionState !== "connected" && peer.connectionState !== "closed") {
        talk.send({ type:"candidates", candidates:late.splice(0, 32) });
      }
    });
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject("NO_ROUTE"), OPEN_MS);
      channel.onopen = () => { clearTimeout(timer); resolve(); };
      peer.addEventListener("connectionstatechange", () => {
        if (peer.connectionState === "failed") { clearTimeout(timer); reject("NO_ROUTE"); }
      });
    });
  } catch (problem) {
    peer.close();
    throw typeof problem === "string" ? problem : "FAILED";
  } finally {
    talk.close();
  }
  return wire(peer, channel);
}

/** The data channel as a Wire: messages in 16 KiB pieces (first byte 1 = more, 0 = last). */
function wire(peer:RTCPeerConnection, channel:RTCDataChannel): Wire {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let parts: Uint8Array[] = [];
  let ended = false;
  let stall: number|undefined;
  const link: Wire = {
    send(text) {
      const bytes = encoder.encode(text);
      let at = 0;
      do {
        const piece = bytes.subarray(at, at + PIECE);
        at += PIECE;
        const frame = new Uint8Array(piece.length + 1);
        frame[0] = at < bytes.length ? 1 : 0;
        frame.set(piece, 1);
        channel.send(frame);
      } while (at < bytes.length);
    },
    close() { end(1000); },
    onmessage: () => {},
    onclose: () => {},
  };
  function end(code:number) {
    if (ended) return;
    ended = true;
    clearTimeout(stall);
    peer.close();
    link.onclose(code);
  }
  channel.onmessage = (event) => {
    const frame = new Uint8Array(event.data as ArrayBuffer);
    if (!frame.length) return;
    parts.push(frame.subarray(1));
    if (frame[0] !== 0) return;
    const whole = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const part of parts) { whole.set(part, at); at += part.length; }
    parts = [];
    const text = decoder.decode(whole);
    try {
      const message = JSON.parse(text);
      if (message?.t === "closed") { end(Number(message.code) || 1000); return; }
    } catch { /* passed on as is */ }
    link.onmessage(text);
  };
  channel.onclose = () => end(1006);
  peer.addEventListener("connectionstatechange", () => {
    const state = peer.connectionState;
    if (state === "failed" || state === "closed") end(1006);
    else if (state === "disconnected") { clearTimeout(stall); stall = window.setTimeout(() => { if (peer.connectionState !== "connected") end(1006); }, STALL_MS); }
    else if (state === "connected") clearTimeout(stall);
  });
  return link;
}
