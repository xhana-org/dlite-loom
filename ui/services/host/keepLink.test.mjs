import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";
import { keepLink } from "./keepLink.ts";

registerHooks({ resolve: (specifier, context, next) => context.parentURL?.endsWith("/keepLink.ts?desktop") && specifier === "../native.ts"
  ? { shortCircuit:true, url:"data:text/javascript,export const desktop = true" } : next(specifier, context) });

/** A page, and a desktop that is `there` or not. */
function setup(t, check, keep = keepLink, listen) {
  t.mock.timers.enable({ apis:["setTimeout", "Date"] });
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = Object.assign(new EventTarget(), { visibilityState:"visible" });
  const seen = [], wires = [];
  const at = { there:true, tries:0 };
  const user = { trying: () => seen.push("trying"), opened: () => seen.push("opened"), ended: why => seen.push(why) };
  const link = keep(async failed => {
    at.tries++;
    at.failed = failed;
    if (!at.there) throw "NO_ANSWER";
    const wire = { closed:0, send() {}, close(code = 1000) { this.closed++; this.onclose(code); }, onclose() {} };
    wires.push(wire);
    return wire;
  }, check, undefined, listen);
  const pass = async (ms, times = 1) => { for (let i = 0; i < times; i++) { t.mock.timers.tick(ms); await setImmediate(); } };
  const show = async state => { document.visibilityState = state; document.dispatchEvent(new Event("visibilitychange")); await setImmediate(); };
  return { link, user, seen, wires, at, pass, show };
}

test("a desktop that is away is looked for without end, seldom while nobody looks, and at once when they do", async t => {
  const { link, user, seen, at, pass, show } = setup(t);
  at.there = false;
  link.start(user);
  await pass(10_000, 60);
  assert.ok(at.tries > 50, `${at.tries} tries`);
  assert.equal(at.failed, at.tries - 1);
  await show("hidden");
  await pass(10_000, 8);
  const before = at.tries;
  await pass(10_000, 12);
  assert.ok(at.tries - before <= 1);
  at.there = true;
  await show("visible");
  assert.deepEqual([seen.at(-1), at.failed], ["opened", 0]);
  link.stop();
});

test("a desktop that is away is listened for and seldom tried, and is connected to once it says it is up", async t => {
  const ears = [];
  const open = () => ears.filter(e => !e.closed).length;
  const { link, user, seen, at, pass } = setup(t, undefined, keepLink, async up => { const ear = { up, closed:false }; ears.push(ear); return () => { ear.closed = true; }; });
  at.there = false;
  link.start(user);
  await pass(1000, 120);
  const before = at.tries;
  await pass(1000, 120);
  assert.ok(at.tries - before <= 2, `${at.tries - before} tries`);
  assert.equal(open(), 1);
  at.there = true;
  const { up } = ears.at(-1), tries = at.tries;
  // Each relay brings the word.
  up(); up();
  await pass(0);
  assert.deepEqual([seen.at(-1), at.tries, open()], ["opened", tries + 1, 0]);
  link.stop();
});

test("the desktop's window looks as often from the tray", async t => {
  const { link, user, at, pass, show } = setup(t, undefined, (await import("./keepLink.ts?desktop")).keepLink);
  at.there = false;
  link.start(user);
  await show("hidden");
  await pass(10_000, 60);
  assert.ok(at.tries > 50, `${at.tries} tries`);
  link.stop();
});

test("a connection another window took, or one refused, waits for the user", async t => {
  const { link, user, seen, wires, at, pass, show } = setup(t);
  link.start(user);
  await pass(0);
  wires[0].close(4010);
  await show("visible");
  window.dispatchEvent(new Event("online"));
  await pass(60_000);
  assert.deepEqual([seen.at(-1), at.tries], [4010, 1]);
  link.retry();
  await pass(0);
  assert.equal(at.tries, 2);
  wires[1].close(1006);
  await pass(1000);
  assert.equal(at.tries, 3);
  link.stop();
});

test("a page back in front has its open link checked, and leaves a try that began before", async t => {
  let checks = 0;
  const { link, user, wires, at, pass, show } = setup(t, () => checks++);
  link.start(user);
  await show("visible");
  await pass(0);
  // The first try was left for a new one, and what it opened was closed.
  assert.deepEqual([at.tries, wires.filter(w => w.closed).length], [2, 1]);
  await show("visible");
  assert.deepEqual([checks, at.tries], [1, 2]);
  link.stop();
  await pass(60_000);
  assert.equal(at.tries, 2);
});

test("whoever takes the link over hears where it stands", async t => {
  const { link, user, wires, pass } = setup(t);
  const late = () => { const heard = []; link.start({ trying: () => heard.push("trying"), opened: wire => heard.push(wire), ended: why => heard.push(why) }); return heard; };
  link.start(user);
  assert.deepEqual(late(), ["trying"]);
  await pass(0);
  assert.deepEqual(late(), [wires[0]]);
  wires[0].close(1006);
  assert.deepEqual(late(), [1006]);
  link.stop();
});

test("a try that a later one took the place of says nothing when it fails", async t => {
  const missed = [], tries = [];
  setup(t);
  const link = keepLink(() => new Promise((open, fail) => tries.push({ open, fail })), undefined, why => missed.push(why));
  link.start({ trying() {}, opened() {}, ended() {} });
  window.dispatchEvent(new Event("online"));
  tries[1].open({ send() {}, close() {}, onclose() {} });
  await setImmediate();
  tries[0].fail("NO_ANSWER");
  await setImmediate();
  assert.deepEqual([tries.length, missed], [2, []]);
  link.retry();
  tries[2].fail("NO_ROUTE");
  await setImmediate();
  assert.deepEqual(missed, ["NO_ROUTE"]);
  link.stop();
});

test("while hidden, no word from the desktop is a plain drop, and what the desktop said is still told", async t => {
  const { pass, show } = setup(t);
  const missed = [], ended = [];
  let why = "NO_ANSWER";
  const link = keepLink(async () => { throw why; }, undefined, why => missed.push(why));
  await show("hidden");
  link.start({ trying() {}, opened() {}, ended: why => ended.push(why) });
  await pass(0);
  assert.deepEqual([missed, ended], [[], [1006]]);
  why = "OUTDATED";
  await pass(500);
  assert.deepEqual([missed, ended], [["OUTDATED"], [1006, "OUTDATED"]]);
  why = "NO_ANSWER";
  await show("visible");
  assert.deepEqual([missed.at(-1), ended.at(-1)], ["NO_ANSWER", "NO_ANSWER"]);
  link.stop();
});
