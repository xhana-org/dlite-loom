// Which desktop an Easy Connect page reaches. Kept apart from easy.ts (the WebRTC and Nostr
// side), which only an Easy Connect page loads.
//
// The QR link opens this web app with `#h=<desktop key>&t=<ticket>&r=<relays>`. The fragment never
// reaches the site's server, and the page takes it out of the address at once: what it carries is
// kept in this browser's storage, the ticket only until it is used. A home-screen app may not
// share that storage (iOS) and opens without the fragment, so it takes the same link pasted in.

const KEY = "loom.easy";

/** The desktop's public key, its relays, the QR link's ticket and this device's secret key (hex). */
export type Target = { host:string; relays:string[]; ticket:string|null; secret:string };
type Saved = { host:string; relays:string[]; secret:string; ticket?:string|null };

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

/** Keeps what an Easy Connect link carries after `#`; false if it is not one. */
function adopt(fragment:string): boolean {
  const hash = new URLSearchParams(fragment);
  const host = hash.get("h");
  if (!host || !/^[0-9a-f]{64}$/.test(host)) return false;
  const saved = read();
  const relays = (hash.get("r") ?? "").split(",").filter((r) => /^wss?:\/\//.test(r));
  // A secp256k1 key: 32 random bytes (one outside the curve's range is too unlikely to matter).
  const secret = saved?.host === host ? saved.secret : hex(crypto.getRandomValues(new Uint8Array(32)));
  const ticket = hash.get("t");
  const next: Saved = {
    host,
    relays: relays.length ? relays : saved?.host === host ? saved.relays : [],
    secret,
    ticket: ticket && /^[0-9a-f]{1,64}$/.test(ticket) ? ticket : null,
  };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next.relays.length > 0;
}

/**
 * The desktop this page reaches over Easy Connect: from the QR link's fragment (then taken out of
 * the address), else the one kept before. Null: not an Easy Connect page.
 */
export function easyTarget(): Target|null {
  if (typeof location === "undefined") return null;
  if (location.hash.length > 1 && adopt(location.hash.slice(1))) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  const saved = read();
  if (!saved || !saved.relays.length) return null;
  return { host:saved.host, relays:saved.relays, ticket:saved.ticket ?? null, secret:saved.secret };
}

/** Takes a pasted Easy Connect link (or just what follows its `#`); false if it is not one. */
export function adoptLink(text:string): boolean {
  const at = text.indexOf("#");
  return adopt((at < 0 ? text : text.slice(at + 1)).trim());
}

/** Forgets the ticket: used for pairing, or refused. */
export function dropTicket() {
  const saved = read();
  if (saved?.ticket) localStorage.setItem(KEY, JSON.stringify({ ...saved, ticket:null }));
}

/** The link to paste into the home-screen app: this page with what the QR link carried. */
export function shareLink(target:Target): string|null {
  if (!target.ticket) return null;
  const relays = target.relays.map(encodeURIComponent).join(",");
  return `${location.origin}${location.pathname}#h=${target.host}&t=${target.ticket}&r=${relays}`;
}
