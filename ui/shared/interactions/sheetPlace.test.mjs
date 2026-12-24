import assert from "node:assert/strict";
import test from "node:test";
import { computeSheetCenter } from "./sheetPlace.ts";

test("computeSheetCenter centers over the anchor pane when it fits in the viewport", () => {
  const pos = computeSheetCenter(
    { left: 260, top: 0, width: 1000, height: 900 },
    { width: 1400, height: 900 },
    { width: 720, height: 500 },
    16,
  );
  assert.deepEqual(pos, { x: 760, y: 450 });
});

test("computeSheetCenter clamps vertically and horizontally when the anchor is near an edge", () => {
  // Button near the top edge (like RoleModels '모델 고르기')
  const topEdge = computeSheetCenter(
    { left: 300, top: 70, width: 80, height: 28 },
    { width: 1280, height: 800 },
    { width: 768, height: 520 },
    16,
  );
  assert.deepEqual(topEdge, { x: 400, y: 276 });

  // Narrow left chat pane on a tablet with a right preview open
  const narrowPane = computeSheetCenter(
    { left: 0, top: 0, width: 420, height: 800 },
    { width: 900, height: 800 },
    { width: 720, height: 480 },
    16,
  );
  assert.deepEqual(narrowPane, { x: 376, y: 400 });
});

test("computeSheetCenter falls back to viewport center when anchor is missing or sheet fills the axis", () => {
  assert.deepEqual(
    computeSheetCenter(null, { width: 800, height: 600 }, { width: 600, height: 400 }, 16),
    { x: 400, y: 300 },
  );
  assert.deepEqual(
    computeSheetCenter({ left: 0, top: 0, width: 100, height: 100 }, { width: 500, height: 400 }, { width: 490, height: 390 }, 16),
    { x: 250, y: 200 },
  );
});
