import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildCopyBlocks,
  buildReplyCopyBlocks,
  collectBlockItemIndices,
  collectSelectedCopyText,
  indexCopyBlocks,
  isSelectableItem,
} from "./copySelection.ts";
import { groupEntries } from "./toolFormat.ts";

test("buildCopyBlocks attaches collapsed one-line rows to the next expanded section", () => {
  const blocks = buildCopyBlocks([
    { itemIndex: 1, expanded: false }, // collapsed group
    { itemIndex: 2, expanded: true },  // expanded thought
    { itemIndex: 3, expanded: false }, // collapsed tool
    { itemIndex: 4, expanded: true },  // expanded thought
    { itemIndex: 5, expanded: true },  // reply message
    { itemIndex: 6, expanded: false }, // trailing collapsed tool
  ]);

  assert.deepEqual(blocks, [
    { blockId: 0, itemIndices: [1, 2] },
    { blockId: 1, itemIndices: [3, 4] },
    { blockId: 2, itemIndices: [5, 6] },
  ]);

  const indexed = indexCopyBlocks(blocks);
  assert.deepEqual(indexed.get(1), { blockId: 0, pos: "first" });
  assert.deepEqual(indexed.get(2), { blockId: 0, pos: "last" });
  assert.deepEqual(indexed.get(5), { blockId: 2, pos: "first" });
  assert.deepEqual(indexed.get(6), { blockId: 2, pos: "last" });
});

test("buildCopyBlocks bundles all items into one block when everything is collapsed", () => {
  const blocks = buildCopyBlocks([
    { itemIndex: 1, expanded: false },
    { itemIndex: 2, expanded: false },
  ]);
  assert.deepEqual(blocks, [{ blockId: 0, itemIndices: [1, 2] }]);
});

test("buildReplyCopyBlocks selects only message entries for the unified copy pipeline", () => {
  const entries = [
    { kind: "user", text: "질문" },
    { kind: "thought", text: "생각\n둘째 줄" },
    { kind: "message", text: "첫 단락\n둘째 줄" },
    { kind: "tool", id: "1", call: { title: "Read a", kind: "read", status: "completed" } },
    { kind: "message", text: "마무리\n- 항목 1\n- 항목 2" },
    { kind: "end", stop: "end_turn" },
  ];
  const items = groupEntries(entries);
  const replyBlocks = buildReplyCopyBlocks(items);
  assert.deepEqual(replyBlocks, [
    { blockId: 0, itemIndices: [2] },
    { blockId: 1, itemIndices: [4] },
  ]);
  assert.equal(
    collectSelectedCopyText(items, collectBlockItemIndices(replyBlocks)),
    "첫 단락\n둘째 줄\n\n마무리\n- 항목 1\n- 항목 2",
  );
});

test("collectSelectedCopyText preserves Markdown newlines and includes collapsed summaries", () => {
  const entries = [
    { kind: "user", text: "질문" },
    { kind: "tool", id: "1", call: { title: "Read a", kind: "read", status: "completed" } },
    { kind: "tool", id: "2", call: { title: "Read b", kind: "read", status: "completed" } },
    { kind: "thought", text: "라인 1\n라인 2" },
    { kind: "message", text: "응답 1\n\n```ts\nconst x = 1;\n```" },
    { kind: "end", stop: "end_turn" },
  ];
  const items = groupEntries(entries);
  assert.equal(isSelectableItem(items[0]), false); // user
  assert.equal(isSelectableItem(items[1]), true);  // group
  assert.equal(isSelectableItem(items[2]), true);  // thought
  assert.equal(isSelectableItem(items[3]), true);  // message
  assert.equal(isSelectableItem(items[4]), false); // end

  const selected = new Set([1, 2, 3]);
  const text = collectSelectedCopyText(items, selected);
  assert.equal(
    text,
    "완료 읽기 2 (2건)\n\n생각\n라인 1\n라인 2\n\n응답 1\n\n```ts\nconst x = 1;\n```",
  );
});
