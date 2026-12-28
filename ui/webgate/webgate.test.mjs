import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setTimeout as pause } from "node:timers/promises";

// The webgate's own code, on a page that writes down what it shows and a link that answers as told.
const PAGE = `const { seen } = globalThis;
export const say = words => { seen.words = words; seen.up = true; seen.press = {}; };
export const button = (label, press) => { seen.press[label] = press; };
export const devices = (all, unfold) => { Object.assign(seen, { devices:all, unfold }); return lights => { seen.lights = lights; }; };
export const lower = () => { if (seen.mounted) seen.up = false; };
export const linkField = () => {}, ask = async () => "";
export const mount = async ({ version }) => { if (globalThis.gone) throw "gone"; seen.mounted = version; };`;
const mock = code => ({ shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(code) });
registerHooks({ resolve(specifier, context, next) {
  const from = context.parentURL ?? "";
  // Each webgate has a page of its own.
  if (from.includes("/webgate.ts") && specifier === "./page") return mock(PAGE + "//" + from);
  if (specifier.endsWith("/easy")) return mock("export const openEasy = target => globalThis.reach(target.host), askEasy = (target, there) => globalThis.there(target.host, there)");
  return next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? specifier + ".ts" : specifier, context);
} });

const { selectedTarget } = await import("../services/host/easyTarget.ts");

const A = "a".repeat(64), B = "b".repeat(64);
const storage = (entries = {}) => {
  const items = new Map(Object.entries(entries));
  return { getItem:k => items.get(k) ?? null, setItem:(k, v) => void items.set(k, v) };
};
let visits = 0;
/** Opens the site on a phone paired with B, which it reaches first, and A. */
async function visit({ kept = {}, reach, gone = false, there = null, session = storage() }) {
  const seen = { up:false, mounted:null, press:{}, reloads:0 };
  Object.assign(globalThis, { seen, reach, gone, there, __LOOM_UPDATE_KEY__:"" });
  globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, caches:{} });
  globalThis.caches = { open:async () => ({ match:async () => undefined, keys:async () => [], delete:async () => true }) };
  globalThis.document = Object.assign(new EventTarget(), { visibilityState:"visible", documentElement:{ dataset:{} } });
  globalThis.location = { href:"https://app.example/", pathname:"/", search:"", hash:"", reload() { seen.reloads++; } };
  globalThis.sessionStorage = session;
  globalThis.localStorage = storage({
    "loom.targets":JSON.stringify([B, A].map(host => ({ host, relays:["wss://r"], secret:"0", ticket:null }))),
    "loom.uiBundles":JSON.stringify(kept), [`loom.hostName.${A}`]:"집",
  });
  const serviceWorker = Object.assign(new EventTarget(), { controller:{}, register:async () => {}, startMessages() {} });
  Object.defineProperty(globalThis, "navigator", { configurable:true, value:{ serviceWorker } });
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
const shown = ({ devices, lights }) => devices.map(({ name }, i) => [name, lights[i]]);
const goHome = seen => seen.devices[1].go();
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
  const { press, devices, lights } = seen;
  await pause(600);
  assert.deepEqual([seen.press, seen.devices, seen.lights], [press, devices, lights]);
  stop();
});

test("the UI kept from the last visit opens with the desktop off, with the choice over it until it connects", async () => {
  let reach = off;
  const seen = await visit({ kept:{ [B]:bundle }, reach:() => reach() });
  assert.equal(seen.mounted, "1.0.0");
  // The UI has the link from here on; the choice is the webgate's all the same.
  globalThis.loomWebgate.link.start({ trying() {}, opened() {}, ended() {} });
  await pause(600);
  assert.deepEqual([seen.up, Object.keys(seen.press), seen.devices.length], [true, ["다시 시도"], 2]);
  const link = wire();
  reach = async () => link;
  seen.press["다시 시도"]();
  await pause(10);
  link.onmessage('{"t":"challenge","nonce":"n","version":"1.0.0"}');
  assert.deepEqual([seen.up, seen.reloads, seen.lights[0]], [false, 0, "on"]);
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
  assert.deepEqual([Object.keys(seen.press), seen.lights[0]], [["다시 시도"], "on"]);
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
  assert.deepEqual([asked, seen.lights], [[], ["on", "none"]]);
  seen.unfold();
  await pause(5);
  assert.deepEqual([asked, seen.lights], [[A], ["on", "wait"]]);
  answer.reject("NO_ANSWER");
  await pause(5);
  assert.deepEqual(seen.lights, ["on", "off"]);
  stop();
  goHome(seen);
  // The page of the one gone to: nothing is asked, and what was known is shown.
  seen = await visit({ there, session, reach:() => new Promise(() => {}) });
  assert.deepEqual([asked.length, seen.devices.length, seen.lights], [1, 2, ["off", "on"]]);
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
  assert.deepEqual([seen.up, seen.lights[0]], [false, "on"]);
  stop();
});
