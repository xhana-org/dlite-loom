import assert from "node:assert/strict";
import test from "node:test";
import { canPullFrom, framePull, followHorizontalDrag, followVerticalDrag, settlesOpen } from "./horizontalPull.ts";

// A drag that consumed the touch swallows the click after it (horizontalPull.ts `swallowClick`): enough of `window` for that.
globalThis.window ??= {
  setTimeout: (...a) => setTimeout(...a), clearTimeout: id => clearTimeout(id),
  addEventListener() {}, removeEventListener() {},
};

test("vertical pulls hand off mid-scroll in both directions without carrying scroll distance or velocity", () => {
  for (const sign of [-1, 1]) {
    const touch = (y, timeStamp, edge = true) => ({
      touches: [{ identifier: 1, clientX: 0, clientY: sign * y }], timeStamp, edge,
    });
    const offsets = [], speeds = [];
    const pull = followVerticalDrag(touch(0, 0, false), sign, {
      move: value => offsets.push(value), release: speed => speeds.push(speed),
    }, event => event.edge);
    pull.move(touch(200, 20, false));
    pull.move(touch(300, 40));
    pull.move(touch(310, 50));
    assert.deepEqual(offsets, []);
    pull.move(touch(332, 70));
    pull.move(touch(322, 90));
    assert.deepEqual(offsets, [20 * sign, 10 * sign]);
    assert.equal(pull.end({ type: "touchend", timeStamp: 95 }), true);
    assert.deepEqual(speeds, [-0.5 * sign]);
  }
});

test("starting at the edge follows the finger immediately but reaching it alone does not fling", () => {
  for (const edge of [false, true]) {
    const offsets = [];
    const pull = followVerticalDrag({ touches: [{ clientX: 0, clientY: 60 }], edge }, -1, {
      move: value => offsets.push(value), release: speed => assert.equal(speed, 0),
    }, event => event.edge);
    pull.move({ touches: [{ clientX: 0, clientY: 10 }], edge: true, timeStamp: 50 });
    assert.equal(pull.end({ type: "touchend", timeStamp: 55 }), edge);
    assert.deepEqual(offsets, edge ? [-38] : []);
  }
});

test("vertical pull threshold absorbs short drags and starts smoothly once crossed", () => {
  const touch = (clientY, timeStamp) => ({
    touches: [{ identifier: 1, clientX: 0, clientY }], timeStamp,
  });
  const offsets = [];
  const pull = followVerticalDrag(touch(200, 0), -1, {
    move: value => offsets.push(value), release() {},
  }, () => true, 48);
  pull.move(touch(180, 10));
  pull.move(touch(160, 20));
  assert.deepEqual(offsets, []);
  pull.move(touch(142, 30));
  pull.move(touch(122, 50));
  assert.deepEqual(offsets, [-10, -30]);
  assert.equal(pull.end({ type: "touchend", timeStamp: 55 }), true);
});

test("a nested gesture surface owns the touch up to its own boundary", t => {
  class Node {
    constructor(selector, attrs = {}) { this.selector = selector; this.attrs = attrs; }
    matches(selectors) { return selectors.split(",").includes(this.selector); }
    hasAttribute(name) { return name in this.attrs; }
  }
  let selected = false;
  const { window } = globalThis;
  Object.assign(globalThis, {
    Element: Node, HTMLElement: Node,
    getComputedStyle: node => node,
    window: { ...window, getSelection: () => ({ isCollapsed: !selected }) },
  });
  t.after(() => {
    for (const key of ["Element", "HTMLElement", "getComputedStyle"]) delete globalThis[key];
    globalThis.window = window;
  });
  const screen = new Node(), pane = new Node("[data-gesture]");
  const touch = (...path) => ({ touches: [{}], composedPath: () => path });
  const inside = touch(new Node(), pane, screen);
  assert.equal(canPullFrom(inside, screen), false);
  assert.equal(canPullFrom(inside, pane), true);
  assert.equal(canPullFrom(touch(new Node()), screen), false);
  for (const selector of ["dialog", "[role=dialog]", "textarea", "canvas"]) {
    assert.equal(canPullFrom(touch(new Node(), new Node(selector), screen), screen), false);
  }
  // A pull-through textarea (e.g. TextEditor) lets pulls through unless text is selected inside it.
  const editor = Object.assign(new Node("textarea", { "data-pull-through": "" }), { selectionStart: 4, selectionEnd: 4 });
  assert.equal(canPullFrom(touch(editor, screen), screen), true);
  editor.selectionEnd = 10;
  assert.equal(canPullFrom(touch(editor, screen), screen), false);
  editor.selectionEnd = 4;
  assert.equal(canPullFrom(touch(editor, new Node("dialog"), screen), screen), false);
  // A button lets the pull through unless the surface says otherwise.
  assert.equal(canPullFrom(touch(new Node(), new Node("button"), screen), screen), true);
  assert.equal(canPullFrom(touch(new Node(), new Node("button"), screen), screen, { allowButtons: false }), false);
  assert.equal(canPullFrom(touch(new Node(), new Node("[data-gesture]"), screen), screen, { allowButtons: true }), false);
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

test("a slide paints the latest position once and cancels pending work on release", t => {
  const frames = new Map();
  let calls = 0;
  globalThis.requestAnimationFrame = callback => { calls++; frames.set(0, callback); return 0; };
  globalThis.cancelAnimationFrame = id => frames.delete(id);
  t.after(() => { delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame; });
  const slide = framePull(), painted = [];
  let position = 0;
  const paint = () => painted.push(position);
  slide.schedule(paint);
  position = 30;
  slide.schedule(paint);
  assert.equal(calls, 1);
  frames.get(0)();
  assert.deepEqual(painted, [30]);
  slide.schedule(paint);
  slide.cancel();
  assert.equal(frames.size, 0);
});

test("swallowClick drops a trailing synthetic click but releases on the next tap", t => {
  const listeners = new Map();
  const prev = globalThis.window;
  globalThis.window = {
    setTimeout: (...a) => setTimeout(...a),
    clearTimeout: id => clearTimeout(id),
    addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
    removeEventListener(type, fn) { listeners.set(type, (listeners.get(type) ?? []).filter(x => x !== fn)); },
  };
  t.after(() => { globalThis.window = prev; });
  const dispatch = type => {
    let prevented = false, stopped = false;
    const ev = { preventDefault() { prevented = true; }, stopPropagation() { stopped = true; } };
    for (const fn of [...(listeners.get(type) ?? [])]) fn(ev);
    return prevented && stopped;
  };

  // Trailing synthetic click right after swipe end is swallowed.
  const first = drag(1);
  first.move(30, 0, 20);
  assert.equal(first.end(30), true);
  assert.equal(dispatch("click"), true);
  assert.equal(dispatch("click"), false);

  // A new tap starting before the timeout releases the guard so its click goes through.
  const second = drag(1);
  second.move(30, 0, 20);
  assert.equal(second.end(30), true);
  dispatch("touchstart");
  assert.equal(dispatch("click"), false);
});

test("competing horizontal pulls yield to whichever claims ownership first", () => {
  const touch = (clientX, timeStamp) => ({
    touches: [{ identifier: 1, clientX, clientY: 0 }], timeStamp,
  });
  const aMoves = [], bMoves = [];
  const inner = followHorizontalDrag(touch(0, 0), 1, { move: x => aMoves.push(x), release() {} });
  const outer = followHorizontalDrag(touch(0, 0), 1, { move: x => bMoves.push(x), release() {} });
  inner.move(touch(24, 20));
  outer.move(touch(24, 20));
  assert.deepEqual(aMoves, [12]);
  assert.deepEqual(bMoves, []);
  assert.equal(inner.end({ type: "touchend", timeStamp: 30 }), true);
  assert.equal(outer.end({ type: "touchend", timeStamp: 30 }), false);
});
