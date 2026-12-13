import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";
import { keep } from "./chatHistory.ts";

// The backend's ChatStore::read: the turns after the cursor's, when the epoch is the same.
function read(store, cursor) {
  const held = cursor.epoch === store.epoch ? cursor.turn : null;
  return { history:{ epoch:store.epoch, first:0, turns:store.turns.filter(t => held == null || t.id > held) }, seq:store.seq, tail:null };
}
const tick = () => new Promise(resolve => setTimeout(resolve, 1));

test("each frozen turn is kept once, however many reads follow", async () => {
  const [archived, setArchived] = createRoot(() => createSignal([]));
  const store = { epoch:1, seq:1, turns:[] };
  let cursor = { epoch:0, turn:null, tail:0 };
  const poll = async () => { cursor = keep(archived, setArchived, cursor, read(store, cursor)); await tick(); };
  await poll();
  store.turns.push({ id:0, seq:0, entries:[] }, { id:1, seq:1, entries:[] });
  await poll(); await poll(); await poll();
  store.turns.push({ id:2, seq:2, entries:[] });
  await poll(); await poll();
  assert.deepEqual(archived().map(t => t.id), [0, 1, 2]);
});
