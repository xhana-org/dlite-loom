import assert from "node:assert/strict";
import test from "node:test";
import { shouldDismissSheet } from "./sheetPull.ts";

test("shouldDismissSheet closes on distance past 30% of sheet height", () => {
  assert.equal(shouldDismissSheet(121, 400, 0.1), true);
  assert.equal(shouldDismissSheet(120, 400, 0.1), false);
});

test("shouldDismissSheet closes on a fast downward flick past 40px", () => {
  assert.equal(shouldDismissSheet(45, 500, 0.7), true);
  assert.equal(shouldDismissSheet(35, 500, 0.9), false);
  assert.equal(shouldDismissSheet(45, 500, 0.5), false);
});
