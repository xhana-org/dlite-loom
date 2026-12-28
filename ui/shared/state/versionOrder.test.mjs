import test from "node:test";
import assert from "node:assert/strict";
import { versionOrder } from "./versionOrder.ts";

test("versions stand in Semantic Versioning's order", () => {
  const rising = ["0.9.1-alpha", "0.9.1-alpha.1", "0.9.1-alpha.2", "0.9.1-alpha.10", "0.9.1-alpha.beta", "0.9.1-beta", "0.9.1", "0.9.2-alpha", "0.9.2", "0.10.0", "1.0.0"];
  rising.forEach((a, i) => rising.forEach((b, j) => assert.equal(Math.sign(versionOrder(a, b)), Math.sign(i - j), `${a} ${b}`)));
  assert.equal(versionOrder("1.0.0+a", "1.0.0+b"), 0);
});
