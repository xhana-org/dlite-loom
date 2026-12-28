// Which desktop an Easy Connect page reaches. Kept apart from easy.ts (the WebRTC and Nostr
// side), which only an Easy Connect page loads.
//
// The QR link opens this web app with `#h=<desktop key>&t=<ticket>&r=<relays>`. The fragment never
// reaches the site's server, and the page takes it out of the address at once: what it carries is
// kept in this browser's storage, the ticket only until it is used. A home-screen app may not
// share that storage (iOS) and opens without the fragment, so it takes the same link pasted in.

const KEY = "loom.targets";

/** The desktop's public key, its relays, the QR link's ticket and this device's secret key (hex). */
export type Target = { host:string; relays:string[]; ticket:string|null; secret:string };

/**
 * Why an Easy Connect attempt failed. DENIED: not let in (unpaired, or a ticket that expired) ·
 * REMOTE_OFF: Easy Connect is off on the desktop · OUTDATED: the desktop speaks another version ·
 * NO_RELAY: no relay reachable · NO_ANSWER: the desktop did not answer · NO_ROUTE: no direct path
 * between the two (Private Connect is the way then) · BUSY, BAD, OFFER, FAILED: from the desktop.
 */
export type EasyProblem = "DENIED"|"REMOTE_OFF"|"OUTDATED"|"NO_RELAY"|"NO_ANSWER"|"NO_ROUTE"|"BUSY"|"BAD"|"OFFER"|"FAILED";

export function targets(): Target[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

export function selectTarget(id:string, tab?:string) {
  sessionStorage.setItem("loom.selected", id);
  if (tab) sessionStorage.setItem("loom.open." + id, tab);
}

export function selectedTarget(desktop:boolean): Target|null {
  if (typeof location === "undefined") return null;
  if (!desktop && location.hash && adoptLink(location.hash)) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  const id = sessionStorage.getItem("loom.selected");
  const list = targets();
  return list.find(t => t.host === id) ?? (desktop || id === "origin" ? null : list[0] ?? null);
}

const hex = (bytes:Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/** Keeps what an Easy Connect link carries after `#`; false if it is not one. */
function adopt(fragment:string): boolean {
  const hash = new URLSearchParams(fragment);
  const host = hash.get("h");
  if (!host || !/^[0-9a-f]{64}$/.test(host)) return false;
  const list = targets();
  const saved = list.find(t => t.host === host);
  const relays = (hash.get("r") ?? "").split(",").filter((r) => /^wss?:\/\//.test(r));
  // A secp256k1 key: 32 random bytes (one outside the curve's range is too unlikely to matter).
  const secret = saved?.secret ?? hex(crypto.getRandomValues(new Uint8Array(32)));
  const ticket = hash.get("t");
  const next: Target = {
    host,
    relays: relays.length ? relays : saved?.relays ?? [],
    secret,
    ticket: ticket && /^[0-9a-f]{1,64}$/.test(ticket) ? ticket : null,
  };
  if (!next.relays.length) return false;
  localStorage.setItem(KEY, JSON.stringify([next, ...list.filter(t => t.host !== host)]));
  selectTarget(host);
  return true;
}

/** Takes a pasted Easy Connect link (or just what follows its `#`); false if it is not one. */
export function adoptLink(text:string): boolean {
  const at = text.indexOf("#");
  return adopt((at < 0 ? text : text.slice(at + 1)).trim());
}

/** Forgets the ticket: used for pairing, or refused. */
export function dropTicket(target:Target) {
  if (!target.ticket) return;
  const list = targets();
  const saved = list.find(t => t.host === target.host);
  if (saved && saved.ticket === target.ticket) {
    saved.ticket = null;
    localStorage.setItem(KEY, JSON.stringify(list));
  }
  target.ticket = null;
}

/**
 * The user will not open this desktop: one whose link was not used yet is forgotten, a paired one goes
 * behind the others. False when it is the only one.
 */
export function passOver(target:Target): boolean {
  const others = targets().filter(t => t.host !== target.host);
  const next = target.ticket ? others : [...others, target];
  localStorage.setItem(KEY, JSON.stringify(next));
  if (next[0]) selectTarget(next[0].host);
  return next[0]?.host !== target.host;
}

/** The link to paste into the home-screen app: this page with what the QR link carried. */
export function shareLink(target:Target): string|null {
  if (!target.ticket) return null;
  const relays = target.relays.map(encodeURIComponent).join(",");
  return `${location.origin}${location.pathname}#h=${target.host}&t=${target.ticket}&r=${relays}`;
}
