import test from "node:test";
import assert from "node:assert/strict";
import { latestOf, released, versionOrder } from "./versionOrder.ts";

const rising = (versions) => versions.forEach((a, i) => versions.forEach((b, j) =>
  assert.equal(Math.sign(versionOrder(a, b)), Math.sign(i - j), `${a} ${b}`)));

test("a release comes after its rc, its rc after its beta, its beta after its alpha", () => {
  rising(["1.0.2-alpha", "1.0.2-alpha.1", "1.0.2-alpha.2", "1.0.2-alpha.10", "1.0.2-alpha.beta", "1.0.2-beta", "1.0.2-beta.2", "1.0.2-beta.11", "1.0.2-rc.1", "1.0.2-rc.10", "1.0.2", "1.0.3-alpha", "1.0.10", "1.1.0", "2.0.0"]);
});

test("pre-release parts go by Semantic Versioning, not by the alphabet's end", () => {
  rising(["1.0.0-1", "1.0.0-2", "1.0.0-10", "1.0.0-RC", "1.0.0-alpha", "1.0.0-zeta", "1.0.0-zeta.x-y", "1.0.0"]);
});

test("what follows + says nothing of the order", () => {
  assert.equal(versionOrder("0.9.1-alpha+dev.0a1b2c3d", "0.9.1-alpha"), 0);
  assert.equal(versionOrder("0.9.1+dev.0a1b2c3d", "0.9.1"), 0);
  assert.ok(versionOrder("0.9.1-alpha+dev.0a1b2c3d", "0.9.1") < 0);
  assert.equal(released("0.9.1-alpha+dev.0a1b2c3d"), "0.9.1-alpha");
});

test("the latest of many", () => {
  assert.equal(latestOf(["1.0.2-beta.1", "1.0.2", "1.0.2-rc.3", "1.0.1"]), "1.0.2");
  assert.equal(latestOf([]), null);
});
