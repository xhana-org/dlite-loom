import test from "node:test";
import assert from "node:assert/strict";
import { versionOrder } from "./versionOrder.ts";

test("a version comes after what led up to it, and numbers go by size", () => {
  const rising = ["0.9.1-alpha", "0.9.1-alpha.1", "0.9.1-alpha.2", "0.9.1-alpha.10", "0.9.1-alpha.beta", "0.9.1-beta", "0.9.1", "0.9.2-alpha", "0.9.2", "0.10.0", "1.0.0"];
  rising.forEach((a, i) => rising.forEach((b, j) => assert.equal(Math.sign(versionOrder(a, b)), Math.sign(i - j), `${a} ${b}`)));
  assert.equal(versionOrder("0.9.1-alpha+dev.0a1b2c3d", "0.9.1-alpha"), 0);
  assert.equal(versionOrder("0.9.1+dev.0a1b2c3d", "0.9.1"), 0);
  assert.ok(versionOrder("0.9.1-alpha+dev.0a1b2c3d", "0.9.1") < 0);
});
