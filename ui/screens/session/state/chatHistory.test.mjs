import { test } from "node:test";
import assert from "node:assert/strict";
import { keepTurns, nextPinned, REPIN_DISTANCE, turnOffsets, turnRange } from "../chat/turnRange.ts";
import { EMPTY, keep, mergeLive, prepend, textCursor, trimHistory } from "./chatHistory.ts";
import { lineDiff } from "../chat/diff.ts";
import { inputQueue } from "./inputQueue.ts";
import { terminalCell } from "../grid/prose.ts";
import { openRows, TimelineWindow } from "./timelineWindow.ts";
import { previewAddress } from "./previewAddress.ts";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("plugin data and theme updates reuse one document and dispatch only the payload", () => {
  const source = readFileSync(new URL("../../../../public/ui/screens/session/preview/plugin-frame.html", import.meta.url), "utf8");
  const script = source.split("<script>")[1].split("</script>")[0];
  const parent = {}, location = { origin: "https://example.test" };
  const writes = [], colors = new Map(), received = [], sent = [], heard = {};
  let connect;
  const document = {
    querySelector: () => ({outerHTML:"<meta>"}),
    documentElement: {style:{setProperty:(key, value) => colors.set(key, value)}},
    open: () => writes.push("open"), write: text => writes.push(text), close: () => writes.push("close"),
  };
  const window = {
    addEventListener: (type, handler, options) => {
      if (type === "message" && options?.once) assert.fail("An unrelated message must not consume the connection");
      if (type === "message") connect = handler;
      else heard[type] = handler;
    },
    removeEventListener: (type, handler) => {
      if (type === "message" && handler === connect) connect = null;
    },
    matchMedia: () => ({matches:true}),
    dispatchEvent: e => received.push(JSON.parse(JSON.stringify([e.type, e.detail]))),
  };
  runInNewContext(script, { window, self:{origin:"null"}, parent, location, document, CustomEvent, Element:class {} });
  const port = { postMessage: value => sent.push(JSON.parse(JSON.stringify(value))) };
  connect({source:window, origin:"null", ports:[], data:"unrelated"});
  assert.deepEqual(writes, []);
  connect({source:parent, origin:location.origin, ports:[port], data:"<input>"});
  assert.equal(connect, null);
  assert.deepEqual(sent, []);
  heard.load();
  heard.pointerdown();
  const finger = {identifier:7, clientX:1, clientY:2, screenX:11, screenY:12};
  heard.touchmove({type:"touchmove", touches:[finger]});
  heard.touchstart({type:"touchstart", touches:[finger], composedPath:() => []});
  heard.touchend({type:"touchend", touches:[]});
  heard.touchmove({type:"touchmove", touches:[finger]});
  assert.deepEqual(sent, [
    {kind:"ready"}, {kind:"focus"},
    {kind:"touch", type:"touchstart", touches:[{id:7, x:1, y:2, screenX:11, screenY:12}]},
    {kind:"touch", type:"touchend", touches:[]},
  ]);
  for (let n=0; n<100; n++) {
    port.onmessage({data:{kind:"theme", colors:{accent:String(n)}}});
    port.onmessage({data:{kind:"snapshot", file:"a.json", value:{n}}});
  }
  assert.deepEqual(writes, ["open", "<!doctype html><meta><input>", "close"]);
  assert.equal(colors.get("--accent"), "99");
  assert.equal(received.length, 100);
  assert.deepEqual(received[0], ["loom:data", {file:"a.json", value:{n:0}}]);
  assert.deepEqual(received.at(-1), ["loom:data", {file:"a.json", value:{n:99}}]);
  // What the view saves goes to the app whole, and how it went comes back.
  heard["loom:save"]({detail:{file:"a.json", value:{n:1}}});
  assert.deepEqual(sent.at(-1), {kind:"save", file:"a.json", text:'{\n  "n": 1\n}'});
  port.onmessage({data:{kind:"saved", file:"a.json", error:null}});
  assert.deepEqual(received.at(-1), ["loom:saved", {file:"a.json", error:null}]);
  heard["loom:save"]({detail:{file:"a.json"}});
  assert.deepEqual(received.at(-1), ["loom:saved", {file:"a.json", error:"PLUGIN_SYNTAX"}]);
});

test("preview addresses reserve the plugin namespace and preserve native diff and paths", () => {
  assert.deepEqual(previewAddress(" plugin/ "), {kind:"plugin", name:""});
  assert.deepEqual(previewAddress("PLUGIN/System Monitor"), {kind:"plugin", name:"System Monitor"});
  assert.deepEqual(previewAddress("plugin/diff"), {kind:"plugin", name:"diff"});
  assert.deepEqual(previewAddress(" Diff "), {kind:"diff"});
  for (const path of ["plugin", "./plugin/a", "E:/plugin/test", "https://example.com/plugin/demo"]) {
    assert.equal(previewAddress(path), null);
  }
});

test("a reader above the bottom keeps the same rows and scroll position through eviction", () => {
  const history = new TimelineWindow();
  const page = start => Array.from({length:16}, (_,i) => ({id:start+i, weight:1024}));
  history.append(page(0));
  const viewport = {scrollTop:120, clientHeight:300, scrollHeight:900};
  history.scroll(viewport, history.live);
  const reading = history.live;
  for (let i=1; i<=100; i++) {
    history.append(page(i*16));
    history.follow(viewport);
  }
  assert.equal(history.held, reading);
  assert.equal(viewport.scrollTop, 120);
  assert.equal(history.live.length, 80);
  assert.equal(history.live.at(-1).id, 1615);
  history.scroll({scrollTop:0,clientHeight:0,scrollHeight:0}, reading);
  assert.equal(history.held, reading);
  viewport.scrollTop = 600;
  history.scroll(viewport, reading);
  assert.equal(history.held, null);
  viewport.scrollHeight = 1500;
  history.follow(viewport);
  assert.equal(viewport.scrollTop, 1500);
});

test("large timeline entries reach the byte limit before the row limit", () => {
  const history = new TimelineWindow();
  history.append(Array.from({length:12}, (_,id) => ({id, weight:65536})));
  assert.deepEqual(history.live.map(row => row.id), [6,7,8,9,10,11]);
});

test("a pointer maps to its cell from the first cell's box, scroll included",()=>{
  for(const columns of [40,90,120]){
    const cell={left:14,top:70-20*22,width:8.25,height:22};
    for(const x of [1,columns/2,columns]){
      assert.deepEqual(terminalCell(cell.left+(x-.5)*cell.width,70+cell.height/2,cell),{x,y:21});
    }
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

test("the visible turn window covers the viewport and preserves total scroll height", () => {
  const turns = Array.from({ length: 1000 }, (_, id) => ({ id }));
  const sizes = new WeakMap(turns.map(t => [t, 100 + t.id % 17]));
  const offsets = turnOffsets(turns, sizes);
  for (const top of [0, 100, 1200, 40000, offsets.at(-1) - 600]) {
    const { start, end, before, after } = turnRange(offsets, top, 600);
    assert.ok(before <= top && offsets[end] >= top + 600);
    assert.ok(end - start <= 44);
    const measured = turns.slice(start, end).reduce((sum, t) => sum + sizes.get(t), 0);
    assert.equal(before + measured + after, offsets.at(-1));
  }
});

test("a scroll refills at the guard band, including jumps past the whole window", () => {
  const offsets = Array.from({ length: 501 }, (_, i) => i * 100);
  const initial = turnRange(offsets, 6000, 500);
  assert.equal(initial.before, 4500);
  assert.equal(turnRange(offsets, 5000, 500, initial), initial);
  assert.equal(turnRange(offsets, 7000, 500, initial), initial);
  assert.ok(turnRange(offsets, 4999, 500, initial).start < initial.start);
  assert.ok(turnRange(offsets, 7200, 500, initial).end > initial.end);
  const jumped = turnRange(offsets, 40000, 500, initial);
  const kept = keepTurns(offsets, jumped, initial.start, initial.start);
  assert.deepEqual([kept.start, kept.end, kept.before, kept.after], [initial.start, jumped.end, offsets[initial.start], jumped.after], "a selection's turns stay");
  assert.equal(keepTurns(offsets, jumped, jumped.start, jumped.end - 1), jumped);
  assert.deepEqual(jumped, turnRange(offsets, 40000, 500));
  assert.equal(turnRange(offsets, 0, 500, jumped).start, 0);
  assert.equal(turnRange(offsets, null, 500, initial).end, 500);
});

test("trimming preserves the cursor and allows fetching the same prefix again", () => {
  const turns = Array.from({ length: 24 }, (_, id) => ({ id }));
  const held = { turns, first:0, cursor:{ epoch:1, turn:23, tail:99 } };
  const trimmed = trimHistory(held, 8);
  assert.equal(trimmed.turns[0], turns[8]);
  assert.equal(trimmed.cursor, held.cursor);
  assert.deepEqual(prepend(trimmed, { epoch:1, first:0, turns:turns.slice(0,8) }), held);
  const idle = trimHistory(trimmed, 100);
  assert.deepEqual(idle.turns, turns.slice(-8));
  assert.equal(trimHistory(idle, 8), idle);
});

test("resizing reuses sufficient rows and the next refill drops excess rows", () => {
  const offsets = Array.from({ length: 501 }, (_, i) => i * 100);
  for (const top of [10000, null]) {
    const initial = turnRange(offsets, top, 800);
    for (const height of [600, 400, 600, 800]) {
      assert.equal(turnRange(offsets, top, height, initial), initial);
    }
    const expanded = turnRange(offsets, top, 1800, initial);
    assert.deepEqual(expanded, turnRange(offsets, top, 1800));
    assert.ok(expanded.start < initial.start);
  }
  const initial = turnRange(offsets, 10000, 800);
  const moved = turnRange(offsets, 13000, 400, initial);
  assert.deepEqual(moved, turnRange(offsets, 13000, 400));
  assert.ok(moved.end - moved.start < initial.end - initial.start);
});

test("a pinned window follows the tail through remeasurement, trimming and an empty history", () => {
  const turns = [{}, {}, {}], heights = new WeakMap();
  assert.deepEqual(turnRange([0], null, 400), { start:0, end:0, before:0, after:0 });
  heights.set(turns[2], 2000);
  assert.equal(turnRange(turnOffsets(turns, heights), null, 400).start, 2);
  heights.set(turns[2], 100);
  assert.deepEqual(turnRange(turnOffsets(turns.slice(1), heights), null, 400),
    { start:0, end:2, before:0, after:0 });
});

test("live patches preserve untouched entries, append and reject mismatched snapshots", () => {
  const held = { cursor:{ epoch:1, turn:3, tail:9 }, turns:[], first:0 };
  const live = { id:4, entries:[{ kind:"user", text:"prompt" }, { kind:"thought", text:"old" }] };
  const updated = { kind:"thought", text:"new" }, reply = { kind:"message", text:"answer" };
  const read = { history:{ epoch:1 }, seq:12, tail:null,
    patch:{ base:9, id:4, len:3, entries:[[1,updated], [2,reply]] } };
  const merged = mergeLive(held, live, read);
  assert.equal(merged.entries[0], live.entries[0]);
  assert.deepEqual(merged.entries.slice(1), [updated, reply]);
  assert.equal(live.entries[1].text, "old");
  assert.equal(mergeLive(held, live, { ...read, patch:{ ...read.patch, len:2, entries:[] } }), live);
  for (const change of [{ id:7 }, { base:8 }, { len:4 }, { entries:[[3,reply]] }]) {
    assert.equal(mergeLive(held, live, { ...read, patch:{ ...read.patch, ...change } }), undefined);
  }
  assert.equal(mergeLive(held, live, { ...read, history:{ epoch:2 } }), undefined);
  assert.equal(mergeLive(held, live, { ...read, patch:undefined }), null);
});

test("older pages preserve concurrent additions, reject gaps and never resurrect evicted turns", () => {
  const held = { cursor:{epoch:3, turn:6, tail:12}, first:2, turns:[{id:4},{id:5},{id:6}] };
  const page = { epoch:3, first:0, turns:[{id:1},{id:2},{id:3}] };
  const next = prepend(held, page);
  assert.deepEqual(next.turns.map(t=>t.id), [2,3,4,5,6]);
  assert.equal(next.cursor, held.cursor);
  assert.equal(next.turns[2], held.turns[0]);
  assert.equal(prepend(next, page), next);
  assert.equal(prepend(held, {...page, epoch:2}), held);
  assert.equal(prepend(held, {...page, turns:[{id:2}]}), held);
});

test("append uses UTF-8 bytes, preserves earlier objects and can precede new entries", () => {
  const held = { cursor:{ epoch:1, turn:3, tail:9 }, turns:[], first:0 };
  for (const kind of ["message", "thought"]) {
    const live = { id:4, entries:[{ kind:"user", text:"q" }, { kind, text:"한🌿" }] };
    const at = textCursor(live);
    assert.deepEqual(at, { index:1, kind, bytes:7 });
    const read = { history:{epoch:1}, seq:12, patch:{ base:9, id:4, len:2, entries:[], append:[at,"글!"] } };
    const next = mergeLive(held, live, read);
    assert.equal(next.entries[0], live.entries[0]);
    assert.equal(live.entries[1].text, "한🌿");
    assert.equal(next.entries[1].text, "한🌿글!");
    assert.equal(textCursor(next).bytes, 11);
    const tool = { kind:"tool", id:"t", call:{} };
    const combined = mergeLive(held, live, { ...read, patch:{ ...read.patch, len:3, entries:[[2,tool]] } });
    assert.deepEqual(combined.entries, [...next.entries, tool]);
    assert.equal(textCursor(combined), undefined);
    assert.equal(mergeLive(held, next, read), undefined);
    assert.equal(mergeLive(held, live, { ...read, seq:9 }), undefined);
    assert.equal(mergeLive(held, live, { ...read, patch:{ ...read.patch, entries:[[1,tool]] } }), undefined);
    for (const bad of [{index:0}, {bytes:3}, {kind:kind === "message" ? "thought" : "message"}]) {
      assert.equal(mergeLive(held, live, { ...read, patch:{ ...read.patch, append:[{ ...at,...bad },"x"] } }), undefined);
    }
  }
  assert.equal(textCursor(null), undefined);
  assert.equal(textCursor({ entries:[{ kind:"user", text:"hi" }] }), undefined);
});

test("scroll pin hysteresis unpins immediately on upward scroll and repins only near the bottom", () => {
  assert.equal(nextPinned(true, 1000, 995, 1600, 600), false);
  assert.equal(nextPinned(true, 1000, 1001, 2400, 600), true);
  assert.equal(nextPinned(true, 1000, 800, 1400, 600), true);
  assert.equal(nextPinned(false, 500, 1600 - 600 - REPIN_DISTANCE - 1, 1600, 600), false);
  assert.equal(nextPinned(false, 500, 1600 - 600 - REPIN_DISTANCE, 1600, 600), true);
  assert.equal(nextPinned(false, 990, 985, 1600, 600), false);
});

test("RT Diff opens the newest 20 changes, and of one file only its last", () => {
  const rows = Array.from({ length: 30 }, (_, n) => ({ path: String(n) }));
  assert.deepEqual([...openRows(rows)].map(r => Number(r.path)).sort((a, b) => a - b), Array.from({ length: 20 }, (_, n) => n + 10));
  const same = [{ path: "a" }, { path: "b" }, { path: "a" }];
  assert.deepEqual([...openRows(same)], [same[2], same[1]]);
  assert.equal(openRows([]).size, 0);
});
