// Which desktop an Easy Connect page reaches. Kept apart from easy.ts (the WebRTC and Nostr
// side), which only an Easy Connect page loads.
//
// The QR link opens this web app with `#h=<desktop key>&t=<ticket>&r=<relays>`. The fragment never
// reaches the site's server; it stays in the address so a home-screen app added from it keeps it.

const KEY = "loom.easy";

/** The desktop's public key, its relays, the QR link's ticket and this device's secret key (hex). */
export type Target = { host:string; relays:string[]; ticket:string|null; secret:string };
type Saved = { host:string; relays:string[]; secret:string };

/**
 * Why an Easy Connect attempt failed. DENIED: not let in (unpaired, or a ticket that expired) ·
 * REMOTE_OFF: Easy Connect is off on the desktop · OUTDATED: the desktop speaks another version ·
 * NO_RELAY: no relay reachable · NO_ANSWER: the desktop did not answer · NO_ROUTE: no direct path
 * between the two (Private Connect is the way then) · BUSY, BAD, OFFER, FAILED: from the desktop.
 */
export type EasyProblem = "DENIED"|"REMOTE_OFF"|"OUTDATED"|"NO_RELAY"|"NO_ANSWER"|"NO_ROUTE"|"BUSY"|"BAD"|"OFFER"|"FAILED";

/** A message link, the way host.ts uses a WebSocket. */
export type Wire = {
  send(text:string): void;
  close(): void;
  onmessage: (text:string)=>void;
  onclose: (code:number)=>void;
};

function read(): Saved|null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
}

const hex = (bytes:Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * The desktop this page reaches over Easy Connect: from the QR link's fragment (kept, with this
 * device's key, for later visits), else the one kept before. Null: not an Easy Connect page.
 */
export function easyTarget(): Target|null {
  if (typeof location === "undefined") return null;
  const hash = new URLSearchParams(location.hash.slice(1));
  const host = hash.get("h");
  let saved = read();
  if (host && /^[0-9a-f]{64}$/.test(host)) {
    const relays = (hash.get("r") ?? "").split(",").filter((r) => /^wss?:\/\//.test(r));
    // A secp256k1 key: 32 random bytes (one outside the curve's range is too unlikely to matter).
    const secret = saved?.host === host ? saved.secret : hex(crypto.getRandomValues(new Uint8Array(32)));
    saved = { host, relays: relays.length ? relays : saved?.relays ?? [], secret };
    localStorage.setItem(KEY, JSON.stringify(saved));
  }
  if (!saved || !saved.relays.length) return null;
  const ticket = host === saved.host ? hash.get("t") : null;
  return { host:saved.host, relays:saved.relays, ticket, secret:saved.secret };
}
