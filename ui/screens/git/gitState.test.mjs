import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";
import { flush } from "solid-js";

const pages = [], reads = [];
globalThis.gitMock = {
  gitCommits(...args) { return new Promise((resolve, reject) => pages.push({ args, resolve, reject })); },
  gitOverview(folder) { return new Promise(resolve => reads.push({ folder, resolve })); },
};
const hooks = registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.endsWith("/gitState.ts") && id === "../../services/git") {
      return next("data:text/javascript,export const {gitCommits,gitOverview}=globalThis.gitMock", ctx);
    }
    return next(id, ctx);
  },
});
const {
  cancelHistoryPage, gitOverviews, historyScopeOf, layersWithHistory, loadingMoreScope,
  loadMoreCommits, prefetchGitOverview, publishGitOverview, readGitOverview,
} = await import("./gitState.ts");
hooks.deregister();

const commit = oid => ({ key: { kind: "commit", oid } });
const a = { root: "a", head: { branch: "main", oid: "a0" }, history_base: "base", more_commits: true, incoming: [],
  layers: [{ key: { kind: "unstaged" } }, commit("a0")] };

test("graph and stack share one page and a cancelled response cannot clear a newer request", async () => {
  const first = loadMoreCommits(a);
  await loadMoreCommits(a);
  assert.equal(pages.length, 1);
  const stale = pages.shift();
  assert.deepEqual(stale.args, ["a", "a0", "base", 1, 30]);
  cancelHistoryPage();
  const second = loadMoreCommits(a);
  stale.resolve({ layers: [commit("old")], more: false });
  await first;
  flush();
  assert.equal(loadingMoreScope(), historyScopeOf(a));
  assert.equal(layersWithHistory(a).layers.length, 2);
  pages.shift().resolve({ layers: [commit("a1")], more: true });
  await second;
  flush();
  assert.equal(loadingMoreScope(), null);
  assert.equal(layersWithHistory(a).layers[2].key.oid, "a1");
  const retry = loadMoreCommits(a);
  const pending = pages.shift();
  assert.equal(pending.args[3], 2);
  pending.reject("OFFLINE");
  await retry;
  flush();
  assert.equal(layersWithHistory(a).more, true);
  assert.equal(layersWithHistory({ ...a, history_base: "new" }).layers.length, 2);
});

test("branch label prefetch shares the active read and never overwrites a newer overview", async () => {
  prefetchGitOverview("a");
  const read = readGitOverview("a");
  assert.equal(reads.length, 1);
  publishGitOverview("a", a);
  reads.shift().resolve(null);
  await read;
  flush();
  assert.equal(gitOverviews().a, a);
});

test("the upstream's commits go between the working tree and HEAD", () => {
  const o = { ...a, root: "incoming", incoming: [commit("r0"), commit("r1")] };
  assert.deepEqual(layersWithHistory(o).layers.map(l => l.key.oid ?? l.key.kind), ["unstaged", "r0", "r1", "a0"]);
});
