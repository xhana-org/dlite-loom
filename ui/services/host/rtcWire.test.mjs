import { test } from "node:test";
import assert from "node:assert/strict";
import { rtcWire, MAX_REPLY_CHARS } from "./rtcWire.ts";

function pair() {
  const messages = [], closed = [];
  const channel = { send: data => channel.onmessage({ data:data.buffer }) };
  const wire = rtcWire({ close() {}, addEventListener() {} }, channel);
  wire.onmessage = text => messages.push(text);
  wire.onclose = code => closed.push(code);
  return { messages, closed, wire, receive: channel.send };
}

test("RTC delivers plain text split across pieces, and ends with the code the host names", () => {
  const { messages, closed, wire } = pair();
  const texts = ["x".repeat(16382) + "한글", "next"];
  for (const text of texts) wire.send(text);
  assert.deepEqual(messages, texts);
  wire.send('{"t":"closed","code":4001}');
  assert.deepEqual([messages.length, closed], [texts.length, [4001]]);
});

test("invalid framing and oversized messages close once without delivering a partial result", () => {
  for (const frame of [[], [2,1]]) {
    const {receive, closed} = pair();
    receive(Uint8Array.from(frame));
    assert.deepEqual(closed, [1002]);
  }
  const { receive, messages, closed } = pair();
  const frame = new Uint8Array(16384);
  frame[0] = 1;
  for (let n = 0; n <= MAX_REPLY_CHARS; n += 16383) receive(frame);
  receive(new Uint8Array([0,1]));
  assert.deepEqual(closed, [1009]);
  assert.deepEqual(messages, []);
});

test("a shaken link is kept while anything comes over it, and ends once nothing does", t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  globalThis.window = globalThis;
  const peer = Object.assign(new EventTarget(), { connectionState:"connected", close() {} });
  const turn = state => { peer.connectionState = state; peer.dispatchEvent(new Event("connectionstatechange")); };
  const channel = {}, closed = [];
  rtcWire(peer, channel).onclose = code => closed.push(code);
  turn("disconnected");
  for (let n = 0; n < 5; n++) { t.mock.timers.tick(7000); channel.onmessage({ data:new Uint8Array([1, 120]).buffer }); }
  turn("connected");
  t.mock.timers.tick(60_000);
  assert.deepEqual(closed, []);
  turn("disconnected");
  t.mock.timers.tick(7999);
  assert.deepEqual(closed, []);
  t.mock.timers.tick(1);
  assert.deepEqual(closed, [1006]);
});
