// The desktops' web UIs, kept on this device. The site itself holds none, only the webgate that gets
// and opens them (ui/webgate/webgate.ts), so a page always shows the one built with the desktop it reaches.
//
// The code runs with this site's rights, over every desktop paired here. So a list signed with the key
// the app's updates are signed with is official and taken at once, any other only when the user says so,
// and of either only files that match it.
//
// A file's name carries its content's hash, so all official UIs lie in one folder and share what they
// have in common. Anyone can give a file any name, so one that is not official lies in a folder of its
// own, and is never `keep`t: the next page asks again. Other versions of this file read what this one
// writes: the shapes of `Kept` and `List`, the cache's name and its `b/<path>` addresses (public/sw.js)
// never change.
import type { ReadFile } from "./uiTap.ts";

const KEPT = "loom.uiBundles";
const CACHE = "loom-ui";
const LIST = "bundle.json";

/** The UI a desktop's page opens: its id, its entry script and the entry's stylesheets. */
export type Kept = { id:string; entry:string; css:string[] };
/** `bundle.json` (writeBundle.ts): every file with its size and SHA-256; `first` are those the first screen needs. */
type List = { entry:string; css:string[]; first:string[]; files:Record<string, [size:number, sha256:string]> };
/** Files asked for at a time. */
const LANES = 6;

const hex = (bytes:ArrayBuffer) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (bytes:Uint8Array<ArrayBuffer>) => hex(await crypto.subtle.digest("SHA-256", bytes));
/** As the host names it (`bundle`, app/host). */
const idOf = async (list:Uint8Array<ArrayBuffer>) => (await sha256(list)).slice(0, 32);
/** The UI the desktop has now, asked over a link that should answer within `wait`. */
export async function currentId(read:ReadFile, wait:number) {
  const list = await read(LIST, wait);
  return list && idOf(list);
}

function stored(): Record<string, Kept> {
  try { return JSON.parse(localStorage.getItem(KEPT) ?? "{}") ?? {}; } catch { return {}; }
}
/** Where the service worker serves a kept file. */
export const address = (path:string) => new URL(`b/${path}`, location.href.split(/[?#]/)[0]).href;
const listAddress = (id:string, folder = "") => address(`${folder}${id}.json`);
/** Where all of a UI that is not official lies. */
const apart = (id:string) => `${id}/`;

export const kept = (host:string): Kept|null => stored()[host] ?? null;

export function keep(host:string, bundle:Kept) {
  localStorage.setItem(KEPT, JSON.stringify({ ...stored(), [host]:bundle }));
}

/** The next page opens none for this desktop before it has asked it. */
export function forget(host:string) {
  const all = stored();
  delete all[host];
  localStorage.setItem(KEPT, JSON.stringify(all));
}

/** Forgets a UI that did not open, files too: they may be what is wrong. */
export async function drop(host:string, id:string) {
  forget(host);
  const cache = await caches.open(CACHE);
  const list = await cachedList(cache, id);
  for (const path of Object.keys(list?.files ?? {})) await cache.delete(address(path));
  await cache.delete(listAddress(id));
}

/** What the browser does not take without its type. */
const TYPES: Record<string, string> = { js:"text/javascript", css:"text/css", wasm:"application/wasm", svg:"image/svg+xml" };
const response = (path:string, bytes:Uint8Array<ArrayBuffer>) =>
  new Response(bytes, { headers:{ "Content-Type":TYPES[path.split(".").at(-1)!] ?? "application/octet-stream" } });

async function cachedList(cache:Cache, id:string, folder?:string): Promise<List|null> {
  const here = await cache.match(listAddress(id, folder));
  return here ? here.json() : null;
}

/** Gets one listed file and keeps it. */
async function bring(cache:Cache, list:List, folder:string, path:string, read:ReadFile) {
  const [size, hash] = list.files[path]!;
  const file = await read(path);
  if (file?.length !== size || await sha256(file) !== hash) throw "FILE";
  await cache.put(address(folder + path), response(path, file));
}

export type Taking = {
  id:string; read:ReadFile;
  /** The public key official lists are signed with. */
  key:string;
  /** The list has no official signature. Nothing of it is kept yet, and nothing will be if this rejects. */
  unsigned(): Promise<void>;
  /** How much of what the first screen needs is here, 0 to 1. */
  progress(done:number): void;
  /** The first screen's files are here. The rest are got after it. */
  ready(bundle:Kept, official:boolean): Promise<void>;
};

/**
 * Gets the UI `id` from the desktop, only the files this device lacks. Throws `LIST`, `FILE` (missing
 * or not what the list says), what `unsigned` threw, or the link's error; what was got stays.
 */
export async function takeBundle({ id, read, key, unsigned, progress, ready }:Taking): Promise<void> {
  const cache = await caches.open(CACHE);
  let list = await cachedList(cache, id), folder = "";
  if (!list) {
    const [bytes, signature, { signed }] = await Promise.all([
      read(LIST), read(LIST + ".sig"), import("./bundleSignature.ts"),
    ]);
    if (!bytes || await idOf(bytes) !== id) throw "LIST";
    list = JSON.parse(new TextDecoder().decode(bytes)) as List;
    if (!signature || !signed(bytes, new TextDecoder().decode(signature), key)) {
      await unsigned();
      folder = apart(id);
    }
    await cache.put(listAddress(id, folder), response(LIST, bytes));
  }
  const { files, first, entry, css } = list, found = list;
  const have = new Set((await cache.keys()).map(request => request.url));

  async function all(names:string[], got:(name:string)=>void) {
    const next = names[Symbol.iterator]();
    let failed = false;
    await Promise.all(Array.from({ length:LANES }, async () => {
      for (const name of next) {
        if (failed) return;
        try { if (!have.has(address(folder + name))) await bring(cache, found, folder, name, read); }
        catch (error) { failed = true; throw error; }
        got(name);
      }
    }));
  }
  const total = first.reduce((sum, name) => sum + files[name]![0], 0) || 1;
  let done = 0;
  await all(first, name => progress((done += files[name]![0]) / total));
  await ready({ id, entry:folder + entry, css:css.map(path => folder + path) }, !folder);
  const early = new Set(first);
  await all(Object.keys(files).filter(name => !early.has(name)), () => {});
}

/** Answers the service worker when the page's UI needs a file that has not come yet. */
export function serveMissing(running:()=>string|null, read:ReadFile) {
  navigator.serviceWorker?.addEventListener("message", event => {
    const path = event.data?.loomMissing;
    if (!path) return;
    void (async () => {
      const cache = await caches.open(CACHE), id = running();
      if (!id) throw "FILE";
      const folder = path.startsWith(apart(id)) ? apart(id) : "", name = path.slice(folder.length);
      const list = await cachedList(cache, id, folder);
      if (!list?.files[name]) throw "FILE";
      await bring(cache, list, folder, name, read);
    })().then(() => event.ports[0]!.postMessage(true), () => event.ports[0]!.postMessage(false));
  });
  navigator.serviceWorker?.startMessages();
}

/** Drops every file that neither a desktop's page nor this one (`running`) opens. */
export async function prune(running:string) {
  const cache = await caches.open(CACHE), used = new Set<string>();
  for (const id of [running, ...Object.values(stored()).map(bundle => bundle.id)]) {
    used.add(listAddress(id));
    for (const path of Object.keys((await cachedList(cache, id))?.files ?? {})) used.add(address(path));
  }
  const own = address(apart(running));
  for (const { url } of await cache.keys()) if (!used.has(url) && !url.startsWith(own)) await cache.delete(url);
}
