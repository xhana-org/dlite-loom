import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setTimeout as pause } from "node:timers/promises";

// The webgate's own code, on a page that writes down what it shows and a link that answers as told.
const PAGE = `const { seen } = globalThis;
export const say = words => { seen.words = words; seen.up = true; seen.press = {}; };
export const button = (label, press) => { seen.press[label] = press; };
export const devices = (go, unfold) => { Object.assign(seen, { go, unfold }); return rows => { seen.devices = rows; }; };
export const lower = () => { if (seen.mounted) seen.up = false; };
export const askLink = take => { seen.take = take; }, scan = askLink, guide = () => { seen.guide = true; }, ask = async () => "";
export const mount = async ({ version }) => { if (globalThis.gone) throw "gone"; seen.mounted = version; };`;
const mock = code => ({ shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(code) });
registerHooks({ resolve(specifier, context, next) {
  const from = context.parentURL ?? "";
  // Each webgate has a page of its own.
  if (from.includes("/webgate.ts") && specifier === "./page") return mock(PAGE + "//" + from);
  if (specifier.endsWith("/easy")) return mock("export const openEasy = target => globalThis.reach(target.host), askEasy = (target, there) => globalThis.there(target.host, there), listenEasy = async () => () => {}");
  return next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? specifier + ".ts" : specifier, context);
} });

const { selectedTarget } = await import("../services/host/easyTarget.ts");

const A = "a".repeat(64), B = "b".repeat(64);
const storage = (entries = {}) => {
  const items = new Map(Object.entries(entries));
  return { getItem:k => items.get(k) ?? null, setItem:(k, v) => void items.set(k, v) };
};
const paired = kept => storage({
  "loom.targets":JSON.stringify([B, A].map(host => ({ host, relays:["wss://r"], secret:"0", ticket:null }))),
  "loom.uiBundles":JSON.stringify(kept), [`loom.hostName.${A}`]:"집",
});
let visits = 0;
/** Opens the site on a phone paired with B, which it reaches first, and A. */
async function visit({ kept = {}, reach, gone = false, there = null, session = storage(), local = paired(kept), hash = "", cookies = {}, app = false, finger = false }) {
  const seen = { up:false, mounted:null, press:{}, reloads:0 };
  Object.assign(globalThis, { seen, reach, gone, there, __LOOM_UPDATE_KEY__:"" });
  globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, caches:{} });
  globalThis.caches = { open:async () => ({ match:async () => undefined, keys:async () => [], delete:async () => true }) };
  globalThis.document = Object.assign(new EventTarget(), { visibilityState:"visible", documentElement:{ dataset:{} } });
  Object.defineProperty(document, "cookie", {
    get:() => Object.entries(cookies).map(pair => pair.join("=")).join("; "),
    set(text) {
      const [, name, value, age] = text.match(/^([^=]+)=([^;]*);.*Max-Age=(\d+)$/);
      if (age === "0") delete cookies[name]; else cookies[name] = value;
    },
  });
  globalThis.matchMedia = query => ({ matches:query.includes("standalone") ? app : finger });
  globalThis.history = { state:null, replaceState() { location.hash = ""; } };
  globalThis.location = { href:"https://app.example/", pathname:"/", search:"", hash, reload() { seen.reloads++; } };
  globalThis.sessionStorage = session;
  globalThis.localStorage = local;
  const serviceWorker = Object.assign(new EventTarget(), { controller:{}, register:async () => {}, startMessages() {} });
  Object.defineProperty(globalThis, "navigator", { configurable:true, value:{ serviceWorker, userAgent:"" } });
  delete globalThis.loomWebgate;
  await import(`./webgate.ts?${visits++}`);
  await pause(20);
  return seen;
}
const off = async () => { throw "NO_ANSWER"; };
const bundle = { version:"1.0.0", entry:"m.js", css:[] };
const selected = () => sessionStorage.getItem("loom.selected");
const stop = () => globalThis.loomWebgate.link.stop();

/** The desktops shown, each with the state it is given. */
const shown = ({ devices }) => devices.map(({ name, state }) => [name, state]);
const lights = ({ devices }) => devices.map(({ state }) => state);
const goHome = seen => seen.go[0]();
const wire = () => ({ send() {}, close() {}, onmessage() {}, onclose() {} });

test("with the desktop off and no UI kept, the other desktops are there to go to", async () => {
  const seen = await visit({ reach:off });
  assert.match(seen.words, /응답하지 않아요/);
  assert.deepEqual(shown(seen), [["bbbbbbbbbb", "off"], ["집", "none"]]);
  goHome(seen);
  assert.deepEqual([selected(), seen.reloads], [A, 1]);
  // A new window starts there too.
  sessionStorage = storage();
  assert.equal(selectedTarget(false).host, A);
  stop();
});

test("they are there while it is still connecting, and stay as they are when it tries again", async () => {
  let fail;
  const seen = await visit({ reach:() => new Promise((_, reject) => { fail = reject; }) });
  assert.deepEqual([seen.words, seen.press, shown(seen)], ["", {}, [["bbbbbbbbbb", "wait"], ["집", "none"]]]);
  fail("NO_ANSWER");
  await pause(10);
  const { press, devices } = seen;
  await pause(600);
  assert.deepEqual([seen.press, seen.devices], [press, devices]);
  stop();
});

test("the UI kept from the last visit opens with the desktop off, with the choice over it until it connects", async () => {
  let reach = off;
  const seen = await visit({ kept:{ [B]:bundle }, reach:() => reach() });
  assert.equal(seen.mounted, "1.0.0");
  // The UI has the link from here on; the choice is the webgate's all the same.
  globalThis.loomWebgate.link.start({ trying() {}, opened() {}, ended() {} });
  await pause(600);
  assert.deepEqual([seen.up, Object.keys(seen.press), seen.devices.length], [true, ["다시 시도", "QR 촬영"], 2]);
  const link = wire();
  reach = async () => link;
  seen.press["다시 시도"]();
  await pause(10);
  link.onmessage('{"t":"challenge","nonce":"n","version":"1.0.0"}');
  assert.deepEqual([seen.up, seen.reloads, lights(seen)[0]], [false, 0, "on"]);
  stop();
});

test("a UI that saves before it leaves does so, and one that cannot does not hold the user", async () => {
  for (const leave of [async go => go(), async () => { throw "UNSAVED"; }]) {
    const seen = await visit({ kept:{ [B]:bundle }, reach:off });
    let asked = 0;
    globalThis.loomWebgate.leave = go => { asked++; return leave(go); };
    await pause(600);
    goHome(seen);
    await pause(10);
    assert.deepEqual([asked, selected(), seen.reloads], [1, A, 1]);
    stop();
  }
});

test("a kept UI whose files the browser dropped is forgotten, and the page starts over without it", async () => {
  const seen = await visit({ kept:{ [B]:bundle }, reach:off, gone:true });
  assert.deepEqual([seen.reloads, localStorage.getItem("loom.uiBundles")], [1, "{}"]);
  stop();
});

test("a desktop that gives no UI is told of as just that", async () => {
  const link = wire();
  const seen = await visit({ reach:async () => { setTimeout(() => link.onmessage('{"t":"challenge","nonce":"n"}')); return link; } });
  assert.equal(seen.words, "데스크톱에서 화면을 받지 못했어요.");
  assert.deepEqual([Object.keys(seen.press), lights(seen)[0]], [["다시 시도", "QR 촬영"], "on"]);
  stop();
});

test("a UI of another version is covered when the desktop does not give its own, and saves before it starts over", async () => {
  const link = wire();
  const seen = await visit({ kept:{ [B]:bundle }, reach:async () => { setTimeout(() => link.onmessage('{"t":"challenge","nonce":"n"}')); return link; } });
  assert.deepEqual([seen.mounted, seen.up, seen.words, Object.keys(seen.press)],
    ["1.0.0", true, "데스크톱에서 화면을 받지 못했어요.", ["다시 시도", "QR 촬영"]]);
  let left = 0;
  globalThis.loomWebgate.leave = async go => { left++; go(); };
  seen.press["다시 시도"]();
  await pause(10);
  assert.deepEqual([left, seen.reloads], [1, 1]);
  stop();
});

test("the UI comes out from under the page at once when the desktop was reached first", async () => {
  const link = wire();
  const seen = await visit({ kept:{ [B]:bundle }, reach:async () => { setTimeout(() => link.onmessage('{"t":"challenge","nonce":"n","version":"1.0.0"}')); return link; } });
  assert.deepEqual([seen.mounted, seen.up], ["1.0.0", false]);
  stop();
});

test("the others are asked when they are shown, and the one just left stays as it was known", async () => {
  const session = storage(), link = wire(), asked = [];
  let answer;
  const there = host => { asked.push(host); return new Promise((resolve, reject) => { answer = { resolve, reject }; }); };
  let seen = await visit({ there, session, reach:async () => { setTimeout(() => link.onmessage('{"t":"challenge","nonce":"n","version":"1.0.0"}')); return link; } });
  assert.deepEqual([asked, lights(seen)], [[], ["on", "none"]]);
  seen.unfold();
  await pause(5);
  assert.deepEqual([asked, lights(seen)], [[A], ["on", "wait"]]);
  answer.reject("NO_ANSWER");
  await pause(5);
  assert.deepEqual(lights(seen), ["on", "off"]);
  stop();
  goHome(seen);
  // The page of the one gone to: nothing is asked, and what was known is shown.
  seen = await visit({ there, session, reach:() => new Promise(() => {}) });
  assert.deepEqual([asked.length, seen.devices.length, lights(seen)], [1, 2, ["off", "on"]]);
  stop();
});

test("an earlier try that runs out does not cover the UI the later one reached the desktop for", async () => {
  const tries = [], link = wire();
  const seen = await visit({ kept:{ [B]:bundle }, reach:() => new Promise((open, fail) => tries.push({ open, fail })) });
  window.dispatchEvent(new Event("online"));
  await pause(10);
  tries[1].open(link);
  await pause(10);
  link.onmessage('{"t":"challenge","nonce":"n","version":"1.0.0"}');
  tries[0].fail("NO_ANSWER");
  await pause(10);
  assert.deepEqual([seen.up, lights(seen)[0]], [false, "on"]);
  stop();
});

const C = "c".repeat(64), QR = `#h=${C}&t=aa&r=wss%3A%2F%2Fr&n=${encodeURIComponent("집 PC")}`;
const waits = () => new Promise(() => {});
const inCookie = () => ({ "loom-link":encodeURIComponent(QR) });
const PHONE = { finger:true, reach:waits }, APP = { ...PHONE, app:true };

test("a phone's browser gets the guide whatever it knows, and nothing is registered or tried there", async () => {
  for (const local of [storage(), paired({})]) for (const hash of ["", QR]) {
    const cookies = {}, before = local.getItem("loom.targets");
    const seen = await visit({ ...PHONE, hash, cookies, local });
    assert.deepEqual([seen.guide, seen.up, local.getItem("loom.targets"), cookies], [true, false, before, hash ? inCookie() : {}]);
  }
});

test("a link in hand comes first, opened or handed over, with desktops registered or none, and is taken once", async () => {
  for (const known of [0, 2]) for (const given of [{ hash:QR }, { cookies:inCookie() }, { hash:QR, cookies:{ "loom-link":"%23h%3Dold" } }]) {
    const cookies = { ...given.cookies };
    const seen = await visit({ ...APP, ...given, cookies, local:known ? paired({}) : storage() });
    assert.equal(seen.guide, undefined);
    assert.deepEqual([shown(seen)[0], seen.devices.length, cookies, location.hash], [["집 PC", "wait"], known + 1, {}, ""]);
    assert.deepEqual([selectedTarget(false).host, selectedTarget(false).ticket], [C, "aa"]);
    stop();
  }
});

test("a registered desktop is connected to, and a link that is none does not stand in its way", async () => {
  for (const given of [{}, { hash:"#h=x" }, { cookies:{ "loom-link":"%23h%3Dx" } }]) {
    const seen = await visit({ ...APP, ...given });
    assert.deepEqual([seen.guide, seen.take, shown(seen)[0]], [undefined, undefined, ["bbbbbbbbbb", "wait"]]);
    stop();
  }
});

test("with nothing it asks for a desktop, and starts over with the link it gets", async () => {
  const seen = await visit({ ...APP, local:storage() });
  assert.equal(seen.guide, undefined);
  assert.equal(seen.take("https://example.com/"), false);
  assert.deepEqual([seen.take("https://app.example/" + QR), seen.reloads, selectedTarget(false).host], [true, 1, C]);
});

test("with the only desktop off, another is added by its QR, and a UI under the page saves first", async () => {
  for (const kept of [{}, { [B]:bundle }]) {
    const local = paired(kept);
    local.setItem("loom.targets", JSON.stringify([{ host:B, relays:["wss://r"], secret:"0", ticket:null }]));
    const seen = await visit({ ...APP, local, reach:off });
    let left = 0;
    if (kept[B]) globalThis.loomWebgate.leave = async go => { left++; go(); };
    seen.press["QR 촬영"]();
    assert.deepEqual([seen.take("https://example.com/"), seen.reloads], [false, 0]);
    assert.deepEqual([seen.take("https://app.example/" + QR), seen.reloads, left], [true, 1, kept[B] ? 1 : 0]);
    assert.deepEqual([selectedTarget(false).host, selectedTarget(false).ticket], [C, "aa"]);
    stop();
  }
});

test("a computer's browser goes on like the app", async () => {
  let seen = await visit({ reach:waits, hash:QR, local:storage() });
  assert.deepEqual([seen.guide, shown(seen)], [undefined, [["집 PC", "wait"]]]);
  stop();
  seen = await visit({ reach:waits, local:storage() });
  assert.deepEqual([seen.guide, typeof seen.take], [undefined, "function"]);
});

test("a ticket that is over leaves adding a desktop and one line why", async () => {
  const seen = await visit({ ...APP, cookies:inCookie(), local:storage(), reach:async () => { throw "DENIED"; } });
  assert.match(seen.words, /새 QR/);
  assert.deepEqual([typeof seen.take, selectedTarget(false).ticket], ["function", null]);
  stop();
});

test("a link opened while the page is up starts it over", async () => {
  const seen = await visit(APP);
  location.hash = "#top";
  window.dispatchEvent(new Event("hashchange"));
  assert.equal(seen.reloads, 0);
  location.hash = QR;
  window.dispatchEvent(new Event("hashchange"));
  await pause(5);
  assert.equal(seen.reloads, 1);
  stop();
});
