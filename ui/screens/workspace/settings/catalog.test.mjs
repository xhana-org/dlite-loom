import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, parseCount } from "./catalog.ts";

test("parseCount takes whole numbers within limits", () => {
  const rule = { min:500, max:100000 };
  assert.equal(parseCount("5000", rule), 5000);
  assert.equal(parseCount(" 12,000 ", rule), 12000);
  assert.equal(parseCount("499", rule), null);
  assert.equal(parseCount("100001", rule), null);
  assert.equal(parseCount("5e3", rule), null);
  assert.equal(parseCount("-1", rule), null);
  assert.equal(parseCount("", rule), null);
});

test("each setting has one row", () => {
  const keys = GROUPS.flatMap(group => group.rows.map(row => row.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes("chat.historyLines"));
});
