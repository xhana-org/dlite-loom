import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  compileFileIconRules,
  isDefaultFileIcon,
  matchFileIcon,
  parseFileIconRules,
  serializeFileIconRules,
  suggestIconPattern,
} from "./fileIconRules.ts";

describe("fileIconRules", () => {
  it("resolves built-in exact names, compound suffixes, extensions, and folders", () => {
    const empty = compileFileIconRules({});
    assert.equal(matchFileIcon("E:\\Projects\\DliteLoom\\Cargo.toml", false, false, empty), "rust");
    assert.equal(matchFileIcon("ui/screens/FolderView.css.ts", false, false, empty), "vanilla-extract");
    assert.equal(matchFileIcon("ui/shared/codeHighlight.test.mjs", false, false, empty), "js-test");
    assert.equal(matchFileIcon("ui/shared/state/fileIcons.ts", false, false, empty), "ts");
    assert.equal(matchFileIcon("ui/shared/components/FileIcon.tsx", false, false, empty), "react-ts");
    assert.equal(matchFileIcon("E:\\Projects\\DliteLoom\\ui", true, false, empty), "folder-layout");
    assert.equal(matchFileIcon("E:\\Projects\\DliteLoom\\random", true, true, empty), "folder-open");
    assert.equal(matchFileIcon("E:\\Projects\\DliteLoom\\random", true, false, empty), "folder");
  });

  it("prioritizes more specific user glob rules regardless of key order", () => {
    const compiled = compileFileIconRules({
      "*.ts": "js",
      "*.css.ts": "markdown",
    });
    assert.equal(matchFileIcon("src/app.ts", false, false, compiled), "js");
    assert.equal(matchFileIcon("src/app.css.ts", false, false, compiled), "markdown");
  });

  it("distinguishes single folder (`src`) from folder subtree (`src/`)", () => {
    const single = compileFileIconRules({ src: "folder-assets" });
    assert.equal(matchFileIcon("E:\\repo\\src", true, false, single), "folder-assets");
    assert.equal(matchFileIcon("E:\\repo\\src\\nested", true, false, single), "folder");

    const subtree = compileFileIconRules({ "src/": "folder-assets" });
    assert.equal(matchFileIcon("E:\\repo\\src", true, false, subtree), "folder-assets");
    assert.equal(matchFileIcon("E:\\repo\\src\\nested\\deep", true, false, subtree), "folder-assets");
    assert.equal(matchFileIcon("E:\\repo\\src\\index.ts", false, false, subtree), "ts");
  });

  it("supports /regex/ rules and safely ignores invalid regex or malformed JSON", () => {
    assert.deepEqual(parseFileIconRules("not json"), {});
    assert.deepEqual(parseFileIconRules("[]"), {});
    const compiled = compileFileIconRules({ "/^readme/i": "file", "/[broken/": "ts", "/\\.custom$/": "go" });
    assert.equal(matchFileIcon("src/demo.custom", false, false, compiled), "go");
    assert.equal(serializeFileIconRules({}), "");
    assert.equal(serializeFileIconRules({ "*.ts": "ts" }), '{"*.ts":"ts"}');
  });

  it("suggests intuitive default one-line patterns for files and folders", () => {
    assert.equal(suggestIconPattern("ui/screens/FolderView.css.ts", false), "*.css.ts");
    assert.equal(suggestIconPattern("ui/shared/fileIcons.ts", false), "*.ts");
    assert.equal(suggestIconPattern("E:\\Projects\\Cargo.toml", false), "Cargo.toml");
    assert.equal(suggestIconPattern("E:\\Projects\\DliteLoom\\ui", true), "ui");
  });

  it("applies default:* fallback rules only to unmapped items and detects default icons", () => {
    const compiled = compileFileIconRules({
      "default:file": "text",
      "default:folder": "folder-blue",
      "default:folder-open": "folder-blue-outline",
    });
    assert.equal(isDefaultFileIcon("E:\\repo\\unmapped.unknownext", false, compiled), true);
    assert.equal(isDefaultFileIcon("E:\\repo\\app.ts", false, compiled), false);
    assert.equal(isDefaultFileIcon("E:\\repo\\random-dir", true, compiled), true);
    assert.equal(isDefaultFileIcon("E:\\repo\\ui", true, compiled), false);

    assert.equal(matchFileIcon("E:\\repo\\unmapped.unknownext", false, false, compiled), "text");
    assert.equal(matchFileIcon("E:\\repo\\app.ts", false, false, compiled), "ts");
    assert.equal(matchFileIcon("E:\\repo\\random-dir", true, false, compiled), "folder-blue");
    assert.equal(matchFileIcon("E:\\repo\\random-dir", true, true, compiled), "folder-blue-outline");
    assert.equal(matchFileIcon("E:\\repo\\ui", true, false, compiled), "folder-layout");
  });
});
