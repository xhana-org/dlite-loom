import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY, keep } from "./chatHistory.ts";
import { lineDiff } from "../chat/diff.ts";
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
  const first = store.turns[0]?.id ?? 0;
  return { history:{ epoch:store.epoch, first, turns:store.turns.filter(t => held == null || t.id > held) }, seq:store.seq, tail:null, status:null };
}

test("each frozen turn is kept once, however many reads follow", () => {
  const store = { epoch:1, seq:1, turns:[] };
  let held = EMPTY;
  const poll = () => { held = keep(held, read(store, held.cursor)); };
  poll();
  store.turns.push({ id:0, seq:0, entries:[] }, { id:1, seq:1, entries:[] });
  poll(); poll(); poll();
  store.turns.push({ id:2, seq:2, entries:[] });
  poll(); poll();
  assert.deepEqual(held.turns.map(t => t.id), [0, 1, 2]);
  // Nothing new: the same list, so the feed does not redraw.
  const before = held.turns;
  poll();
  assert.equal(held.turns, before);
});

test("a new conversation starts over and turns past the cap are dropped", () => {
  const store = { epoch:1, seq:1, turns:[{ id:0, seq:0, entries:[] }, { id:1, seq:1, entries:[] }] };
  let held = keep(EMPTY, read(store, EMPTY.cursor));
  store.turns.shift();
  store.turns.push({ id:2, seq:2, entries:[] });
  held = keep(held, read(store, held.cursor));
  assert.deepEqual(held.turns.map(t => t.id), [1, 2]);
  store.epoch = 2;
  store.turns = [{ id:0, seq:0, entries:[] }];
  held = keep(held, read(store, held.cursor));
  assert.deepEqual([held.cursor.epoch, held.turns.map(t => t.id)], [2, [0]]);
});

test("a file change shows only the lines it changed, with a little context", () => {
  const before = ["a", "b", "c", "d", "e", "f", "g", "h"].join("\n");
  const after = ["a", "b", "c", "d", "E", "f", "g", "h"].join("\n");
  assert.deepEqual(lineDiff(before, after, 1).map(l => l.kind + l.text), [" d", "-e", "+E", " f"]);
  assert.deepEqual(lineDiff(null, "x\ny").map(l => l.kind), ["+", "+"]);
  assert.deepEqual(lineDiff("same", "same"), [{ kind:" ", text:"same" }]);
});
