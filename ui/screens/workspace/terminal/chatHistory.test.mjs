import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";
import { keep } from "./chatHistory.ts";
import { inputQueue } from "./inputQueue.ts";
import { needsGrid, proseContinuations } from "./prose.ts";

test("tree output wraps across styled runs while table columns stay aligned",()=>{
  const row=(...parts)=>({aligned:true,runs:parts.map(text=>({text}))});
  for(const prefix of ["  │ ", " └ ", " ├── ", " │   │ ", " ⎿  "]){
    assert.equal(needsGrid(row(prefix,"  command  ","긴경로".repeat(120))),false);
  }
  assert.equal(needsGrid(row("│ name ","│ value │")),true);
  assert.equal(needsGrid(row("┌────┬────┐")),true);
  assert.equal(needsGrid(row("  key    value")),true);
});

test("reflow repeated terminal insets without joining short paragraphs or tables",()=>{
  for(const columns of [60,120]){
    const row=(width,aligned=false)=>({runs:[{text:"  사과 바나나",width}],aligned,wrap:false});
    const full=row(columns-5);
    const rows=[full,full,row(22),row(10),full,row(columns,true),full];
    assert.deepEqual([...proseContinuations(rows,0,rows.length,columns)],[1,2]);
  }
});

test("queued English and Korean commits stay ordered across a key", async () => {
  const sent=[];
  let release;
  const blocked=new Promise(resolve=>{release=resolve});
  const enqueue=inputQueue(async input=>{
    sent.push(input);
    if(sent.length===1)await blocked;
    return true;
  });
  const first=enqueue({Text:"a"});
  await Promise.resolve();
  const enter={Key:{key:"Enter",ctrl:false,alt:false,shift:false}};
  const rest=[{Text:"한"},{Text:"b"},enter,{Text:"글"}].map(enqueue);
  assert.deepEqual(sent,[{Text:"a"}]);
  release();
  await Promise.all([first,...rest]);
  assert.deepEqual(sent,[{Text:"a"},{Text:"한b"},enter,{Text:"글"}]);
});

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
