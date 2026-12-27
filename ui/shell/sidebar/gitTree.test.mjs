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

test("remote tips mark the commits shown, the upstream first and apart", () => {
  const remote = (name, oid) => ({ name, oid, remote: true });
  const tree = buildTree({
    head: { ...overview.head, upstream: "origin/main" },
    branches: [...overview.branches, remote("origin/a", "left"), remote("origin/main", "left"), remote("origin/b", "base"), remote("origin/far", "elsewhere")],
  }, history, true);
  assert.deepEqual(tree.nodes.filter(n => n.remote).map(n => [n.oid, n.remote]), [
    ["left", { names: "origin/main, origin/a", upstream: true }],
    ["base", { names: "origin/b", upstream: false }],
  ]);
  assert.ok(tree.nodes.every(n => !n.sideTag || !n.sideTag.name.includes("origin/")));
});

test("commits only the upstream has stand beside the trunk, which stays HEAD's", () => {
  const working = { key: { kind: "unstaged" }, commit: null, files: [] };
  const o = { head: { branch: "main", oid: "h", upstream: "origin/main" }, branches: [{ name: "origin/main", oid: "r1", remote: true }] };
  // Behind only, diverged, and behind with HEAD's own commits left out by the chosen base.
  for (const own of [[commit("h", "base"), commit("base")], [commit("h", "x"), commit("x", "base"), commit("base")], []]) {
    const fork = own.length === 3 ? "base" : "h";
    const tree = buildTree(o, [working, commit("r1", "r0"), commit("r0", fork), ...own], true);
    const head = tree.nodes[tree.headIdx], [work, r1, r0] = tree.nodes;
    assert.deepEqual([head.kind, tree.headIdx, head.x], ["head", 3, work.x]);
    assert.ok(r1.x > head.x && r0.x === r1.x);
    assert.equal(r1.remote.upstream, true);
    assert.deepEqual(tree.nodes.filter(n => n.kind === "head").length, 1);
    assert.ok(tree.branches.some(b => b.childIdx === 2 && b.d.endsWith(` ${fork === "h" ? head.y : tree.nodes.at(-1).y}`)));
    assert.equal(tree.workD, `M ${head.x} ${head.y} V ${work.y}`);
    assert.ok(r1.onRemote && r0.onRemote);
    assert.ok(tree.branches.filter(b => b.childIdx < tree.headIdx).every(b => b.remote));
  }
  assert.equal(buildTree(o, [commit("r1", "h"), commit("h")], true).workD, null);
});

test("trunk edges and nodes at or below the upstream commit are marked remote", () => {
  const linear = [commit("c3", "c2"), commit("c2", "c1"), commit("c1", "c0"), commit("c0")];
  const tree = buildTree({
    head: { branch: "main", oid: "c3", upstream: "origin/main" },
    branches: [
      { name: "main", current: true, oid: "c3", remote: false },
      { name: "origin/main", current: false, oid: "c1", remote: true },
    ],
  }, linear, true);
  assert.deepEqual(tree.trunkEdges.map(e => [e.id, e.remote]), [
    ["c3:c2", false],
    ["c2:c1", false],
    ["c1:c0", true],
  ]);
  assert.deepEqual(tree.nodes.map(n => [n.oid, !!n.onRemote]), [
    ["c3", false],
    ["c2", false],
    ["c1", true],
    ["c0", true],
  ]);
});
