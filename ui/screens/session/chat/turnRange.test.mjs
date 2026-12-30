import assert from "node:assert/strict";
import { test } from "node:test";
import { RAISE_TOP_RATIO, raisedClearanceRoom, raisedScrollTop } from "./turnRange.ts";

test("raisedScrollTop stays at 0 on empty or short conversations where nothing can be pushed", () => {
  assert.equal(raisedScrollTop(0, 800), 0);
  assert.equal(raisedScrollTop(8, 800), 0);
  assert.equal(raisedScrollTop(144, 800), 0);
});

test("raisedScrollTop positions the bubble at 82% viewport height (18% from top) when content exists above", () => {
  assert.equal(RAISE_TOP_RATIO, 0.18);
  assert.equal(raisedScrollTop(250, 800), 106);
  assert.equal(raisedScrollTop(2400, 800), 2256);
});

test("raisedClearanceRoom produces clearance whose maxScrollTop matches raisedScrollTop exactly", () => {
  const viewportHeight = 800;
  const padTop = 8;
  const padBottom = 32;
  const cqh100 = viewportHeight - padTop - padBottom; // 760
  const start = 2000;
  const turnHeight = 100;
  const clearanceOffsetTop = start + turnHeight;

  const expr = raisedClearanceRoom(start, clearanceOffsetTop, padTop, padBottom);
  assert.equal(expr, "calc(82cqh + -99.2px)");

  const clearanceHeight = 0.82 * cqh100 + -99.2;
  const scrollHeight = clearanceOffsetTop + clearanceHeight + padBottom;
  const maxScrollTop = scrollHeight - viewportHeight;
  assert.equal(maxScrollTop, raisedScrollTop(start, viewportHeight));
});

test("raisedClearanceRoom returns 0px when there is no raised turn", () => {
  assert.equal(raisedClearanceRoom(0, 100, 8, 32), "0px");
});
