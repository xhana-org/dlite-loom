import assert from "node:assert/strict";
import test from "node:test";
import { hiddenEdges } from "./visibleArea.ts";

test("the app keeps to what the keyboard leaves in sight, wherever the page is panned", () => {
  assert.deepEqual(hiddenEdges({ offsetTop: 0, height: 812, scale: 1 }, 812), { top: 0, bottom: 0 });
  assert.deepEqual(hiddenEdges({ offsetTop: 0, height: 476, scale: 1 }, 812), { top: 0, bottom: 336 });
  assert.deepEqual(hiddenEdges({ offsetTop: 200, height: 476, scale: 1 }, 812), { top: 200, bottom: 136 });
  assert.deepEqual(hiddenEdges({ offsetTop: -20, height: 812, scale: 1 }, 812), { top: 0, bottom: 0 });
});

test("a pinch leaves the page as it is", () => {
  assert.deepEqual(hiddenEdges({ offsetTop: 100, height: 400, scale: 2 }, 812), { top: 0, bottom: 0 });
});
