import type { Wire } from "./hostConnection";

const STALL_MS = 5000;
const PIECE = 16 * 1024 - 1;

// Room for a 64 MiB mesh encoded as base64 plus its JSON envelope.
export const MAX_REPLY_BYTES = 96 * 1024 * 1024;
const MAX_PIECES = Math.ceil(MAX_REPLY_BYTES / PIECE);

/** The data channel as a Wire: messages in 16 KiB pieces (first byte 1 = more, 0 = last). */
export function rtcWire(peer:RTCPeerConnection, channel:RTCDataChannel): Wire {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let parts: Uint8Array[] = [];
  let length = 0;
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
    close(code = 1000) { end(code); },
    onmessage: () => {},
    onclose: () => {},
  };
  function end(code:number) {
    if (ended) return;
    ended = true;
    parts = [];
    length = 0;
    clearTimeout(stall);
    peer.close();
    link.onclose(code);
  }
  channel.onmessage = (event) => {
    if (ended) return;
    const frame = new Uint8Array(event.data as ArrayBuffer);
    if (!frame.length || frame[0]! > 1 || (frame[0] && frame.length === 1)) return end(1002);
    const bytes = frame.subarray(1);
    if (bytes.length > PIECE || length + bytes.length > MAX_REPLY_BYTES || parts.length >= MAX_PIECES) return end(1009);
    if (frame[0]) {
      parts.push(bytes);
      length += bytes.length;
      return;
    }
    if (!parts.length) {
      link.onmessage(decoder.decode(bytes));
      return;
    }
    const whole = new Uint8Array(length + bytes.length);
    let at = 0;
    for (const part of parts) { whole.set(part, at); at += part.length; }
    whole.set(bytes, at);
    parts = [];
    length = 0;
    link.onmessage(decoder.decode(whole));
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
