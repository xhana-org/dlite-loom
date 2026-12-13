import { test } from "node:test";
import assert from "node:assert/strict";
import { chatKey } from "./chatKeys.ts";

const key = (key, mods = {}) => ({ key, shiftKey:false, ctrlKey:false, altKey:false, metaKey:false, ...mods });

test("a menu takes the arrows, Esc and Enter even with a draft in the composer", () => {
  for (const name of ["ArrowUp","ArrowDown","ArrowLeft","ArrowRight","Escape","Enter"])
    assert.equal(chatKey(key(name), true), "agent", name);
  assert.equal(chatKey(key("a"), true), "draft");
  assert.equal(chatKey(key("Enter", { shiftKey:true }), true), "draft");
});

test("with no menu, arrows edit the draft and Enter sends it", () => {
  assert.equal(chatKey(key("ArrowUp"), false), "draft");
  assert.equal(chatKey(key("Enter"), false), "send");
  assert.equal(chatKey(key("Escape"), false), "agent");
});
