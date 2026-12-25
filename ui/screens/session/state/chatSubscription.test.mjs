import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";

const mocks = {
  "../../../services/agents": "export const {followAgent, unfollowAgent, onChatChanged} = globalThis.mockHost",
  "../../../services/host": "export const {watchStatus} = globalThis.mockHost",
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith("/chatSubscription.ts")) {
      if (specifier === "./hostHolds") return next("./hostHolds.ts",context);
      if (Object.hasOwn(mocks,specifier)) return next("data:text/javascript," + encodeURIComponent(mocks[specifier]), context);
    }
    return next(specifier,context);
  },
});

test("subscribe before first read, refresh after reconnect and release only after the last reader", async () => {
  const log = [], replies = [];
  let wake, link;
  globalThis.mockHost = {
    watchStatus(fn) { link = fn; fn({link:"open"}); },
    onChatChanged(fn) { wake = fn; },
    followAgent(tab) { log.push("follow " + tab); return new Promise(resolve => replies.push(resolve)); },
    async unfollowAgent(tab) { log.push("release " + tab); },
  };
  const { observeChat } = await import("./chatSubscription.ts");
  const reader = name => ({ refresh: () => log.push(name), failed: code => log.push(code) });
  const a = observeChat("t1", reader("a"));
  wake("t1");
  assert.deepEqual(log, ["follow t1"]);
  replies.shift()();
  await setImmediate();
  const b = observeChat("t1", reader("b"));
  a();
  wake("t2");
  wake("t1");
  assert.deepEqual(log, ["follow t1", "a", "b", "b"]);
  link({link:"offline"});
  link({link:"open"});
  wake("t1");
  assert.deepEqual(log.slice(-2), ["OFFLINE", "follow t1"]);
  replies.shift()();
  await setImmediate();
  b();
  wake("t1");
  assert.deepEqual(log.slice(-2), ["b", "release t1"]);
});
