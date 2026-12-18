import { test } from "node:test";
import assert from "node:assert/strict";
import { keyReads } from "./keyReads.ts";

const tick = () => new Promise(r => setTimeout(r, 0));
const read = keys => keys.map(key => ({ key, offered: true }));

/** A fetch that answers only when told to, recording each batch. */
function held() {
  const calls = [];
  const fetch = keys => new Promise((ok, fail) => calls.push({ keys, ok: () => ok(read(keys)), fail }));
  return { calls, fetch };
}

test("keys asked in one tick go out as one request", async () => {
  const { calls, fetch } = held();
  const got = [];
  const r = keyReads(fetch, k => got.push(...k.map(x => x.key)));
  r.ask("a/x"); r.ask("b/y"); r.ask("a/x");
  await tick();
  assert.deepEqual(calls.map(c => c.keys), [["a/x", "b/y"]]);
  calls[0].ok(); await tick();
  assert.deepEqual(got, ["a/x", "b/y"]);
});

test("a key asked while a request is out goes in the next one", async () => {
  const { calls, fetch } = held();
  const got = [];
  const r = keyReads(fetch, k => got.push(...k.map(x => x.key)));
  r.ask("a/x");
  await tick();
  r.ask("b/y");
  r.ask("a/x");
  await tick();
  assert.deepEqual(calls.map(c => c.keys), [["a/x"], ["b/y"]]);
  calls[1].ok(); calls[0].ok(); await tick();
  assert.deepEqual(got.sort(), ["a/x", "b/y"]);
  r.ask("c/z");
  await tick();
  assert.deepEqual(calls[2].keys, ["c/z"]);
});

test("a failed batch is asked again", async () => {
  const { calls, fetch } = held();
  const r = keyReads(fetch, () => {}, 1);
  r.ask("a/x");
  await tick();
  calls[0].fail(new Error("down"));
  await new Promise(ok => setTimeout(ok, 10));
  assert.deepEqual(calls.map(c => c.keys), [["a/x"], ["a/x"]]);
});

test("after a reset, an older round's answer is not taken and the key is asked again", async () => {
  const { calls, fetch } = held();
  const got = [];
  const r = keyReads(fetch, k => got.push(...k.map(x => x.key)));
  r.ask("a/x");
  await tick();
  r.reset();
  r.ask("a/x");
  await tick();
  calls[0].ok(); await tick();
  assert.deepEqual(got, []);
  calls[1].ok(); await tick();
  assert.deepEqual(got, ["a/x"]);
});
