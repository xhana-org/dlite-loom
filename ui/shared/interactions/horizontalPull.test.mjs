import assert from "node:assert/strict";
import test from "node:test";
import { canPullFrom, followHorizontalDrag, settlesOpen } from "./horizontalPull.ts";

test("a nested gesture surface owns the touch up to its own boundary", t => {
  class Node {
    constructor(selector) { this.selector = selector; }
    matches(selectors) { return selectors.split(",").includes(this.selector); }
  }
  let selected = false;
  Object.assign(globalThis, {
    Element: Node, HTMLElement: Node,
    getComputedStyle: node => node,
    window: { getSelection: () => ({ isCollapsed: !selected }) },
  });
  t.after(() => {
    for (const key of ["Element", "HTMLElement", "getComputedStyle", "window"]) delete globalThis[key];
  });
  const screen = new Node(), pane = new Node("[data-gesture]");
  const touch = (...path) => ({ touches: [{}], composedPath: () => path });
  const inside = touch(new Node(), pane, screen);
  assert.equal(canPullFrom(inside, screen), false);
  assert.equal(canPullFrom(inside, pane), true);
  assert.equal(canPullFrom(touch(new Node()), screen), false);
  for (const selector of ["dialog", "[role=dialog]", "button", "textarea", "canvas"]) {
    assert.equal(canPullFrom(touch(new Node(), new Node(selector), screen), screen), false);
  }
  const scroll = Object.assign(new Node(), { scrollWidth: 400, clientWidth: 300, overflowX: "auto" });
  const content = touch(scroll, screen);
  assert.equal(canPullFrom(content, screen), false);
  scroll.overflowX = "hidden";
  assert.equal(canPullFrom(content, screen), true);
  selected = true;
  assert.equal(canPullFrom(content, screen), false);
});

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
