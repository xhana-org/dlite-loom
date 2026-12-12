import { test } from "node:test";
import assert from "node:assert/strict";
import { assemble, buildGraphCanvasMenu, buildGraphNodeMenu, buildSidebarMenu, buildTabMenu, buildTerminalMenu, buildWorkspaceMenu, GRAPH_KEYS } from "./index.ts";
import { chordLabel } from "../shortcuts.ts";

const entry = (id) => () => ({ id, label: id });
const none = () => null;
const ids = (entries) => entries.map((e) => (e.separatorBefore ? "|" : "") + e.id);

test("assemble drops leading, trailing and doubled separators", () => {
  const specs = { a: entry("a"), b: entry("b"), c: entry("c") };
  assert.deepEqual(ids(assemble(["|", "a", "|", "|", "b", "|"], specs, {})), ["a", "|b"]);
  assert.deepEqual(ids(assemble(["a", "b", "|", "c"], specs, {})), ["a", "b", "|c"]);
});

test("assemble omits null entries and the separators they leave empty", () => {
  const specs = { a: entry("a"), gone: none, c: entry("c") };
  assert.deepEqual(ids(assemble(["a", "|", "gone", "|", "c"], specs, {})), ["a", "|c"]);
  assert.deepEqual(ids(assemble(["gone", "|", "c"], specs, {})), ["c"]);
  assert.deepEqual(assemble(["gone", "|", "gone"], specs, {}), []);
});

test("assemble passes the context and leaves spec results unmarked", () => {
  const made = { id: "x", label: "x" };
  const specs = { x: (ctx) => (ctx.show ? made : null), y: entry("y") };
  assert.deepEqual(assemble(["x"], specs, { show: false }), []);
  const [first, second] = assemble(["y", "|", "x"], specs, { show: true });
  assert.equal(first.separatorBefore, undefined);
  assert.equal(second.separatorBefore, true);
  assert.equal(made.separatorBefore, undefined);
});

const calls = [];
const handlers = new Proxy({}, { get: (_, name) => (...args) => calls.push([name, ...args]) });

test("graph menus call the screen handlers with their target", () => {
  const node = buildGraphNodeMenu({ id: "role-1", handlers });
  assert.deepEqual(ids(node), ["edit", "connect-from", "|delete"]);
  calls.length = 0;
  node.forEach((e) => e.run());
  assert.deepEqual(calls, [["edit", "role-1"], ["connectFrom", "role-1"], ["remove"]]);
  assert.equal(node[2].keys, chordLabel(GRAPH_KEYS.remove[0]));

  const canvas = buildGraphCanvasMenu({ kinds: ["Role", "Model"], handlers });
  assert.deepEqual(ids(canvas), ["add", "|select-all", "|fit", "zoom-in", "zoom-out"]);
  calls.length = 0;
  canvas[0].submenu.forEach((e) => e.run());
  assert.deepEqual(calls, [["add", "Role"], ["add", "Model"]]);
  assert.deepEqual(ids(buildGraphCanvasMenu({ kinds: [], handlers })), ["select-all", "|fit", "zoom-in", "zoom-out"]);
});

test("terminal copy appears only with selected text", () => {
  assert.deepEqual(ids(buildTerminalMenu({ selectedText: "", body: {} })), ["select-all-text"]);
  assert.deepEqual(ids(buildTerminalMenu({ selectedText: "ls", body: {} })), ["copy-text", "select-all-text"]);
});

test("workspace and tab chip menus follow their target and limits", () => {
  const ws = { id: "w1", hasFolder: false, collapsed: false, canAddTab: true, onlyOne: true, tabs: 2, handlers };
  assert.deepEqual(ids(buildWorkspaceMenu(ws)), ["new-tab", "|rename-workspace", "choose-folder", "toggle-chips"]);
  const full = buildWorkspaceMenu({ ...ws, hasFolder: true, collapsed: true, canAddTab: false, onlyOne: false });
  assert.deepEqual(ids(full), ["rename-workspace", "choose-folder", "clear-folder", "toggle-chips", "|close-workspace"]);
  assert.equal(full[3].label, "탭 펼치기");
  calls.length = 0;
  full.forEach((e) => e.run());
  assert.deepEqual(calls, [["rename", "w1"], ["chooseFolder", "w1"], ["clearFolder", "w1"], ["toggle", "w1"], ["closeWorkspace", "w1"]]);

  assert.deepEqual(ids(buildTabMenu({ id: "t1", hasOthers: false, handlers })), ["rename-tab", "|close-tab"]);
  const tab = buildTabMenu({ id: "t1", hasOthers: true, handlers });
  calls.length = 0;
  tab.forEach((e) => e.run());
  assert.deepEqual(calls, [["rename", "t1"], ["closeTab", "t1"], ["closeOtherTabs", "t1"]]);

  assert.deepEqual(ids(buildSidebarMenu({ canAdd: true, handlers })), ["add-workspace-folder", "add-workspace-blank"]);
  assert.deepEqual(buildSidebarMenu({ canAdd: false, handlers }), []);
});

test("chord labels", () => {
  assert.equal(chordLabel("Mod+KeyA"), "Ctrl+A");
  assert.equal(chordLabel("Mod+Equal"), "Ctrl+=");
  assert.equal(chordLabel("Mod+Minus"), "Ctrl+-");
  assert.equal(chordLabel("Mod+Digit0"), "Ctrl+0");
  assert.equal(chordLabel("Delete"), "Del");
});
