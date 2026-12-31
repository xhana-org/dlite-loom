import assert from "node:assert/strict";
import test from "node:test";
import {
  claimGesture,
  isBlockedControl,
  isGestureClaimed,
  resetGesture,
  suppressNextClick,
} from "./gesture.ts";

test.afterEach(() => resetGesture());

test("only one gesture can hold ownership at a time until released", () => {
  assert.equal(isGestureClaimed(), false);
  const first = claimGesture();
  assert.ok(first);
  assert.equal(isGestureClaimed(), true);
  assert.equal(claimGesture(), null);

  first.release();
  assert.equal(isGestureClaimed(), false);

  const second = claimGesture();
  assert.ok(second);
  // Stale release from the first claim must not release the second.
  first.release();
  assert.equal(isGestureClaimed(), true);
  second.release();
  assert.equal(isGestureClaimed(), false);
});

test("a stale claim left behind by an unmounted element releases on the next single-finger touchstart", t => {
  const listeners = new Map();
  const prev = globalThis.window;
  globalThis.window = {
    addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
    removeEventListener(type, fn) { listeners.set(type, (listeners.get(type) ?? []).filter(x => x !== fn)); },
  };
  t.after(() => { globalThis.window = prev; });

  const stale = claimGesture();
  assert.ok(stale);
  assert.equal(isGestureClaimed(), true);
  // A second finger during an active gesture must not clear the claim.
  for (const fn of [...(listeners.get("touchstart") ?? [])]) fn({ touches: [{}, {}] });
  assert.equal(isGestureClaimed(), true);
  // A brand-new single-finger touchstart clears the stale claim.
  for (const fn of [...(listeners.get("touchstart") ?? [])]) fn({ touches: [{}] });
  assert.equal(isGestureClaimed(), false);
});

test("suppressNextClick swallows one trailing click and releases on a new pointerdown or touchstart", t => {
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

  suppressNextClick(400);
  assert.equal(dispatch("click"), true);
  assert.equal(dispatch("click"), false);

  suppressNextClick(400);
  dispatch("touchstart");
  assert.equal(dispatch("click"), false);

  suppressNextClick(400);
  dispatch("pointerdown");
  assert.equal(dispatch("click"), false);
});

test("isBlockedControl honors allowButtons, data-pull-through, and textarea selection", () => {
  class Node {
    constructor(selector, attrs = {}) { this.selector = selector; this.attrs = attrs; }
    matches(selectors) { return selectors.split(",").includes(this.selector); }
    hasAttribute(name) { return name in this.attrs; }
  }

  assert.equal(isBlockedControl(new Node("textarea")), true);
  assert.equal(isBlockedControl(new Node("button"), true), false);
  assert.equal(isBlockedControl(new Node("button"), false), true);
  assert.equal(isBlockedControl(new Node("[data-gesture]"), true), true);

  const editor = Object.assign(new Node("textarea", { "data-pull-through": "" }), { selectionStart: 2, selectionEnd: 2 });
  assert.equal(isBlockedControl(editor, true), false);
  editor.selectionEnd = 8;
  assert.equal(isBlockedControl(editor, true), true);
});
