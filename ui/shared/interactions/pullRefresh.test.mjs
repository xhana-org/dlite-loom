import assert from "node:assert/strict";
import test from "node:test";
import {
  dampPull,
  followPullDown,
  hasPullRefresh,
  PULL_MAX,
  PULL_THRESHOLD,
  registerPullRefresh,
  resetPullRefresh,
  runPullRefresh,
} from "./pullRefresh.ts";

test.afterEach(() => resetPullRefresh());

function touchEvent(type, x, y, id = 1) {
  return {
    type,
    touches: type === "touchend" || type === "touchcancel" ? [] : [{ identifier: id, clientX: x, clientY: y }],
  };
}

test("dampPull applies bounded rubber-band damping", () => {
  assert.equal(dampPull(0), 0);
  assert.equal(dampPull(-20), 0);
  const mid = dampPull(150);
  assert.ok(mid >= PULL_THRESHOLD && mid < PULL_MAX);
  assert.ok(dampPull(10_000) < PULL_MAX);
});

test("followPullDown triggers only on sufficiently long downward pull", () => {
  const moves = [];
  let released = null;
  const drag = followPullDown(touchEvent("touchstart", 100, 100), {
    move(offset, ready) { moves.push({ offset, ready }); },
    release(triggered) { released = triggered; },
  });

  drag.move(touchEvent("touchmove", 102, 160));
  assert.equal(moves.at(-1)?.ready, false);

  drag.move(touchEvent("touchmove", 104, 290));
  assert.equal(moves.at(-1)?.ready, true);

  assert.equal(drag.end(touchEvent("touchend", 104, 290)), true);
  assert.equal(released, true);
});

test("followPullDown ignores sideways or upward first movement", () => {
  let moved = false;
  const sideways = followPullDown(touchEvent("touchstart", 100, 100), {
    move() { moved = true; },
    release() {},
  });
  sideways.move(touchEvent("touchmove", 140, 105));
  sideways.move(touchEvent("touchmove", 140, 300));
  assert.equal(moved, false);
  assert.equal(sideways.end(touchEvent("touchend", 140, 300)), false);

  const upward = followPullDown(touchEvent("touchstart", 100, 200), {
    move() { moved = true; },
    release() {},
  });
  upward.move(touchEvent("touchmove", 100, 160));
  upward.move(touchEvent("touchmove", 100, 360));
  assert.equal(moved, false);
});

test("followPullDown cancels trigger on touchcancel", () => {
  let released = null;
  const drag = followPullDown(touchEvent("touchstart", 50, 50), {
    move() {},
    release(triggered) { released = triggered; },
  });
  drag.move(touchEvent("touchmove", 50, 260));
  assert.equal(drag.end(touchEvent("touchcancel", 50, 260)), true);
  assert.equal(released, false);
});

test("registerPullRefresh stacks handlers and runs the most recent one", async () => {
  assert.equal(hasPullRefresh(), false);
  const calls = [];
  const offA = registerPullRefresh(() => { calls.push("a"); });
  const offB = registerPullRefresh(() => { calls.push("b"); });
  assert.equal(hasPullRefresh(), true);

  await runPullRefresh();
  assert.deepEqual(calls, ["b"]);

  offB();
  await runPullRefresh();
  assert.deepEqual(calls, ["b", "a"]);

  offA();
  assert.equal(hasPullRefresh(), false);
});

test("host-priority handler always runs before screen handlers regardless of registration order", async () => {
  const calls = [];
  const offHost = registerPullRefresh(() => { calls.push("host"); }, "host");
  const offScreen = registerPullRefresh(() => { calls.push("screen"); }, "screen");

  await runPullRefresh();
  assert.deepEqual(calls, ["host"]);

  offHost();
  await runPullRefresh();
  assert.deepEqual(calls, ["host", "screen"]);

  offScreen();
  assert.equal(hasPullRefresh(), false);
});
