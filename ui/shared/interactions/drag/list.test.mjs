import assert from "node:assert/strict";
import test from "node:test";
import { edgeSpeed, insertionIndex, listIndex, listShifts } from "./list.ts";

test("edge scrolling ramps in both directions, stops in the middle and caps outside", () => {
  assert.equal(edgeSpeed(0, 50, 350), -0.6);
  assert.equal(edgeSpeed(68, 50, 350), -0.3);
  assert.equal(edgeSpeed(200, 50, 350), 0);
  assert.equal(edgeSpeed(332, 50, 350), 0.3);
  assert.equal(edgeSpeed(500, 50, 350), 0.6);
  assert.equal(edgeSpeed(25, 0, 50), 0);
});

const mids = [10, 30, 50, 70];

test("the dragged item lands where its center has passed the others' middles", () => {
  assert.equal(listIndex(mids, 1, 30), 1, "still on its own spot");
  assert.equal(listIndex(mids, 1, 55), 2, "past the third item");
  assert.equal(listIndex(mids, 1, 5), 0, "above the first");
  assert.equal(listIndex(mids, 0, 99), 3, "below the last");
});

test("only the items between the old and new spot step aside, toward the gap", () => {
  assert.deepEqual(listShifts(4, 1, 3, 20), [0, 0, -20, -20]);
  assert.deepEqual(listShifts(4, 2, 0, 20), [20, 20, 0, 0]);
  assert.deepEqual(listShifts(4, 2, 2, 20), [0, 0, 0, 0]);
});

test("over another list the spot is the number of middles above the pointer", () => {
  assert.equal(insertionIndex(mids, 0), 0);
  assert.equal(insertionIndex(mids, 40), 2);
  assert.equal(insertionIndex(mids, 99), 4);
});
