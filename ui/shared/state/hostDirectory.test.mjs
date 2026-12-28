import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { createRoot, flush, onCleanup } from "solid-js";

const mocks = {
  "../../services/host": "export const activeHost = globalThis.local, otherHosts = () => [globalThis.host]",
  "../../services/host/easyTarget": 'export const targets = () => [{ host:"mac1", runtime:"one" }], setTargetRuntime = () => {}',
  "../../services/host/runtime": `export const runtimeIdentity = async () => globalThis.identity,
    runtimeTargets = async () => globalThis.targets,
    connectRuntime = async (_, id) => globalThis.connected.push(id.id)`,
  "../../services/workspaces": "export const loadLayout = async () => [1,{ workspaces:[] }]",
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith("/state/userActivity.ts") && specifier.startsWith("."))
      return next(specifier + ".ts", context);
    if (context.parentURL?.endsWith("/hostDirectory.ts") && Object.hasOwn(mocks,specifier))
      return next("data:text/javascript," + encodeURIComponent(mocks[specifier]),context);
    return next(specifier,context);
  },
});

test("host metadata is acquired once, retained through brief gaps and released after the last reader", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  globalThis.window = globalThis;
  globalThis.local = { local:true };
  const log = [];
  globalThis.host = {
    watchRecord() { return () => log.push("unsubscribe"); },
    watchStatus() { return () => {}; },
    startHost() { log.push("start"); },
    stopHost() { log.push("stop"); },
  };
  const { directory, observeDirectory } = await import("./hostDirectory.ts");
  assert.deepEqual(log, []);
  const endA = createRoot(dispose => {
    onCleanup(observeDirectory());
    return dispose;
  });
  const endB = observeDirectory();
  flush();
  endB();
  endB();
  t.mock.timers.tick(60001);
  assert.deepEqual(log, ["start"]);
  endA();
  t.mock.timers.tick(59000);
  const endC = observeDirectory();
  t.mock.timers.tick(2000);
  assert.equal(directory().length, 1);
  assert.deepEqual(log, ["start"]);
  endC();
  t.mock.timers.tick(60000);
  flush();
  assert.equal(directory().length, 0);
  assert.deepEqual(log, ["start","unsubscribe","stop"]);
});

test("a visit links to the desktop once it is signed in, and lets go of it after", async () => {
  const { visit } = await import("./hostDirectory.ts");
  const log = [];
  let hear;
  Object.assign(globalThis.host, {
    startHost() { log.push("start"); }, stopHost() { log.push("stop"); },
    watchStatus(f) { hear = f; f({ link:"connecting", principal:{ kind:"anonymous" } }); return () => log.push("off"); },
  });
  const work = async () => { log.push("work"); return 1; };
  const made = visit(globalThis.host, work);
  hear({ link:"outdated", principal:{ kind:"anonymous" } });
  await Promise.resolve();
  assert.deepEqual(log, ["start"], "a desktop of another version is signed in to first");
  hear({ link:"outdated", principal:{ kind:"device" } });
  assert.equal(await made, 1);
  assert.deepEqual(log, ["start", "off", "work", "stop"]);
  const failed = visit(globalThis.host, work);
  hear({ link:"offline", principal:{ kind:"anonymous" } });
  await assert.rejects(failed, why => why === "OFFLINE");
  assert.equal(log.at(-1), "stop");
});

test("a desktop that updates is waited for until it says another version, or for five minutes", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const { renewed } = await import("./hostDirectory.ts");
  let hear, now = { link:"open", version:"1" }, watched = 0, back = 0;
  Object.assign(globalThis.host, { currentStatus:() => now, watchStatus(f) { watched++; hear = next => f(now = next); f(now); return () => watched--; } });
  const wait = async () => { renewed(globalThis.host).then(() => back++); await Promise.resolve(); };
  await wait();
  hear({ link:"offline", version:"1" });
  hear({ link:"connecting", version:"1" });
  await Promise.resolve();
  assert.deepEqual([back, watched], [0, 1]);
  hear({ link:"outdated", version:"2" });
  await Promise.resolve();
  assert.deepEqual([back, watched], [1, 0]);
  await wait();
  t.mock.timers.tick(300_000);
  await Promise.resolve();
  assert.deepEqual([back, watched], [2, 0]);
});

test("a worker connects only to its chosen, manageable host and shares the directory connection", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const { followExecutions, observeDirectory, directory } = await import("./hostDirectory.ts");
  const open = { link:"open" };
  const watchers = new Set();
  let refresh, ended, manages = false, stopped = 0;
  const watchStatus = fn => { watchers.add(fn); fn(open); return () => watchers.delete(fn); };
  Object.assign(globalThis.local, {
    currentStatus: () => open, canNow: () => true, watchStatus, watchRecord(_, fn) { refresh = fn; },
    async listen(event, fn) { if (event === "runtime-link-ended") ended = fn; return () => {}; },
  });
  Object.assign(globalThis.host, {
    id:"mac1", viaEasy:true, currentStatus: () => open, watchStatus,
    can: () => false, canNow: () => manages, startHost() {}, stopHost() { stopped++; },
  });
  globalThis.targets = ["one", "two"];
  globalThis.identity = { id:"two", platform:"macos" };
  globalThis.connected = [];
  followExecutions();
  await refresh();
  manages = true;
  for (const wake of watchers) wake(open);
  await Promise.resolve();
  assert.deepEqual(globalThis.connected, []);
  globalThis.identity.id = "one";
  for (const wake of watchers) wake(open);
  await Promise.resolve();
  assert.deepEqual(globalThis.connected, ["one"]);
  await Promise.resolve();
  assert.equal(stopped, 1, "release the page connection after signaling");
  assert.equal(watchers.size, 0);
  globalThis.targets = [];
  await refresh();
  ended("two");
  t.mock.timers.tick(5000);
  assert.equal(globalThis.connected.length, 1);
  globalThis.targets = ["one"];
  const release = observeDirectory();
  flush();
  ended("one");
  t.mock.timers.tick(5000);
  for (let i = 0; i < 5; ++i) await Promise.resolve();
  flush();
  assert.equal(directory()[0].runtime()?.id, "one");
  assert.deepEqual(globalThis.connected, ["one","one"]);
  globalThis.targets = [];
  await refresh();
  assert.equal(stopped, 1, "the directory is still subscribed");
  release();
  t.mock.timers.tick(60000);
  flush();
  assert.equal(stopped, 2);
});

test("only trusted input reports activity once to each directly connected host", async t => {
  const { startUserActivity } = await import("./userActivity.ts");
  const listeners = new Map(), calls = [];
  const original = globalThis.window;
  globalThis.window = {
    addEventListener(name, handler) { listeners.set(name, handler); },
    removeEventListener(name, handler) { if (listeners.get(name) === handler) listeners.delete(name); }
  };
  globalThis.document = { hidden:false };
  t.after(() => { globalThis.window = original; delete globalThis.document; });
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  let online = false;
  for (const [host, id] of [[globalThis.local,"local"], [globalThis.host,"other"]]) {
    Object.assign(host, {
      id, currentStatus: () => ({link: id === "local" || online ? "open" : "offline"}),
      canNow: scope => scope === "view" && (id === "local" || online),
      async call(name, args) { calls.push([id,name,args]); },
      startHost() { assert.fail("input must not start a connection"); },
    });
  }
  const stop = startUserActivity();
  assert.equal(listeners.has("focus"), false);
  listeners.get("keydown")({isTrusted:false});
  assert.deepEqual(calls, []);
  const input = {isTrusted:true};
  listeners.get("pointerdown")(input);
  online = true;
  listeners.get("touchstart")(input);
  listeners.get("wheel")(input);
  assert.deepEqual(calls, [["local","user_activity",undefined],["other","user_activity",undefined]]);
  clock += 10_000;
  document.hidden = true;
  listeners.get("keydown")(input);
  assert.equal(calls.length, 2);
  document.hidden = false;
  listeners.get("beforeinput")(input);
  assert.equal(calls.length, 4);
  stop();
  assert.equal(listeners.size, 0);
});
