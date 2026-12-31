import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";

const mocks = {
  "../../../services/agents": "export const {followAgent, unfollowAgent, onChatChanged, openAgentHistory} = globalThis.mockHost",
  "../../../services/host": "export const {watchStatus, activeHost} = globalThis.mockHost",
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
  let wake, link, manage = false;
  const openings = [];
  globalThis.mockHost = {
    activeHost: { canNow: scope => scope === "manage" && manage },
    openAgentHistory(tab) {
      log.push("open " + tab);
      return new Promise((resolve, reject) => openings.push({ resolve, reject }));
    },
    watchStatus(fn) { link = fn; fn({link:"open"}); },
    onChatChanged(fn) { wake = tab => fn({ tab }); },
    followAgent(tab) { log.push("follow " + tab); return new Promise(resolve => replies.push(resolve)); },
    async unfollowAgent(tab) { log.push("release " + tab); },
  };
  const { observeChat } = await import("./chatSubscription.ts");
  const reader = name => ({ refresh: () => log.push(name), invalidate: () => log.push("invalidate " + name), failed: code => log.push(code) });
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

  // A scope change on a connected host attaches history once, before reading it.
  log.length = 0;
  const c = observeChat("t2", reader("c"));
  replies.shift()();
  await setImmediate();
  manage = true;
  link({link:"open"});
  link({link:"open"});
  wake("t2");
  const d = observeChat("t2", reader("d"));
  assert.deepEqual(log, ["follow t2", "c", "invalidate c", "open t2"]);
  openings.shift().resolve(true);
  await setImmediate();
  assert.deepEqual(log.slice(-2), ["c", "d"]);
  d();

  // A reconnect opens again. An obsolete reply cannot wake a new subscription.
  log.length = 0;
  link({link:"offline"});
  link({link:"open"});
  replies.shift()();
  await setImmediate();
  assert.deepEqual(log, ["OFFLINE", "follow t2", "open t2"]);
  manage = false;
  link({link:"open"});
  openings.shift().resolve(true);
  await setImmediate();
  assert.deepEqual(log.slice(3), ["invalidate c", "c"]);

  manage = true;
  link({link:"open"});
  openings.shift().reject("TRANSIENT");
  await setImmediate();
  assert.deepEqual(log.slice(-2), ["open t2", "open t2"]);
  openings.shift().reject("FAILED");
  await setImmediate();
  wake("t2");
  wake("t2");
  assert.deepEqual(log.slice(-3), ["open t2", "FAILED", "open t2"]);
  c();
  openings.shift().resolve(false);
  await setImmediate();
  assert.equal(log.at(-1), "release t2");
});
