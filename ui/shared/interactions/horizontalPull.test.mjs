import assert from "node:assert/strict";
import test from "node:test";
import { followHorizontalDrag, settlesOpen } from "./horizontalPull.ts";

function drag(direction) {
  const touch = (clientX, clientY, timeStamp) => ({
    touches: [{ identifier: 1, clientX, clientY }], timeStamp,
  });
  const offsets = [], speeds = [];
  const gesture = followHorizontalDrag(touch(0, 0, 0), direction, {
    move: x => offsets.push(x),
    release: speed => speeds.push(speed),
  });
  return {
    offsets, speeds,
    move: (x, y, ms) => gesture.move(touch(x, y, ms)),
    end: (timeStamp, type = "touchend") => gesture.end({ type, timeStamp }),
  };
}

test("horizontal pulls follow both directions and allow reversing after capture", () => {
  for (const sign of [-1, 1]) {
    const d = drag(sign);
    d.move(6 * sign, 0, 10);
    d.move(32 * sign, 2, 20);
    d.move(22 * sign, 2, 40);
    assert.deepEqual(d.offsets, [20 * sign, 10 * sign]);
    assert.equal(d.end(45), true);
    assert.deepEqual(d.speeds, [-0.5 * sign]);
  }
});

test("vertical scrolling and wrong-way starts stay uncaptured", () => {
  for (const [x, y] of [[-4, 20], [25, 0]]) {
    const d = drag(-1);
    d.move(x, y, 10);
    d.move(-70, y, 40);
    assert.equal(d.end(50), false);
    assert.deepEqual(d.offsets, []);
    assert.deepEqual(d.speeds, []);
  }
});

test("resting or cancelling removes fling velocity", () => {
  for (const [time, type] of [[150, "touchend"], [35, "touchcancel"]]) {
    const d = drag(-1);
    d.move(-20, 0, 10);
    d.move(-40, 0, 30);
    d.end(time, type);
    assert.deepEqual(d.speeds, [0]);
  }
});

test("release uses distance for slow pulls and direction for flicks", () => {
  assert.equal(settlesOpen(0.2, 0), false);
  assert.equal(settlesOpen(0.8, 0), true);
  assert.equal(settlesOpen(0.2, 0.5), true);
  assert.equal(settlesOpen(0.8, -0.5), false);
});
