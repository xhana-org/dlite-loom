import assert from "node:assert/strict";
import test from "node:test";
import {
  isDescendantPath,
  pruneMissingUnderParent,
  removePathAndDescendants,
} from "./folderTreeState.ts";

test("isDescendantPath handles Windows and POSIX paths without false prefix matches", () => {
  assert.equal(isDescendantPath("E:\\Projects\\App\\src", "E:\\Projects\\App"), true);
  assert.equal(isDescendantPath("E:\\Projects\\App2", "E:\\Projects\\App"), false);
  assert.equal(isDescendantPath("E:\\Projects\\App", "E:\\Projects\\App"), false);
  assert.equal(isDescendantPath("C:\\Users\\Me", "C:\\"), true);
  assert.equal(isDescendantPath("/home/user/src", "/home/user"), true);
  assert.equal(isDescendantPath("/home/user2", "/home/user"), false);
  assert.equal(isDescendantPath("/home/user", "/"), true);
});

test("removePathAndDescendants removes target and nested children only", () => {
  const initial = new Set([
    "E:\\App\\src",
    "E:\\App\\src\\ui",
    "E:\\App\\src\\ui\\views",
    "E:\\App\\src2",
    "E:\\App\\docs",
  ]);
  const next = removePathAndDescendants(initial, "E:\\App\\src");
  assert.deepEqual([...next], ["E:\\App\\src2", "E:\\App\\docs"]);
  assert.equal(removePathAndDescendants(next, "E:\\App\\missing"), next);
});

test("pruneMissingUnderParent keeps existing folders and drops deleted ones with descendants", () => {
  const initial = new Set([
    "E:\\App\\ui",
    "E:\\App\\ui\\screens",
    "E:\\App\\deleted",
    "E:\\App\\deleted\\nested",
    "E:\\Other\\keep",
  ]);
  const next = pruneMissingUnderParent(initial, "E:\\App", ["E:\\App\\ui", "E:\\App\\new_dir"]);
  assert.deepEqual([...next], ["E:\\App\\ui", "E:\\App\\ui\\screens", "E:\\Other\\keep"]);
});

test("pruneMissingUnderParent returns same reference when nothing was pruned", () => {
  const initial = new Set(["E:\\App\\ui", "E:\\App\\ui\\screens"]);
  const next = pruneMissingUnderParent(initial, "E:\\App", ["E:\\App\\ui", "E:\\App\\docs"]);
  assert.equal(next, initial);
});
