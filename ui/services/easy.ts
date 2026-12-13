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
const CHANNEL = "loom";
const STUN = ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"];
const GATHER_MS = 2500;
const ANSWER_MS = 20000;
const OPEN_MS = 20000;
/** A link that stays "disconnected" this long is dropped and negotiated anew. */
const STALL_MS = 5000;
const PIECE = 16 * 1024 - 1;

const now = () => Math.floor(Date.now() / 1000);
const randomHex = (bytes:number) => bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));

/** Sends the offer through every relay and waits for the desktop's signed answer to it. */
function negotiate(target:Target, sdp:string): Promise<string> {
  const secret = hexToBytes(target.secret);
  const me = getPublicKey(secret);
  const key = getConversationKey(secret, target.host);
  const session = randomHex(16);
  const body = { v:VERSION, type:"offer", session, sdp, ticket:target.ticket };
  const offer = finalizeEvent({ kind:KIND, created_at:now(), tags:[["p", target.host]], content:encrypt(JSON.stringify(body), key) }, secret);
  const sockets: WebSocket[] = [];
  const seen = new Set<string>();
  return new Promise<string>((resolve, reject) => {
    let failed = 0;
    const timer = setTimeout(() => reject("NO_ANSWER"), ANSWER_MS);
    const heard = (event:any) => {
      if (!event || event.kind !== KIND || event.pubkey !== target.host || seen.has(event.id)) return;
      if (Math.abs(event.created_at - now()) > FRESH_S || !verifyEvent(event)) return;
      seen.add(event.id);
      let message: any;
      try { message = JSON.parse(decrypt(event.content, key)); } catch { return; }
      if (message?.session !== session) return;
      clearTimeout(timer);
      if (message.type === "answer" && typeof message.sdp === "string") resolve(message.sdp);
      else reject(message.code ?? "FAILED");
    };
    for (const url of target.relays) {
      let socket: WebSocket;
      try { socket = new WebSocket(url); } catch { failed++; continue; }
      sockets.push(socket);
      socket.onopen = () => {
        socket.send(JSON.stringify(["REQ", "loom", { kinds:[KIND], "#p":[me], authors:[target.host], since:now() - 10 }]));
        socket.send(JSON.stringify(["EVENT", offer]));
      };
      socket.onmessage = (message) => {
        try {
          const parts = JSON.parse(String(message.data));
          if (parts[0] === "EVENT") heard(parts[2]);
        } catch { /* not ours */ }
      };
      socket.onerror = () => { if (++failed === target.relays.length) { clearTimeout(timer); reject("NO_RELAY"); } };
    }
    if (failed === target.relays.length) { clearTimeout(timer); reject("NO_RELAY"); }
  }).finally(() => { for (const socket of sockets) socket.close(); });
}

function gathered(peer:RTCPeerConnection) {
  return new Promise<void>((resolve) => {
    if (peer.iceGatheringState === "complete") return resolve();
    setTimeout(resolve, GATHER_MS);
    peer.addEventListener("icegatheringstatechange", () => { if (peer.iceGatheringState === "complete") resolve(); });
  });
}

/**
 * Opens a link to the desktop: a new connection each time (a changed network, or a phone back
 * from sleep, negotiates afresh).
 * Rejects with an EasyProblem (easyTarget.ts).
 */
export async function openEasy(target:Target): Promise<Wire> {
  const peer = new RTCPeerConnection({ iceServers:[{ urls:STUN }] });
  const channel = peer.createDataChannel(CHANNEL);
  channel.binaryType = "arraybuffer";
  try {
    await peer.setLocalDescription(await peer.createOffer());
    await gathered(peer);
    const answer = await negotiate(target, peer.localDescription!.sdp);
    await peer.setRemoteDescription({ type:"answer", sdp:answer });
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
