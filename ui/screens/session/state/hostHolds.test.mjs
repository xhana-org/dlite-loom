import assert from "node:assert/strict";
import test from "node:test";
import { createHolds } from "./hostHolds.ts";

const turn = () => new Promise(done => setImmediate(done));

function desk() {
  const log = [];
  let link;
  const replies = [];
  const answer = (what, key) => { log.push(`${what} ${key}`); return new Promise((ok, no) => replies.push({ ok, no })); };
  const holds = createHolds({
    link: changed => { link = changed; changed(true); },
    open: key => answer("open", key),
    close: key => answer("close", key),
    opened: key => log.push(`opened ${key}`),
    failed: (key, problem) => log.push(`failed ${key} ${problem}`),
  });
  return { holds, log, link: open => link(open), reply: async () => { replies.shift().ok(); await turn(); }, refuse: async why => { replies.shift().no(why); await turn(); } };
}

test("holds several keys at once, each until its last screen", async () => {
  const d = desk();
  const a = d.holds.want("a"), again = d.holds.want("a"), b = d.holds.want("b");
  await d.reply(); await d.reply();
  a(); a();
  assert.deepEqual(d.log, ["open a", "open b", "opened a", "opened b"]);
  again();
  assert.equal(d.log.at(-1), "close a");
  assert.equal(d.holds.wanted("b"), true);
  b();
});

test("one call at a time for a key, ending on what is wanted", async () => {
  const d = desk();
  d.holds.want("a")();
  d.holds.want("a")();
  assert.deepEqual(d.log, ["open a"]);
  await d.reply();
  assert.deepEqual(d.log, ["open a", "close a"]);
  d.holds.want("a");
  await d.reply(); await d.reply();
  assert.deepEqual(d.log, ["open a", "close a", "open a", "opened a"]);
});

test("a new connection makes the holds anew; a refusal waits for one", async () => {
  const d = desk();
  d.holds.want("a");
  await d.refuse("PLUGIN_LIMIT");
  d.link(false);
  d.link(true);
  await d.reply();
  assert.deepEqual(d.log, ["open a", "failed a PLUGIN_LIMIT", "failed a OFFLINE", "open a", "opened a"]);
});

test("a late result from a lost connection cannot satisfy or cancel the new subscription", async () => {
  for (const offline of [true, false]) {
    const d = desk();
    d.holds.want("a");
    d.link(false);
    d.link(true);
    if (offline) await d.refuse("OFFLINE"); else await d.reply();
    assert.deepEqual(d.log, ["open a", "failed a OFFLINE", "open a"]);
    await d.reply();
    assert.equal(d.log.at(-1), "opened a");
  }
});
