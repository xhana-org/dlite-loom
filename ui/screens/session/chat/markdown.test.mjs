import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLinkTarget, renderBlocks, renderMarkdown } from "./markdown.ts";

import { beside, linkPart, linkPath, slug, withFrontMatter } from "../preview/markdownFile.ts";

test("detectLinkTarget recognizes local paths and URLs while rejecting non-paths", () => {
  assert.deepEqual(detectLinkTarget("https://example.com/docs"), { kind: "url", target: "https://example.com/docs" });
  assert.deepEqual(detectLinkTarget("ui/screens/session/chat/Message.tsx"), { kind: "path", target: "ui/screens/session/chat/Message.tsx" });
  assert.deepEqual(detectLinkTarget("ui/screens/session/chat/Message.tsx:42:3"), { kind: "path", target: "ui/screens/session/chat/Message.tsx:42:3" });
  assert.deepEqual(detectLinkTarget("E:\\Projects\\DliteLoom\\ui\\app.ts"), { kind: "path", target: "E:\\Projects\\DliteLoom\\ui\\app.ts" });
  assert.deepEqual(detectLinkTarget("/E:/Projects/DliteLoom/ui/app.ts#L10-L20"), { kind: "path", target: "/E:/Projects/DliteLoom/ui/app.ts#L10-L20" });
  assert.deepEqual(detectLinkTarget("~/docs/notes.md"), { kind: "path", target: "~/docs/notes.md" });
  assert.deepEqual(detectLinkTarget("file:///E:/Projects/a.rs"), { kind: "path", target: "file:///E:/Projects/a.rs" });

  for (const nonPath of [
    "git diff ui/foo.ts",
    "const x = 1",
    "application/json",
    "input/output",
    "@lucide/solid",
    "v1.0/v2.0",
    "2026/12/17",
  ]) {
    assert.equal(detectLinkTarget(nonPath), null, `expected null for ${nonPath}`);
  }
});

test("renderMarkdown makes inline-code paths clickable without duplicating links inside anchors", () => {
  const inlineCode = renderMarkdown("Check `ui/screens/session/chat/Message.tsx:42` and `git status`.");
  assert.match(inlineCode, /<code data-link="ui\/screens\/session\/chat\/Message\.tsx:42" data-link-kind="path" tabindex="0" role="link"/);
  assert.match(inlineCode, /<code>git status<\/code>/);

  const nested = renderMarkdown("[`Message.tsx`](ui/screens/session/chat/Message.tsx)");
  assert.match(nested, /<a href="ui\/screens\/session\/chat\/Message\.tsx" data-link="ui\/screens\/session\/chat\/Message\.tsx" data-link-kind="path"/);
  assert.match(nested, /<code>Message\.tsx<\/code><\/a>/);
});

test("renderMarkdown linkifies plain-text local paths including leading-slash Windows drives", () => {
  const html = renderMarkdown("See /E:/Projects/DliteLoom/ui/app.ts:12, and ui/shared/tokens/theme.css.ts.");
  assert.match(html, /data-link="\/E:\/Projects\/DliteLoom\/ui\/app\.ts:12"/);
  assert.match(html, /data-link="ui\/shared\/tokens\/theme\.css\.ts"/);
  assert.match(html, /<\/a>, and /);
  assert.match(html, /<\/a>\.<\/p>/);
});

test("renderMarkdown parses file:// Markdown links and stops plain-text paths before closing parens + Korean particles", () => {
  const mdLink = renderMarkdown("명세([code-nav-gen2.md](file:///C:/Temp/code-nav-gen2.md))를 [TextEditor.tsx](file:///E:/Projects/TextEditor.tsx#L136-L143)에서 확인");
  assert.match(mdLink, /\(<a href="file:\/\/\/C:\/Temp\/code-nav-gen2\.md"[^>]*data-link="file:\/\/\/C:\/Temp\/code-nav-gen2\.md"[^>]*data-link-kind="path"[^>]*>code-nav-gen2\.md<\/a>\)를 /);
  assert.match(mdLink, /<a href="file:\/\/\/E:\/Projects\/TextEditor\.tsx#L136-L143"[^>]*data-link="file:\/\/\/E:\/Projects\/TextEditor\.tsx#L136-L143"[^>]*>TextEditor\.tsx<\/a>에서 확인/);

  const bare = renderMarkdown("(file:///E:/Projects/TextEditor.tsx#L136-L143)에서 확인 (E:/Projects/a.ts)를");
  assert.match(bare, /\(<a [^>]*data-link="file:\/\/\/E:\/Projects\/TextEditor\.tsx#L136-L143"[^>]*>file:\/\/\/E:\/Projects\/TextEditor\.tsx#L136-L143<\/a>\)에서 확인/);
  assert.match(bare, /\(<a [^>]*data-link="E:\/Projects\/a\.ts"[^>]*>E:\/Projects\/a\.ts<\/a>\)를/);
});

test("renderMarkdown preserves bold emphasis markup", () => {
  const html = renderMarkdown("This is **important** and ~~removed~~.");
  assert.match(html, /<strong>important<\/strong>/);
  assert.match(html, /<s>removed<\/s>/);
});

test("renderMarkdown handles pathological slash-heavy input without stalling", () => {
  const tricky = "a/".repeat(2000) + "notapath " + "///".repeat(500) + " ui/app.ts";
  const start = performance.now();
  const html = renderMarkdown(tricky);
  const elapsed = performance.now() - start;
  assert.match(html, /data-link="ui\/app\.ts"/);
  assert.ok(elapsed < 500, `took too long: ${elapsed}ms`);
});

test("a Markdown file's front matter is code, and its links go by where it lies", () => {
  assert.equal(withFrontMatter("---\nname: a\n---\n# T"), "~~~yaml\nname: a\n~~~\n\n# T");
  assert.equal(withFrontMatter("# T\n---\nx\n---\n"), "# T\n---\nx\n---\n");
  assert.equal(beside("E:\\p\\docs\\a.md", "../ui/./b.ts"), "E:\\p\\ui\\b.ts");
  assert.equal(beside("/p/docs/a.md", "img/x.png"), "/p/docs/img/x.png");
  assert.equal(beside("/p/a.md", "C:/x.md"), "C:/x.md");
  assert.equal(linkPath("%EA%B0%80.md#part"), "가.md");
  assert.equal(linkPart("#%EA%B0%80-b"), slug("가 B!"));
});

test("math owns its TeX before emphasis, linkification and Markdown escapes", () => {
  const html = renderMarkdown(String.raw`**값** $x_i * y * z$와 \(\frac{a}{b} + ui/app.ts\), ui/end.ts`);
  assert.match(html, /<strong>값<\/strong>/);
  assert.equal(html.match(/data-math="inline"/g)?.length, 2);
  assert.ok(html.includes(String.raw`\(\frac{a}{b} + ui/app.ts\)`));
  assert.doesNotMatch(html, /<em>|data-link="ui\/app.ts"/);
  assert.match(html, /data-link="ui\/end.ts"/);
  assert.match(renderMarkdown("$a < b > c$"), /a &lt; b &gt; c/);
});

test("both display delimiters preserve multiline math and surrounding Markdown", () => {
  for (const [open, close] of [["$$", "$$"], ["\\[", "\\]"]]) {
    const html = renderMarkdown(["start", open, "a", "", "- b", close, "**end**"].join("\n"));
    assert.match(html, /<p>start<\/p>/);
    assert.match(html, /data-math="display"/);
    assert.ok(html.includes("a\n\n- b"));
    assert.match(html, /<strong>end<\/strong>/);
    assert.match(renderMarkdown("> " + open + "x" + close), /<blockquote>\s*<span data-math="display"/);
  }
});

test("code, currency, escaped dollars and unfinished math stay ordinary Markdown", () => {
  for (const input of ["$5 and $10", "\\$5 or \\$10", "`$x$`", "$x", "$$x", "\\(x", "    $x$"]) {
    assert.doesNotMatch(renderMarkdown(input), /data-math/);
  }
  const html = renderMarkdown("~~~mermaid\ngraph LR\nA-->B[$x$]\n~~~\n\n~~~ts\nconst x = '$x$'\n~~~");
  assert.doesNotMatch(html, /data-math/);
  assert.match(html, /class="language-mermaid">graph LR\nA--&gt;B\[\$x\$\]/);
  assert.match(html, /class="language-ts"/);
});

test("a stray dollar cannot claim the contents of a code span", () => {
  const html = renderMarkdown("Cost $5, example `$x$`, result $y$.");
  assert.match(html, /<code>\$x\$<\/code>/);
  assert.equal(html.match(/data-math/g)?.length, 1);
});

test("renderBlocks gives the HTML of renderMarkdown at every length of a growing reply", () => {
  const reply = "# T\n\npara $x^2$, [ref] and `a/b.ts`\n\n- a\n\n- b\n  1. c\n\n> quote\n> more\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n" +
    "```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n$$\na\n\nb\n$$\n\nSetext\n===\n\n[link](ui/x.ts) **b**\n\n    indented\n\n---\n\n<b>raw</b>\n\n[ref]: https://e.com\n\nend";
  let grown;
  for (let n = 0; n <= reply.length; n++) {
    const text = reply.slice(0, n);
    assert.equal(renderBlocks(text).html.join(""), renderMarkdown(text));
    // Going on from the blocks of the shorter text parses only its end, to the same HTML.
    grown = renderBlocks(text, grown);
    assert.equal(grown.html.join(""), renderMarkdown(text), `at ${n}`);
  }
  for (const step of [3, 7, 40]) {
    let blocks;
    for (let n = 0; n <= reply.length; n += step) blocks = renderBlocks(reply.slice(0, n), blocks);
    blocks = renderBlocks(reply, blocks);
    assert.equal(blocks.html.join(""), renderMarkdown(reply));
  }
  // Only the last block, or an open display from where it opens, is left to parse again.
  assert.deepEqual((({ last, kept }) => [last, kept])(renderBlocks("a\n\nb\n\nc")), [6, 2]);
  assert.deepEqual((({ last, kept }) => [last, kept])(renderBlocks("x\n\n$$\na\n\nb")), [3, 1]);
  assert.equal(renderBlocks("[r]\n\n[r]: /a").kept, 0);
  const one = renderBlocks("one\n\ntwo");
  assert.deepEqual(one.html.slice(0, 1), renderBlocks("one\n\ntwo more", one).html.slice(0, 1));
  assert.equal(renderBlocks("one\r\n\r\ntwo\r\nthree", renderBlocks("one\r\n\r\ntwo")).html.join(""), renderMarkdown("one\r\n\r\ntwo\r\nthree"));
});
