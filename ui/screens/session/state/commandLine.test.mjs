import assert from "node:assert/strict";
import test from "node:test";
import { afterInput, lineEdit, oneLine, suggest } from "./commandLine.ts";

const at = (text, cursor = [...text].length) => ({ text, cursor });
const key = (key, mods = {}) => ({ Key: { key, ctrl: false, alt: false, shift: false, ...mods } });

test("an edit of the field makes the shell's line read the same, wherever its cursor is", () => {
  const texts = ["", "cargo", "cargo run", "car run", "한글 ls", "한 ls", "👍 ok", "aaaa", "aa"];
  for (const from of texts) for (const to of texts) for (let cursor = 0; cursor <= [...from].length; cursor++) {
    for (let caret = 0; caret <= [...to].length; caret++) {
      // The text, then the cursor where the edit alone does not leave it.
      let line = at(from, cursor);
      for (let i = 0; i < 2; i++) { const edit = lineEdit(line, to, caret); if (edit) line = afterInput(line, edit); }
      assert.deepEqual(line, at(to, caret), `${from} -> ${to} from ${cursor} to ${caret}`);
    }
  }
  // Which of two equal letters was typed shows in the cursor alone.
  assert.deepEqual(lineEdit(at("aa", 1), "aaa", 2), { Text: "a" });
  assert.deepEqual(lineEdit(at("ca"), "car"), { Text: "r" });
  assert.deepEqual(lineEdit(at("하"), "한"), { Edit: { shift: 0, erase: 1, text: "한" } });
  assert.deepEqual(lineEdit(at("abc"), "xabc", 1), { Edit: { shift: -3, erase: 0, text: "x" } });
});

test("keys move the line as the shell does, and what only the shell knows is left to it", () => {
  assert.deepEqual(afterInput(at("abc", 1), key("Delete")), at("ac", 1));
  assert.deepEqual(afterInput(at("abc", 1), key("Backspace")), at("bc", 0));
  assert.deepEqual(afterInput(at("abc", 0), key("Backspace")), at("abc", 0));
  assert.deepEqual(afterInput(at("abc"), key("c", { ctrl: true })), at(""));
  for (const input of [key("Tab"), key("ArrowUp"), key("r", { ctrl: true }), { Paste: "a\nb" }]) assert.equal(afterInput(at("a"), input), null);
  assert.deepEqual(afterInput(at("a"), { Resize: { cols: 1, rows: 1 } }), at("a"));
  assert.deepEqual(afterInput(at("ls"), key("Enter")), at(""));
  assert.equal(oneLine("a\r\n\tb"), "a b");
});

test("the newest command that starts with what is typed comes first", () => {
  const history = ["cargo test", "git commit", "cargo tauri dev", "ls"];
  assert.deepEqual(suggest(history, "c"), ["cargo tauri dev", "cargo test", "git commit"]);
  assert.deepEqual(suggest(history, "LS"), ["ls"]);
  assert.deepEqual(suggest(history, "ls"), []);
  assert.deepEqual(suggest(history, ""), [...history].reverse());
});
