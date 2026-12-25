import { test } from "node:test";
import assert from "node:assert/strict";
import { rtcWire, MAX_REPLY_BYTES } from "./rtcWire.ts";

function pair() {
  const messages = [], closed = [];
  const channel = { send: data => channel.onmessage({ data:data.buffer }) };
  const wire = rtcWire({ close() {}, addEventListener() {} }, channel);
  wire.onmessage = text => messages.push(text);
  wire.onclose = code => closed.push(code);
  return { messages, closed, wire, receive: channel.send };
}

test("RTC delivers plain text, including a close envelope, and splits UTF-8 across pieces", () => {
  const { messages, wire } = pair();
  const texts = ['{"t":"closed","code":4001}', "x".repeat(16382) + "한글", "next"];
  for (const text of texts) wire.send(text);
  assert.deepEqual(messages, texts);
});

test("invalid framing and oversized messages close once without delivering a partial result", () => {
  for (const frame of [[], [2,1], [1]]) {
    const {receive, closed} = pair();
    receive(Uint8Array.from(frame));
    assert.deepEqual(closed, [1002]);
  }
  const { receive, messages, closed } = pair();
  const frame = new Uint8Array(16384);
  frame[0] = 1;
  for (let n = 0; n <= MAX_REPLY_BYTES; n += 16383) receive(frame);
  receive(new Uint8Array([0,1]));
  assert.deepEqual(closed, [1009]);
  assert.deepEqual(messages, []);
});
