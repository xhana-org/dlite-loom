import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const mock = code => ({ shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(code) });
registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.endsWith("/presence.ts")) {
    if (specifier === "./easy") return mock("export const askEasy = (target, there) => globalThis.answer(target.host, there)");
    if (specifier === "./easyTarget") return mock('export const targets = () => ["a", "b"].map(host => ({ host }))');
    return next(specifier + ".ts", context);
  }
  return next(specifier, context);
} });
const { createPresence } = await import("./presence.ts");

function setup(t) {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const items = new Map();
  globalThis.sessionStorage = { getItem:k => items.get(k) ?? null, setItem:(k, v) => items.set(k, v) };
  const asked = [], answers = {};
  globalThis.answer = (host, there) => { asked.push(host); return new Promise((done, reject) => { answers[host] = { resolve(version) { there(version); done(); }, reject }; }); };
  const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(setImmediate); };
  /** The app's page: a new one after a change of desktop. */
  const open = () => { const seen = []; const presence = createPresence(); presence.watch(all => seen.push(all)); return { presence, seen, light:host => seen.at(-1)[host]?.light }; };
  return { asked, answers, settle, open, items };
}

test("each desktop is asked once: yellow until it is heard of, then what it said", async t => {
  const { asked, answers, settle, open } = setup(t);
  const { presence, seen, light } = open();
  assert.deepEqual(seen, [{}]);
  presence.ask(["a", "b"]);
  await settle();
  assert.deepEqual([asked, light("a"), light("b")], [["a", "b"], "wait", "wait"]);
  answers.a.resolve("0.9.1");
  answers.b.reject("NO_ANSWER");
  await settle();
  assert.deepEqual(seen.at(-1), { a:{ light:"on", version:"0.9.1" }, b:{ light:"off", version:null } });
  answers.b.resolve("0.9.0");
  assert.deepEqual(seen.at(-1).b, { light:"on", version:"0.9.0" }, "it was only late");
});

test("what is known stays while it is asked again, over a change of desktop too, and goes with the app", async t => {
  const { answers, settle, open, items } = setup(t);
  open().presence.learn("a", "on", "0.9.1");
  let page = open();
  assert.equal(page.light("a"), "on");
  page.presence.ask(["a"]);
  await settle();
  assert.equal(page.light("a"), "on");
  answers.a.reject("NO_ANSWER");
  await settle();
  assert.deepEqual(page.seen.map(all => all.a.light), ["on", "on", "off"]);
  page.presence.ask(["a"]);
  await settle();
  assert.equal(page.light("a"), "off");
  answers.a.resolve("0.9.2");
  await settle();
  assert.deepEqual(page.seen.at(-1).a, { light:"on", version:"0.9.2" });
  items.clear();
  assert.deepEqual(open().seen, [{}]);
});

test("a question asked again is answered by the last: the one before runs out unheard", async t => {
  const { answers, settle, open } = setup(t);
  const { presence, light } = open();
  presence.ask(["a"]);
  await settle();
  const first = answers.a;
  presence.ask(["a"]);
  await settle();
  answers.a.resolve("0.9.1");
  first.reject("NO_ANSWER");
  await settle();
  assert.equal(light("a"), "on");
});

test("a device that cannot ask says nothing of the desktop", async t => {
  const { answers, settle, open } = setup(t);
  const { presence, light } = open();
  presence.ask(["a"]);
  await settle();
  answers.a.reject("NO_RELAY");
  await settle();
  assert.equal(light("a"), "none");
  // A try to connect tells as much as a question does: this one was answered.
  presence.failed("a", "NO_ROUTE");
  assert.equal(light("a"), "on");
  presence.failed("a", "FAILED");
  assert.equal(light("a"), "on");
});

test("the page's own host says its version on its first message", async t => {
  const { settle, open } = setup(t);
  const { presence, seen, light } = open();
  globalThis.location = { protocol:"http:", host:"localhost" };
  let socket;
  globalThis.WebSocket = class { constructor() { socket = this; } close() { this.closed = true; } };
  presence.ask(["origin"]);
  await settle();
  socket.onopen();
  await settle();
  socket.onmessage({ data:'{"t":"challenge","nonce":"n","version":"0.9.1"}' });
  await settle();
  assert.deepEqual([seen.at(-1).origin, socket.closed], [{ light:"on", version:"0.9.1" }, true]);
  presence.ask(["origin"]);
  await settle();
  t.mock.timers.tick(3000);
  await settle();
  assert.equal(light("origin"), "off");
});
