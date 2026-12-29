import assert from "node:assert/strict";
import test from "node:test";
import { buildFileTree } from "./fileTree.ts";

const file = (path, opts = {}) => ({
  path,
  from: opts.from ?? null,
  change: opts.change ?? "modified",
  added: "added" in opts ? opts.added : 0,
  removed: "removed" in opts ? opts.removed : 0,
  binary: opts.binary ?? false,
});

test("compacts single-child folder chains and aggregates +/- stats recursively", () => {
  const tree = buildFileTree([
    file("ui/screens/git/Git.tsx", { added: 10, removed: 2 }),
    file("ui/screens/git/Stack.tsx", { added: 5, removed: 3 }),
    file("ui/screens/session/chat/StartPanel.tsx", { added: 2, removed: 1 }),
    file("README.md", { added: 1, removed: 0 }),
  ]);

  assert.equal(tree.length, 2);
  const rootFolder = tree[0];
  assert.equal(rootFolder.kind, "folder");
  assert.equal(rootFolder.name, "ui/screens");
  assert.equal(rootFolder.id, "ui/screens");
  assert.equal(rootFolder.added, 17);
  assert.equal(rootFolder.removed, 6);
  assert.equal(rootFolder.fileCount, 3);
  assert.equal(rootFolder.hasStats, true);

  assert.equal(rootFolder.children.length, 2);
  const gitFolder = rootFolder.children[0];
  assert.equal(gitFolder.kind, "folder");
  assert.equal(gitFolder.name, "git");
  assert.equal(gitFolder.added, 15);
  assert.equal(gitFolder.removed, 5);
  assert.equal(gitFolder.fileCount, 2);

  const chatFolder = rootFolder.children[1];
  assert.equal(chatFolder.kind, "folder");
  assert.equal(chatFolder.name, "session/chat");
  assert.equal(chatFolder.added, 2);
  assert.equal(chatFolder.removed, 1);

  const readme = tree[1];
  assert.equal(readme.kind, "file");
  assert.equal(readme.name, "README.md");
});

test("handles binary files, null stats, and same-folder vs cross-folder renames", () => {
  const tree = buildFileTree([
    file("assets/logo.png", { binary: true, added: null, removed: null }),
    file("src/b.ts", { from: "src/a.ts", change: "renamed", added: 3, removed: 1 }),
    file("src/sub/d.ts", { from: "other/c.ts", change: "renamed", added: 1, removed: 0 }),
  ]);

  const assets = tree[0];
  assert.equal(assets.kind, "folder");
  assert.equal(assets.hasStats, false);
  assert.equal(assets.added, 0);
  assert.equal(assets.removed, 0);

  const src = tree[1];
  assert.equal(src.kind, "folder");
  assert.equal(src.added, 4);
  assert.equal(src.removed, 1);
  assert.deepEqual(src.paths, ["other/c.ts", "src/sub/d.ts", "src/a.ts", "src/b.ts"]);
  const sub = src.children[0];
  assert.equal(sub.kind, "folder");
  assert.equal(sub.children[0].name, "d.ts");
  assert.equal(src.children[1].name, "a.ts → b.ts");
});

test("a folder given as one stays a single row and counts the files in it", () => {
  const file = (path, inside = null) => ({ path, from: null, change: "untracked", added: null, removed: null, binary: false, inside });
  const [app, top] = buildFileTree([file("app/node_modules/", 20000), file("app/a.ts"), file("out/", 300)]);
  assert.equal(app.fileCount, 20001);
  assert.deepEqual(app.children.map(c => c.name), ["a.ts", "node_modules/"]);
  assert.deepEqual([top.kind, top.name], ["file", "out/"]);
});
