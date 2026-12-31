import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { decodeSpans } from "./syntaxKinds.ts";
import { paintSyntaxBlock, paintSyntaxLine } from "./syntaxHighlightDom.ts";

describe("decodeSpans", () => {
  it("reads the host's flat [start, end, kind] triples per line, the kind by its place in SYNTAX_KINDS", () => {
    assert.deepEqual(decodeSpans([[0, 5, 4, 12, 22, 1], [], [3, 15, 2]]), [
      [{ start: 0, end: 5, kind: "keyword" }, { start: 12, end: 22, kind: "string" }],
      [],
      [{ start: 3, end: 15, kind: "comment" }],
    ]);
  });

  it("leaves out a kind it does not know", () => {
    assert.deepEqual(decodeSpans([[0, 1, 99, 1, 2, 6]]), [[{ start: 1, end: 2, kind: "function" }]]);
  });
});

describe("syntaxHighlightDom (CSS.highlights path)", () => {
  it("registers StaticRanges into CSS.highlights and removes them on cleanup", () => {
    const registry = new Map();
    class FakeHighlight extends Set {}
    class FakeStaticRange {
      constructor(init) {
        Object.assign(this, init);
      }
    }
    const prevCSS = globalThis.CSS;
    const prevHighlight = globalThis.Highlight;
    const prevStaticRange = globalThis.StaticRange;
    const prevNode = globalThis.Node;

    globalThis.CSS = { highlights: registry };
    globalThis.Highlight = FakeHighlight;
    globalThis.StaticRange = FakeStaticRange;
    globalThis.Node = { TEXT_NODE: 3 };

    const makeEl = () => {
      const el = {
        childNodes: [],
        get firstChild() { return this.childNodes[0] ?? null; },
        set textContent(v) {
          this.childNodes = [{ nodeType: 3, nodeValue: v }];
        },
      };
      return el;
    };

    try {
      const lineEl = makeEl();
      const cleanupLine = paintSyntaxLine(lineEl, "const x = 1;", [
        { start: 0, end: 5, kind: "keyword" },
        { start: 10, end: 11, kind: "constant" },
      ]);
      assert.equal(lineEl.childNodes.length, 1);
      assert.equal(registry.get("syn-keyword")?.size, 1);
      assert.equal(registry.get("syn-constant")?.size, 1);
      cleanupLine?.();
      assert.equal(registry.get("syn-keyword")?.size, 0);
      assert.equal(registry.get("syn-constant")?.size, 0);

      const blockEl = makeEl();
      const cleanupBlock = paintSyntaxBlock(blockEl, "let a = 1;\nreturn a;", [
        [{ start: 0, end: 3, kind: "keyword" }],
        [{ start: 0, end: 6, kind: "keyword" }],
      ]);
      const ranges = [...registry.get("syn-keyword")];
      assert.equal(ranges.length, 2);
      assert.deepEqual(
        ranges.map(r => [r.startOffset, r.endOffset]),
        [[0, 3], [11, 17]],
      );
      cleanupBlock?.();
      assert.equal(registry.get("syn-keyword")?.size, 0);

      const cleanupWindow = paintSyntaxBlock(blockEl, "let a = 1;\nreturn a;\nconst b = 2;", [
        [{ start: 0, end: 3, kind: "keyword" }],
        [{ start: 0, end: 6, kind: "keyword" }],
        [{ start: 0, end: 5, kind: "keyword" }],
      ], [1, 2]);
      const windowRanges = [...registry.get("syn-keyword")];
      assert.deepEqual(
        windowRanges.map(r => [r.startOffset, r.endOffset]),
        [[11, 17]],
      );
      cleanupWindow?.();
      assert.equal(registry.get("syn-keyword")?.size, 0);
    } finally {
      globalThis.CSS = prevCSS;
      globalThis.Highlight = prevHighlight;
      globalThis.StaticRange = prevStaticRange;
      globalThis.Node = prevNode;
    }
  });
});
