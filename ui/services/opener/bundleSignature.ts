import { ed25519 } from "@noble/curves/ed25519.js";
import { blake2b } from "@noble/hashes/blake2.js";

// The signature Tauri's signer puts on the app's own packages (minisign), here over the UI's file
// list. Both the key and a `.sig` file are base64 of minisign's text, whose second line holds:
// key: "Ed" · key id (8) · public key (32); signature: "ED" · key id (8) · signature (64).

const bytes = (text:string) => Uint8Array.from(atob(text.trim()), c => c.charCodeAt(0));
const line = (file:string) => bytes(atob(file.trim()).split("\n")[1] ?? "");
const same = (a:Uint8Array, b:Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Whether the holder of `key`'s private half signed `content`. */
export function signed(content:Uint8Array, signature:string, key:string): boolean {
  try {
    const mark = line(signature), own = line(key);
    // "ED": the signature is over the content's hash.
    if (mark.length !== 74 || own.length !== 42 || mark[0] !== 0x45 || mark[1] !== 0x44) return false;
    if (!same(mark.subarray(2, 10), own.subarray(2, 10))) return false;
    return ed25519.verify(mark.subarray(10), blake2b(content, { dkLen:64 }), own.subarray(10));
  } catch { return false; }
}
