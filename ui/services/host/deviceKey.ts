// This device's key for signing in to its desktop: an ECDSA P-256 pair made here with the private
// half not extractable, kept in IndexedDB, so script can sign with it but never read it out. Only
// the public half goes to the desktop, once, when pairing; each connection is then signed in by
// signing the challenge it opens with. Kept per desktop under `name`. For browsers: the desktop app's
// window has its keys in the app (desktopKey.ts).

const DB = "preset";
const STORE = "device-keys";
const ALGORITHM = { name:"ECDSA", namedCurve:"P-256" } as const;

/** The pair and, once the desktop approved it, the device id it signs in as. */
type Held = { pair:CryptoKeyPair; device:string|null };
/** The public half as the desktop's pairing takes it. */
export type PublicKey = { kind:"p256"; public:string };

const hex = (bytes:ArrayBuffer) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");

async function store<T>(mode:IDBTransactionMode, act:(keys:IDBObjectStore)=>IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const done = db.transaction(STORE, mode);
      const request = act(done.objectStore(STORE));
      done.oncomplete = () => resolve(request.result);
      done.onerror = done.onabort = () => reject(done.error);
    });
  } finally { db.close(); }
}

/** The held key, or null when there is none (never made, or the browser cleared it). */
async function held(name:string): Promise<Held|null> {
  try { return (await store<Held|undefined>("readonly", (keys) => keys.get(name))) ?? null; }
  catch { return null; }
}

/**
 * The credential for a connection that opened with `challenge`: `<device>:<signature hex>`, or
 * null when this device is not paired (no key, or one the desktop never approved).
 */
export async function signedHello(name:string, challenge:string): Promise<string|null> {
  const key = await held(name);
  if (!key?.device) return null;
  const signature = await crypto.subtle.sign({ name:"ECDSA", hash:"SHA-256" }, key.pair.privateKey, new TextEncoder().encode(challenge));
  return `${key.device}:${hex(signature)}`;
}

/** Whether a key the desktop approved is held. */
export async function paired(name:string): Promise<boolean> {
  return !!(await held(name))?.device;
}

/** The public half to pair with, making the pair the first time (a pending pairing keeps its key). */
export async function pairingKey(name:string): Promise<PublicKey> {
  let key = await held(name);
  if (!key) {
    key = { pair: await crypto.subtle.generateKey(ALGORITHM, false, ["sign", "verify"]), device:null };
    const made = key;
    await store("readwrite", (keys) => keys.put(made, name));
  }
  return { kind:"p256", public: hex(await crypto.subtle.exportKey("raw", key.pair.publicKey)) };
}

/** Records the device id the desktop approved this key as. */
export async function approved(name:string, device:string) {
  const key = await held(name);
  if (key) await store("readwrite", (keys) => keys.put({ ...key, device }, name));
}

/** Drops the key: the desktop no longer knows it, so the next pairing makes a new one. */
export async function forgetKey(name:string) {
  try { await store("readwrite", (keys) => keys.delete(name)); } catch { /* nothing to drop */ }
}
