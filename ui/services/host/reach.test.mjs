import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { openSocket } from "./reach.ts";

test("a host that does not answer is given up on, later after each failed try", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  globalThis.location = { protocol:"https:", host:"pc.tail1.ts.net" };
  const sockets = [];
  globalThis.WebSocket = class {
    constructor(url) { this.url = url; sockets.push(this); }
    close() { this.closed = true; }
  };
  for (const [failed, ms] of [[0, 3000], [1, 6000], [5, 12_000]]) {
    let why;
    openSocket(failed).catch(reason => { why = reason; });
    t.mock.timers.tick(ms - 1);
    await setImmediate();
    assert.equal(why, undefined);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.deepEqual([why, sockets.at(-1).closed], ["UNREACHED", true]);
  }
  assert.equal(sockets[0].url, "wss://pc.tail1.ts.net/ws");
  // One that is refused says so at once.
  const refused = openSocket();
  sockets.at(-1).onclose({ code:1006 });
  await assert.rejects(refused, why => why === "UNREACHED");
});
