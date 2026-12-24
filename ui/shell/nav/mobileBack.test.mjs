import { test } from "node:test";
import assert from "node:assert/strict";
import { watchMobileBack } from "./mobileBack.ts";

for (const native of [true, false]) {
  test(`mobile Back via ${native ? "CloseWatcher" : "history"}`, t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const win = globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
    t.after(() => { delete globalThis.window; delete globalThis.history; });
    let watcher, pushes = 0;
    if (native) win.CloseWatcher = class extends EventTarget {
      constructor() { super(); watcher = this; }
      destroy() { watcher = undefined; }
    };
    const pop = state => {
      history.state = state;
      win.dispatchEvent(Object.assign(new Event("popstate"), { state }));
    };
    globalThis.history = {
      state: null,
      pushState(state) { pushes++; this.state = state; },
      forward() { pop({ loomBack: true }); },
    };
    const armed = () => native ? !!watcher : !!history.state?.loomBack;
    function back() {
      assert.ok(armed());
      if (!native) return pop(null);
      const current = watcher;
      watcher = undefined;
      current.dispatchEvent(new Event("close"));
    }
    let layers = 2, visible = false;
    const stop = watchMobileBack(() => layers-- > 0, value => { visible = value; });
    back();
    back();
    assert.equal(visible, false);
    back();
    assert.equal(visible, true);
    t.mock.timers.tick(1999);
    assert.equal(armed(), false);
    t.mock.timers.tick(1);
    assert.ok(armed());
    assert.equal(visible, false);
    back();
    win.dispatchEvent(new Event("pointerdown"));
    assert.ok(armed());
    assert.equal(visible, false);
    back();
    stop();
    t.mock.timers.tick(2000);
    assert.equal(armed(), false);
    assert.equal(visible, false);
    assert.equal(pushes, native ? 0 : 1);
  });
}
