import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { tokensToSpans } from "./codeHighlight.ts";
import { paintSyntaxBlock, paintSyntaxLine } from "./syntaxHighlightDom.ts";

describe("tokensToSpans", () => {
  it("drops default foreground/punctuation and merges adjacent spans of the same kind", () => {
    const result = tokensToSpans([
      [
        { content: "const", color: "var(--shiki-token-keyword)" },
        { content: " ", color: "var(--shiki-foreground)" },
        { content: "msg", color: "var(--shiki-foreground)" },
        { content: " = ", color: "var(--shiki-token-punctuation)" },
        { content: "\"hi", color: "var(--shiki-token-string)" },
        { content: " there\"", color: "var(--shiki-token-string-expression)" },
        { content: ";", color: "var(--shiki-token-punctuation)" },
      ],
    ]);
    assert.deepEqual(result, [
      [
        { start: 0, end: 5, kind: "keyword" },
        { start: 12, end: 22, kind: "string" },
      ],
    ]);
  });

  it("drops whitespace-only tokens unless continuing an active span", () => {
    const result = tokensToSpans([
      [
        { content: "   ", color: "var(--shiki-token-comment)" },
        { content: "// note", color: "var(--shiki-token-comment)" },
        { content: " ", color: "var(--shiki-token-comment)" },
        { content: "more", color: "var(--shiki-token-comment)" },
      ],
    ]);
    assert.deepEqual(result, [
      [{ start: 3, end: 15, kind: "comment" }],
    ]);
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
    } finally {
      globalThis.CSS = prevCSS;
      globalThis.Highlight = prevHighlight;
      globalThis.StaticRange = prevStaticRange;
      globalThis.Node = prevNode;
    }
  });
});
