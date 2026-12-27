import assert from "node:assert/strict";
import test from "node:test";
import { buildTree } from "./gitTree.ts";

const commit = (oid, ...parents) => ({
  key: { kind: "commit", oid },
  commit: { parents, short: oid, subject: oid, author: "test", time: 0 },
});
const overview = {
  head: { branch: "main", oid: "merge" },
  branches: [
    { name: "main", current: true, oid: "merge" },
    { name: "not-loaded", oid: "other" },
    { name: "feature", oid: "side" },
    { name: "alias", oid: "side" },
  ],
};
const history = [commit("merge", "left", "side"), commit("side", "base"), commit("left", "base"), commit("base")];

test("a side label follows its tip across page boundaries and branch reordering", () => {
  const partial = buildTree(overview, history.slice(0, 1), true);
  assert.equal(partial.nodes[0].sideTag, undefined);
  assert.equal(partial.branches.length, 0);
  for (const branches of [overview.branches, [...overview.branches].reverse()]) {
    const tree = buildTree({ ...overview, branches }, history, true);
    const tagged = tree.nodes.filter(n => n.sideTag);
    assert.deepEqual(tagged.map(n => n.oid), ["side"]);
    assert.deepEqual(tagged[0].sideTag.name.split(", ").sort(), ["alias", "feature"]);
  }
});

test("merge lanes join at the real ancestor in either topological order", () => {
  for (const layers of [history, [history[0], history[2], history[1], history[3]]]) {
    const tree = buildTree(overview, layers, true);
    const { merge, side, left, base } = Object.fromEntries(tree.nodes.map(n => [n.oid, n]));
    assert.equal(merge.x, left.x);
    assert.equal(merge.x, base.x);
    assert.notEqual(merge.x, side.x);
    assert.equal(tree.branches.length, 2);
    assert.ok(tree.branches.some(b => b.d.startsWith("M " + side.x + " " + side.y + " ") && b.d.endsWith(" " + base.x + " " + base.y)));
  }
});

test("appending history preserves the identifiers of visible rows and merge edges", () => {
  const before = buildTree(overview, history.slice(0, 3), false);
  const after = buildTree(overview, history, false);
  assert.deepEqual(before.nodes.map(n => n.id), after.nodes.slice(0, 3).map(n => n.id));
  assert.deepEqual(before.branches.map(b => b.id), ["merge:side"]);
  assert.deepEqual(after.branches.map(b => b.id), ["merge:side", "side:base"]);
});

test("a linear history has no side paths even with unrelated branch names", () => {
  const tree = buildTree(overview, [commit("merge", "base"), commit("base")], true);
  assert.equal(tree.branches.length, 0);
  assert.ok(tree.nodes.every(n => !n.sideTag));
  assert.equal(buildTree(overview, [], true).nodes.length, 1);
});
