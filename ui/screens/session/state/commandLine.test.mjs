import assert from "node:assert/strict";
import test from "node:test";
import { afterInput, entered, lineEdit, oneLine, suggest } from "./commandLine.ts";
import { inputQueue, joined } from "./inputQueue.ts";

const at = (text, cursor = [...text].length) => ({ text, cursor });
const key = (key, mods = {}) => ({ Key: { key, ctrl: false, alt: false, shift: false, ...mods } });

test("an edit of the field makes the shell's line read the same, wherever its cursor is", () => {
  const texts = ["", "cargo", "cargo run", "car run", "한글 ls", "한 ls", "👍 ok", "aaaa", "aa"];
  for (const from of texts) for (const to of texts) for (let cursor = 0; cursor <= [...from].length; cursor++) {
    const line = at(from, cursor), edit = lineEdit(line, to);
    assert.equal(edit ? afterInput(line, edit).text : from, to, `${from} -> ${to} from ${cursor}`);
  }
  assert.deepEqual(lineEdit(at("ca"), "car"), { Text: "r" });
  assert.deepEqual(lineEdit(at("하"), "한"), { Edit: { shift: 0, erase: 1, text: "한" } });
  assert.deepEqual(lineEdit(at("abc"), "xabc"), { Edit: { shift: -3, erase: 0, text: "x" } });
});

test("keys move the line as the shell does, and what only the shell knows is left to it", () => {
  assert.deepEqual(afterInput(at("abc", 1), key("Delete")), at("ac", 1));
  assert.deepEqual(afterInput(at("abc", 1), key("Backspace")), at("bc", 0));
  assert.deepEqual(afterInput(at("abc", 0), key("Backspace")), at("abc", 0));
  assert.deepEqual(afterInput(at("abc"), key("c", { ctrl: true })), at(""));
  for (const input of [key("Tab"), key("ArrowUp"), key("r", { ctrl: true }), { Paste: "a\nb" }]) assert.equal(afterInput(at("a"), input), null);
  assert.deepEqual(afterInput(at("a"), { Resize: { cols: 1, rows: 1 } }), at("a"));
  assert.equal(entered(at("ls", 0), key("Enter")), "ls");
  assert.equal(entered(at("ls"), key("a")), null);
  assert.equal(entered(at(""), { Submit: "ls" }), "ls");
  assert.equal(oneLine("a\r\n\tb"), "a b");
});

test("the newest command that starts with what is typed comes first", () => {
  const history = ["cargo test", "git commit", "cargo tauri dev", "ls"];
  assert.deepEqual(suggest(history, "c"), ["cargo tauri dev", "cargo test", "git commit"]);
  assert.deepEqual(suggest(history, "LS"), ["ls"]);
  assert.deepEqual(suggest(history, "ls"), []);
  assert.deepEqual(suggest(history, ""), [...history].reverse());
});

test("joined typing does what it did one by one", () => {
  const inputs = [{ Text: "ab" }, { Text: "한" }, { Edit: { shift: 0, erase: 1, text: "글" } }, { Edit: { shift: 0, erase: 3, text: "" } }, { Edit: { shift: -1, erase: 1, text: "x" } }];
  for (const a of inputs) for (const b of inputs) {
    const both = joined(a, b);
    if (b.Edit?.shift) { assert.equal(both, null); continue; }
    assert.deepEqual(afterInput(at("abcdef", 5), both), afterInput(afterInput(at("abcdef", 5), a), b));
  }
  assert.equal(joined({ Text: "a" }, key("Enter")), null);
  assert.equal(joined({ Text: "a\n" }, { Text: "b" }), null);
});

test("the queue joins what waits and keeps the order", async () => {
  const sent = [];
  const queue = inputQueue(async input => { sent.push(input); await new Promise(done => setTimeout(done, 5)); return true; });
  await Promise.all([queue(key("Escape")), queue({ Text: "l" }), queue({ Text: "x" }), queue({ Edit: { shift: 0, erase: 1, text: "s" } }), queue(key("Enter")), queue({ Text: "a" })]);
  assert.deepEqual(sent, [key("Escape"), { Text: "ls" }, key("Enter"), { Text: "a" }]);
});
