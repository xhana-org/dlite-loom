// What a desktop is called on this device. It tells its own name in the QR link and again at each sign-in;
// the user may give it another. Both the webgate and the UI ask here.

import { desktop } from "../native.ts";

/** Each before the desktop's key. */
const ALIAS = "loom.hostAlias.", NAME = "loom.hostName.";

function read(key:string): string {
  try { return localStorage.getItem(key)?.trim() ?? ""; } catch { return ""; }
}

/** The name the user gave it, "" when none. */
export const savedAlias = (id:string) => read(ALIAS + id);
export function saveAlias(id:string, value:string) {
  const alias = value.trim();
  try {
    if (alias) localStorage.setItem(ALIAS + id, alias); else localStorage.removeItem(ALIAS + id);
  } catch { /* storage off */ }
}

/** The name it last told, "" when none: kept for while it is offline. */
export const savedName = (id:string) => read(NAME + id);
/** Keeps what it told as its name, and answers it; "" when that is no name, which leaves the one there. */
export function keepName(id:string, told:unknown): string {
  // One line, as long as a desktop lets a device's be.
  const name = typeof told === "string" ? [...told.replace(/\p{Cc}/gu, "")].slice(0, 40).join("").trim() : "";
  if (name) try { localStorage.setItem(NAME + id, name); } catch { /* told again on the next connection */ }
  return name;
}

/** What it is called without the user's name for it. "origin" is the desktop that served this page. */
export const ownName = (id:string, told = savedName(id)) =>
  told || (id !== "origin" ? id.slice(0, 10) : desktop ? "Local" : location.hostname);
export const nameOf = (id:string, told?:string) => savedAlias(id) || ownName(id, told);
