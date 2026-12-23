import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJsonc } from "./jsonc.ts";

test("comments and trailing commas go, strings stay as written", () => {
  const text = `\uFEFF// head, with "quotes" and https://a.b
{
  /* block, } ] */
  "url": "https://a.b/c?x=//1", // after a value
  "path": "C:\\\\dir\\\\", "quote": "say \\"// hi\\" /* kept */",
  "list": [1, 2, /* last */ ],
  "text": ",] ,}",
}
// tail`;
  assert.deepEqual(parseJsonc(text), {
    url: "https://a.b/c?x=//1", path: "C:\\dir\\", quote: 'say "// hi" /* kept */', list: [1, 2], text: ",] ,}",
  });
  assert.equal(parseJsonc("42"), 42);
});

test("anything else malformed throws", () => {
  for (const text of ["", "{", '{"a": 1', '{"a": "x', "{a: 1}", "[1,,2]", "/* open", '{"a": 1 "b": 2}']) {
    assert.throws(() => parseJsonc(text), SyntaxError, text);
  }
});
