import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";
import { entryKey, keep, liveEntries } from "./chatHistory.ts";
import { inputQueue } from "./inputQueue.ts";
import { fitScale, needsGrid, proseContinuations, tableCells, terminalCell } from "../grid/prose.ts";

test("fitting keeps the last column reachable and reverses scroll and fractional scale",()=>{
  assert.equal(fitScale(500,240),1);
  assert.equal(fitScale(0,960),1);
  for(const columns of [90,120])for(const width of [256,320,360,480,1024]){
    const scale=fitScale(width,columns*8.25);
    const cell={left:14,top:70-20*22*scale,width:8.25*scale,height:22*scale};
    assert.ok(columns*cell.width<=width+1e-6);
    for(const x of [1,columns/2,columns]){
      assert.deepEqual(terminalCell(cell.left+(x-.5)*cell.width,70+cell.height/2,cell),{x,y:21});
    }
  }
});

test("a 7 by 7 table reflows without changing the source used for copy or links",()=>{
  const row=text=>({runs:[{text}],aligned:true});
  const rows=Array.from({length:7},(_,r)=>row(Array.from({length:7},(_,c)=>r*7+c+1).join("     ")));
  rows.splice(1,0,row("────  ".repeat(7)));
  const cells=tableCells(rows);
  assert.equal(cells.length,7);
  assert.equal(cells[6][6],"49");
  assert.ok(rows[0].runs[0].text.includes("     "));
  assert.equal(tableCells([...rows,row("uneven  row")]),null);
  assert.equal(tableCells([row("│ a │ b │"),row("└───┴───┘")]),null);
  assert.equal(tableCells([row("x  ".repeat(15)),row("y  ".repeat(15))]),null);
  assert.equal(tableCells([row("foo  =  1"),row("bar  =  2"),row("baz  =  3")]),null);
  assert.equal(tableCells([row("A  B"),row("----"),row("1  2")]),null);
  assert.deepEqual(tableCells([row("A  B"),row("--  --"),row("1  2")]),[["A","B"],["1","2"]]);
  rows[0].runs[0].link="file.txt";
  assert.equal(tableCells(rows),null);
});

test("lists and indented code preserve line breaks even near the right margin",()=>{
  for(const text of ["  1. first task","  (1) first task","  - second task","    let foo = bar;"]){
    const row={aligned:false,wrap:false,runs:[{text,width:119}]};
    assert.equal(proseContinuations([row,row,row],0,3,120).size,0);
  }
});

test("a note follows its entry across reflow and freezing, even when another turn reuses the row",()=>{
  const note=(owner,start)=>liveEntries([
    {owner,start:0,kind:"input",entry:"user"},
    {owner,start:1,kind:"gap",entry:null},
    {owner,start,kind:"note",entry:"note"},
    {owner,start:start+1,kind:"prompt",entry:null},
  ]).at(-1).id;
  assert.equal(note(3,5),note(3,20));
  assert.equal(note(3,5),entryKey(3,1));
  assert.notEqual(note(3,5),note(4,5));
});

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
  for(const columns of [60,90,120]){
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
