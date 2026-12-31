import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchPathEntries, parsePathToken, resolveDirPath } from "./pathMatch.ts";

describe("parsePathToken", () => {
  it("parses relative path segments after `/`", () => {
    assert.deepEqual(parsePathToken("docs/u"), { prefix: "docs/", dir: "docs", query: "u" });
    assert.deepEqual(parsePathToken("docs/"), { prefix: "docs/", dir: "docs", query: "" });
    assert.deepEqual(parsePathToken("docs/ui/UI-"), { prefix: "docs/ui/", dir: "docs/ui", query: "UI-" });
  });

  it("parses paths embedded inside a sentence or multiline text", () => {
    assert.deepEqual(parsePathToken("이거 봐줘 docs/t"), { prefix: "이거 봐줘 docs/", dir: "docs", query: "t" });
    assert.deepEqual(parsePathToken("첫 줄\n참고: ./docs/u"), { prefix: "첫 줄\n참고: ./docs/", dir: "./docs", query: "u" });
  });

  it("ignores plain words without `/`, URLs, and leading single-slash commands", () => {
    assert.equal(parsePathToken("docs"), null);
    assert.equal(parsePathToken("https://example.com/a"), null);
    assert.equal(parsePathToken("/compact"), null);
    assert.equal(parsePathToken("/"), null);
  });
});

describe("resolveDirPath", () => {
  it("joins relative segments onto Windows and POSIX workspace roots", () => {
    assert.equal(resolveDirPath("E:\\Projects\\DliteLoom", "docs"), "E:\\Projects\\DliteLoom\\docs");
    assert.equal(resolveDirPath("E:\\Projects\\DliteLoom", "docs/ui"), "E:\\Projects\\DliteLoom\\docs\\ui");
    assert.equal(resolveDirPath("E:\\Projects\\DliteLoom", "./docs/../ui"), "E:\\Projects\\DliteLoom\\ui");
    assert.equal(resolveDirPath("/home/user/repo", "docs/ui"), "/home/user/repo/docs/ui");
  });

  it("keeps absolute paths and returns null for relative paths without a base directory", () => {
    assert.equal(resolveDirPath(null, "docs"), null);
    assert.equal(resolveDirPath(null, "E:/Projects"), "E:/Projects");
    assert.equal(resolveDirPath(null, "/etc/nginx"), "/etc/nginx");
  });
});

describe("matchPathEntries", () => {
  const entries = [
    { name: ".hidden", isDir: true },
    { name: "ui", isDir: true },
    { name: "temp", isDir: true },
    { name: "UI-Architecture.md", isDir: false },
  ];

  it("completes directory prefix and appends `/` on accept", () => {
    const parsed = parsePathToken("docs/u");
    assert.deepEqual(matchPathEntries("docs/u", parsed, entries), {
      typed: "docs/u",
      completion: "i",
      accepted: "docs/ui/",
    });

    const parsedTemp = parsePathToken("docs/t");
    assert.deepEqual(matchPathEntries("docs/t", parsedTemp, entries), {
      typed: "docs/t",
      completion: "emp",
      accepted: "docs/temp/",
    });
  });

  it("completes file prefix without trailing slash", () => {
    const parsed = parsePathToken("docs/ui/UI-");
    assert.deepEqual(matchPathEntries("docs/ui/UI-", parsed, entries), {
      typed: "docs/ui/UI-",
      completion: "Architecture.md",
      accepted: "docs/ui/UI-Architecture.md",
    });
  });

  it("prefers non-hidden entry right after `/` and stops on exact file match", () => {
    const afterSlash = parsePathToken("docs/");
    assert.equal(matchPathEntries("docs/", afterSlash, entries)?.completion, "ui");

    const exactDir = parsePathToken("docs/ui");
    assert.deepEqual(matchPathEntries("docs/ui", exactDir, entries), {
      typed: "docs/ui",
      completion: "/",
      accepted: "docs/ui/",
    });

    const exactFile = parsePathToken("docs/UI-Architecture.md");
    assert.equal(matchPathEntries("docs/UI-Architecture.md", exactFile, entries), null);
  });
});
