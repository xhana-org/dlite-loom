import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { flush } from "solid-js";

const mocks = {
  "../../services/host": "export const otherHosts = () => [globalThis.host]",
  "../../services/workspaces": "export const loadLayout = async () => [1,{ workspaces:[] }]",
  "./sessionIndex": "export const createSessionIndex = () => ({ sync() {} })",
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith("/hostDirectory.ts") && Object.hasOwn(mocks,specifier))
      return next("data:text/javascript," + encodeURIComponent(mocks[specifier]),context);
    return next(specifier,context);
  },
});

test("host metadata is acquired once, retained through brief gaps and released after the last reader", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  globalThis.window = globalThis;
  const log = [];
  globalThis.host = {
    watchRecord() { return () => log.push("unsubscribe"); },
    watchStatus() { return () => {}; },
    startHost() { log.push("start"); },
    stopHost() { log.push("stop"); },
  };
  const { directory, observeDirectory } = await import("./hostDirectory.ts");
  assert.deepEqual(log, []);
  const endA = observeDirectory(), endB = observeDirectory();
  flush();
  endA();
  endA();
  t.mock.timers.tick(60001);
  assert.deepEqual(log, ["start"]);
  endB();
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
