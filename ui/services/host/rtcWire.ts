import type { Wire } from "./keepLink";

/** How long a shaken link may bring nothing; the desktop holds its end for 30 s (rtc_host). Data on a slow line
 * holds the browser's pings up, so whatever comes shows that the link is alive. */
const STALL_MS = 8000;
const PIECE = 16 * 1024 - 1;

// Room for a 64 MiB mesh encoded as base64 plus its JSON envelope.
export const MAX_REPLY_CHARS = 96 * 1024 * 1024;

/** The host's last message, naming why it closes the channel (rtc_host). */
const CLOSED = /^\{"t":"closed","code":(\d+)\}$/;

/** The data channel as a Wire: messages in 16 KiB pieces (first byte 1 = more, 0 = last). */
export function rtcWire(peer:RTCPeerConnection, channel:RTCDataChannel): Wire {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let text = "";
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
    clearTimeout(stall);
    peer.close();
    link.onclose(code);
  }
  function wait() {
    clearTimeout(stall);
    stall = window.setTimeout(() => { if (peer.connectionState !== "connected") end(1006); }, STALL_MS);
  }
  channel.onmessage = (event) => {
    if (ended) return;
    if (peer.connectionState === "disconnected") wait();
    const frame = new Uint8Array(event.data as ArrayBuffer);
    const more = frame[0] === 1;
    if (!more && frame[0] !== 0) return end(1002);
    text += decoder.decode(frame.subarray(1), { stream:more });
    if (text.length > MAX_REPLY_CHARS) return end(1009);
    if (more) return;
    const whole = text;
    text = "";
    const closed = CLOSED.exec(whole);
    if (closed) end(Number(closed[1])); else link.onmessage(whole);
  };
  channel.onclose = () => end(1006);
  peer.addEventListener("connectionstatechange", () => {
    const state = peer.connectionState;
    if (state === "failed" || state === "closed") end(1006);
    else if (state === "disconnected") wait();
    else if (state === "connected") clearTimeout(stall);
  });
  return link;
}
