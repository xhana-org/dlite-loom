import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { blake2b } from "@noble/hashes/blake2.js";
import { signed } from "./bundleSignature.ts";
import { drop, keep, kept, prune, serveMissing, takeBundle } from "./uiBundle.ts";

const pair = generateKeyPairSync("ed25519"), keyId = randomBytes(8);
const text = (kind, body) => btoa(`untrusted comment: x\n${Buffer.concat([Buffer.from(kind), keyId, body]).toString("base64")}\n`);
const KEY = text("Ed", pair.publicKey.export({ type:"spki", format:"der" }).subarray(-32));
const signature = content => text("ED", sign(null, blake2b(content, { dkLen:64 }), pair.privateKey));

function page() {
  const items = new Map(), files = new Map();
  globalThis.localStorage = { getItem:k => items.get(k) ?? null, setItem:(k, v) => items.set(k, v), removeItem:k => items.delete(k) };
  globalThis.location = { href:"https://app.example/?x#y" };
  globalThis.caches = { open:async () => ({
    match:async url => files.get(url)?.clone(), put:async (url, response) => void files.set(url, response),
    keys:async () => [...files.keys()].map(url => ({ url })), delete:async request => files.delete(request.url ?? request),
  }) };
  globalThis.fetch = async () => ({ ok:false });
  return files;
}
function desktop(files, change = {}) {
  const sha = body => createHash("sha256").update(body).digest("hex");
  const list = Buffer.from(JSON.stringify({ entry:"assets/main.js", css:[], first:["assets/main.js"],
    files:Object.fromEntries(Object.entries(files).map(([name, body]) => [name, [body.length, sha(body)]])) }));
  const served = { ...files, "bundle.json":list, "bundle.json.sig":signature(list), ...change };
  const asked = [];
  return { id:sha(list).slice(0, 32), asked, read:async path => {
    asked.push(path);
    if (served[path] instanceof Error) throw "OFFLINE";
    return served[path] === undefined ? null : new Uint8Array(Buffer.from(served[path]));
  } };
}
const get = (from, more = {}) => takeBundle({ id:from.id, read:from.read, key:KEY, progress() {},
  unsigned: async () => { throw "UNSIGNED"; }, ready: async (bundle, official) => { if (official) keep("pc", bundle); }, ...more });
const FILES = { "assets/main.js":"main", "assets/a.js":"a", "assets/b.js":"b" };

test("the first screen's files open the UI, the rest follow, and the one before it is dropped", async () => {
  const cache = page(), first = desktop(FILES), done = [];
  await get(first, { progress:part => done.push(part), ready:async bundle => {
    assert.deepEqual(first.asked, ["bundle.json", "bundle.json.sig", "assets/main.js"]);
    keep("pc", bundle);
  } });
  assert.deepEqual(done, [1]);
  assert.deepEqual(kept("pc"), { id:first.id, entry:"assets/main.js", css:[] });
  assert.equal(await cache.get(`https://app.example/b/assets/a.js`).clone().text(), "a");
  // The next one asks only for what is not here yet.
  const second = desktop({ ...FILES, "assets/c.js":"c" });
  await get(second);
  assert.deepEqual(second.asked, ["bundle.json", "bundle.json.sig", "assets/c.js"]);
  const third = desktop({ "assets/main.js":"main" });
  await get(third);
  await prune(third.id);
  assert.deepEqual([...cache.keys()].map(url => url.split("/b/")[1]).sort(), [`${third.id}.json`, "assets/main.js"].sort());
  await drop("pc", third.id);
  assert.deepEqual([kept("pc"), cache.size], [null, 0]);
});

test("a cut transfer goes on where it stopped and is not opened before its first screen is here", async () => {
  page();
  await assert.rejects(get(desktop(FILES, { "assets/main.js":new Error() })), e => e === "OFFLINE");
  assert.equal(kept("pc"), null);
  await assert.rejects(get(desktop(FILES, { "assets/b.js":new Error() })), e => e === "OFFLINE");
  // What the other lanes had begun is kept too.
  await new Promise(resolve => setTimeout(resolve, 20));
  const again = desktop(FILES);
  await get(again);
  assert.deepEqual(again.asked, ["assets/b.js"]);
});

test("nothing that is not as listed is kept, nor what the user did not allow", async () => {
  const other = generateKeyPairSync("ed25519").privateKey;
  const evil = desktop(FILES);
  const forged = text("ED", sign(null, blake2b(Buffer.from(await evil.read("bundle.json")), { dkLen:64 }), other));
  for (const [change, why] of [[{ "bundle.json.sig":undefined }, "UNSIGNED"], [{ "bundle.json.sig":forged }, "UNSIGNED"],
    [{ "assets/a.js":"x" }, "FILE"], [{ "bundle.json":"{}" }, "LIST"]]) {
    const cache = page(), from = desktop(FILES, change);
    await assert.rejects(get(from), e => e === why, why);
    if (why === "UNSIGNED") assert.deepEqual([cache.size, from.asked], [0, ["bundle.json", "bundle.json.sig"]]);
  }
  // Not what the list says: broken, not a question of who made it.
  page();
  await assert.rejects(get(desktop(FILES, { "bundle.json.sig":undefined, "assets/a.js":"x" }), { unsigned: async () => {} }), e => e === "FILE");
});

test("an allowed UI lies apart from the official ones and is asked about each time", async () => {
  const cache = page(), at = url => cache.get(`https://app.example/b/${url}`)?.clone().text();
  // The same file names, with other content.
  const own = desktop({ ...FILES, "assets/a.js":"own a" }, { "bundle.json.sig":undefined }), official = desktop(FILES);
  let asked = 0, opened;
  const allow = { unsigned: async () => { asked++; }, ready: async (bundle, signed) => { opened = [bundle, signed]; } };
  await get(own, allow);
  await get(own, allow);
  assert.equal(asked, 2);
  assert.deepEqual(opened, [{ id:own.id, entry:`${own.id}/assets/main.js`, css:[] }, false]);
  assert.equal(kept("pc"), null);
  await get(official, { ...allow, unsigned: () => assert.fail() });
  assert.equal(opened[1], true);
  assert.deepEqual([await at("assets/a.js"), await at(`${own.id}/assets/a.js`)], ["a", "own a"]);

  // Its missing files come from the desktop to its own folder.
  let hear;
  Object.defineProperty(globalThis, "navigator", { configurable:true, value:{ serviceWorker:{ addEventListener:(_, f) => { hear = f; }, startMessages() {} } } });
  serveMissing(() => own.id, own.read);
  const miss = path => new Promise(resolve => hear({ data:{ loomMissing:path }, ports:[{ postMessage:resolve }] }));
  cache.delete(`https://app.example/b/${own.id}/assets/b.js`);
  assert.deepEqual([await miss(`${own.id}/assets/b.js`), await miss("assets/b.js")], [true, false]);
  assert.equal(await at(`${own.id}/assets/b.js`), "b");

  await prune(own.id);
  assert.ok([...cache.keys()].every(url => url.includes(`/b/${own.id}/`)) && cache.size === 4);
  await prune(official.id);
  assert.ok([...cache.keys()].every(url => !url.includes(own.id)));
});

test("the app's update key reads as one and signs nothing here", () => {
  const { pubkey } = JSON.parse(readFileSync("app/tauri.conf.json", "utf8")).plugins.updater;
  const content = Buffer.from("x");
  assert.equal(signed(content, signature(content), KEY), true);
  assert.equal(signed(Buffer.from("y"), signature(content), KEY), false);
  assert.equal(Buffer.from(atob(pubkey).split("\n")[1], "base64").length, 42);
  assert.equal(signed(content, signature(content), pubkey), false);
});
