import test from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { blake2b } from "@noble/hashes/blake2.js";
import { signed } from "./bundleSignature.ts";
import { drop, isVersion, keep, kept, prune, serveMissing, takeBundle } from "./uiBundle.ts";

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
function desktop(files, change = {}, version = "1.0.0") {
  const sha = body => createHash("sha256").update(body).digest("hex");
  const list = Buffer.from(JSON.stringify({ version, entry:"assets/main.js", css:[], first:["assets/main.js"],
    files:Object.fromEntries(Object.entries(files).map(([name, body]) => [name, [body.length, sha(body)]])) }));
  const served = { ...files, "bundle.json":list, "bundle.json.sig":signature(list), ...change };
  const asked = [];
  return { version, asked, read:async path => {
    asked.push(path);
    if (served[path] instanceof Error) throw "OFFLINE";
    return served[path] === undefined ? null : new Uint8Array(Buffer.from(served[path]));
  } };
}
const get = (from, more = {}) => takeBundle({ version:from.version, host:"pc", read:from.read, key:KEY, progress() {},
  unsigned: async () => { throw "UNSIGNED"; }, ready: async (bundle, official) => { if (official) keep("pc", bundle); }, ...more });
const FILES = { "assets/main.js":"main", "assets/a.js":"a", "assets/b.js":"b" };

test("the first screen's files open the UI, the rest follow, and the one before it is dropped", async () => {
  const cache = page(), first = desktop(FILES), done = [];
  await get(first, { progress:part => done.push(part), ready:async bundle => {
    assert.deepEqual(first.asked, ["bundle.json", "bundle.json.sig", "assets/main.js"]);
    keep("pc", bundle);
  } });
  assert.deepEqual(done, [1]);
  assert.deepEqual(kept("pc"), { version:"1.0.0", entry:"assets/main.js", css:[] });
  assert.equal(await cache.get(`https://app.example/b/assets/a.js`).clone().text(), "a");
  // The next one asks only for what is not here yet.
  const second = desktop({ ...FILES, "assets/c.js":"c" }, {}, "1.0.1");
  await get(second);
  assert.deepEqual(second.asked, ["bundle.json", "bundle.json.sig", "assets/c.js"]);
  const third = desktop({ "assets/main.js":"main" }, {}, "1.0.2-dev-0a");
  assert.equal(await get(third), "");
  await prune(third.version, "");
  assert.deepEqual([...cache.keys()].map(url => url.split("/b/")[1]).sort(), ["1.0.2-dev-0a.json", "assets/main.js"].sort());
  await drop("pc", third.version);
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
    [{ "assets/a.js":"x" }, "FILE"], [{ "bundle.json":"{}" }, "LIST"], [{ "bundle.json":'{"version":"1.0.1"}' }, "LIST"]]) {
    const cache = page(), from = desktop(FILES, change);
    await assert.rejects(get(from), e => e === why, why);
    if (why === "UNSIGNED") assert.deepEqual([cache.size, from.asked], [0, ["bundle.json", "bundle.json.sig"]]);
  }
  // Not what the list says: broken, not a question of who made it.
  page();
  await assert.rejects(get(desktop(FILES, { "bundle.json.sig":undefined, "assets/a.js":"x" }), { unsigned: async () => {} }), e => e === "FILE");
});

test("an allowed UI lies in its desktop's folder, apart from the official one of that version, and is asked about each time", async () => {
  const cache = page(), at = url => cache.get(`https://app.example/b/${url}`)?.clone().text();
  // The same version and file names, with other content.
  const own = desktop({ ...FILES, "assets/a.js":"own a" }, { "bundle.json.sig":undefined }), official = desktop(FILES);
  let asked = 0, opened;
  const allow = { host:"fork", unsigned: async () => { asked++; }, ready: async (bundle, signed) => { opened = [bundle, signed]; } };
  assert.equal(await get(own, allow), "fork/");
  await get(own, allow);
  assert.deepEqual([asked, own.asked.filter(path => path === "assets/a.js").length], [2, 1]);
  assert.deepEqual(opened, [{ version:"1.0.0", entry:"fork/assets/main.js", css:[] }, false]);
  assert.equal(kept("pc"), null);
  // Another desktop of that version opens its own, never the fork's.
  await get(official, { ...allow, host:"pc", unsigned: () => assert.fail() });
  assert.deepEqual(opened, [{ version:"1.0.0", entry:"assets/main.js", css:[] }, true]);
  assert.deepEqual([await at("assets/a.js"), await at("fork/assets/a.js")], ["a", "own a"]);

  // Its missing files come from the desktop to its own folder.
  let hear;
  Object.defineProperty(globalThis, "navigator", { configurable:true, value:{ serviceWorker:{ addEventListener:(_, f) => { hear = f; }, startMessages() {} } } });
  serveMissing("fork", () => own.version, own.read);
  const miss = path => new Promise(resolve => hear({ data:{ loomMissing:path }, ports:[{ postMessage:resolve }] }));
  cache.delete("https://app.example/b/fork/assets/b.js");
  assert.deepEqual([await miss("fork/assets/b.js"), await miss("assets/c.js")], [true, false]);
  assert.equal(await at("fork/assets/b.js"), "b");

  await prune(own.version, "fork/");
  assert.equal([...cache.keys()].filter(url => url.includes("/b/fork/")).length, 4);
  await prune(official.version, "");
  assert.deepEqual([cache.size, [...cache.keys()].some(url => url.includes("fork"))], [4, false]);
});

test("an unsigned UI built anew as the same version leaves nothing of the one before it", async () => {
  const cache = page(), unsigned = { "bundle.json.sig":undefined }, allow = { unsigned: async () => {} };
  await get(desktop(FILES, unsigned), allow);
  const next = desktop({ "assets/main.js":"main", "assets/a.js":"new a" }, unsigned);
  await get(next, allow);
  assert.deepEqual(next.asked, ["bundle.json", "bundle.json.sig", "assets/a.js"]);
  assert.equal(await cache.get("https://app.example/b/pc/assets/a.js").clone().text(), "new a");
  assert.equal(cache.has("https://app.example/b/pc/assets/b.js"), false);
});

test("a desktop built anew as the same version in the middle of a transfer is read again", async () => {
  page();
  await assert.rejects(get(desktop(FILES, { "assets/b.js":new Error() })), e => e === "OFFLINE");
  await new Promise(resolve => setTimeout(resolve, 20));
  const anew = desktop({ "assets/main.js":"main", "assets/d.js":"d" });
  await assert.rejects(get(anew), e => e === "FILE");
  await get(anew);
  assert.deepEqual(anew.asked, ["assets/b.js", "bundle.json", "bundle.json.sig", "assets/d.js"]);
});

test("a version is safe in an address", () => {
  for (const good of ["0.9.1-alpha", "0.9.1-alpha-dev-0a1b2c3d", "1.0.0+x"]) assert.ok(isVersion(good), good);
  for (const bad of [null, undefined, "", "../x", "1/2", ".5", "1 0", 1]) assert.ok(!isVersion(bad), String(bad));
});

test("the app's update key reads as one and signs nothing here", () => {
  const { pubkey } = JSON.parse(readFileSync("app/tauri.conf.json", "utf8")).plugins.updater;
  const content = Buffer.from("x");
  assert.equal(signed(content, signature(content), KEY), true);
  assert.equal(signed(Buffer.from("y"), signature(content), KEY), false);
  assert.equal(Buffer.from(atob(pubkey).split("\n")[1], "base64").length, 42);
  assert.equal(signed(content, signature(content), pubkey), false);
});
