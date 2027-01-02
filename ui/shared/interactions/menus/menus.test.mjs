import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assemble,
  buildChatFoldMenu,
  buildFileItemMenu,
  buildFolderEmptyMenu,
  buildFolderItemMenu,
  buildGitCommitMenu,
  buildGraphCanvasMenu,
  buildGraphNodeMenu,
  buildHostMenu,
  buildLauncherEmptyMenu,
  buildLauncherItemMenu,
  buildPresetCardMenu,
  buildPresetMenu,
  buildSidebarMenu,
  buildTabMenu,
  buildTerminalMenu,
  buildFooterMenu, buildPinMenu, buildViewMenu,
  buildWorkspaceMenu,
  GRAPH_KEYS,
} from "./index.ts";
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
  assert.deepEqual(ids(node), ["edit", "|delete"]);
  calls.length = 0;
  node.forEach((e) => e.run());
  assert.deepEqual(calls, [["edit", "role-1"], ["remove"]]);
  assert.equal(node[1].keys, chordLabel(GRAPH_KEYS.remove[0]));
  assert.deepEqual(ids(buildGraphNodeMenu({ id: "entry", fixed: true, native: true, handlers })), ["edit"]);
  const desktop = buildGraphNodeMenu({ id: "role-1", native: true, handlers });
  assert.deepEqual(ids(desktop), ["edit", "export-node", "|delete"]);
  calls.length = 0;
  desktop[1].run();
  assert.deepEqual(calls, [["exportNode", "role-1"]]);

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
  const ws = buildWorkspaceMenu({ id: "w1", onlyOne: false, manageable: true, handlers });
  assert.deepEqual(ids(ws), ["manage-sessions", "|close-workspace"]);
  assert.deepEqual(ws.map(e => [e.icon, e.label]), [["credit-card-x", "세션 정리"], ["close", "워크스페이스 닫기"]]);
  calls.length = 0;
  ws.forEach(e => e.run());
  assert.deepEqual(calls, [["manageSessions", "w1"], ["closeWorkspace", "w1"]]);
  const last = buildWorkspaceMenu({ id: "w1", onlyOne: true, manageable: false, handlers });
  assert.deepEqual(ids(last), ["close-workspace"]);
  assert.equal(last[0].disabled, true);
  assert.equal(last[0].run, undefined);

  const tab = buildTabMenu({ id: "t1", handlers });
  assert.deepEqual(ids(tab), ["close-tab", "delete-tab", "copy-id"]);
  assert.deepEqual(tab.map(e => [e.icon, e.label, e.keys]), [
    ["close", "닫기", undefined],
    ["trash", "세션 삭제", undefined],
    ["copy", "ID 복사", undefined],
  ]);
  assert.equal(tab[2].disabled, true);
  assert.equal(tab[2].run, undefined);
  calls.length = 0;
  tab[0].run();
  assert.deepEqual(calls, [["closeTab", "t1"]]);
  const shellTab = buildTabMenu({ id: "s1", noDelete: true, handlers });
  assert.deepEqual(ids(shellTab), ["close-tab", "copy-id"]);

  assert.deepEqual(ids(buildSidebarMenu({ canAdd: true, handlers })), ["add-workspace-folder", "add-workspace-blank"]);
  assert.deepEqual(buildSidebarMenu({ canAdd: false, handlers }), []);

  const plainHost = buildHostMenu({ hasAlias: false, handlers });
  assert.deepEqual(ids(plainHost), ["rename-host"]);
  const aliasedHost = buildHostMenu({ hasAlias: true, handlers });
  assert.deepEqual(ids(aliasedHost), ["rename-host", "reset-host-alias"]);
  calls.length = 0;
  aliasedHost.forEach(e => e.run());
  assert.deepEqual(calls, [["rename"], ["resetAlias"]]);
});

test("file browser folder, file, and empty menus match their target specs", () => {
  const folder = buildFolderItemMenu({ path: "E:\\proj", name: "proj", handlers });
  assert.deepEqual(ids(folder), ["copy-path", "rename", "change-icon", "add-to-workspace", "pin-to-home", "|copy", "cut", "|delete"]);
  calls.length = 0;
  folder.forEach(e => e.run());
  assert.deepEqual(calls, [
    ["copyPath", "E:\\proj"],
    ["rename", "E:\\proj"],
    ["changeIcon", "E:\\proj", "proj", true],
    ["addToWorkspace", "E:\\proj", "proj"],
    ["pinToHome", "E:\\proj", "proj"],
    ["copy", "E:\\proj"],
    ["cut", "E:\\proj"],
    ["remove", "E:\\proj", "proj", true],
  ]);

  const rootFolder = buildFolderItemMenu({ path: "E:\\", name: "E:\\", isRoot: true, handlers });
  assert.equal(rootFolder[0].disabled, undefined);
  assert.equal(rootFolder[1].disabled, true);
  assert.equal(rootFolder[5].disabled, true);

  const file = buildFileItemMenu({ path: "E:\\proj\\a.txt", name: "a.txt", handlers });
  assert.deepEqual(ids(file), ["copy-path", "rename", "change-icon", "pin-to-home", "|copy-file", "cut", "|delete"]);
  assert.equal(file[4].label, "파일 복사");

  const image = buildFileItemMenu({ path: "E:\\proj\\bg.png", name: "bg.png", isImage: true, handlers });
  assert.deepEqual(ids(image), ["copy-path", "rename", "change-icon", "pin-to-home", "set-home-background", "|copy-file", "cut", "|delete"]);

  calls.length = 0;
  const withTarget = buildFileItemMenu({
    path: "E:\\proj\\a.txt",
    name: "a.txt",
    openTarget: "main",
    handlers,
  });
  assert.deepEqual(ids(withTarget), ["copy-path", "rename", "change-icon", "pin-to-home", "|open-target", "|copy-file", "cut", "|delete"]);
  const openEntry = withTarget.find(e => e.id === "open-target");
  assert.equal(openEntry.submenu.length, 2);
  assert.equal(openEntry.submenu[0].checked, true);
  assert.equal(openEntry.submenu[1].checked, false);
  openEntry.submenu[1].run();
  assert.deepEqual(calls, [["setOpenTarget", "tab"]]);

  const emptyDisabled = buildFolderEmptyMenu({ canPaste: false, handlers });
  assert.deepEqual(ids(emptyDisabled), ["paste"]);
  assert.equal(emptyDisabled[0].disabled, true);

  calls.length = 0;
  const defaultFolder = buildFolderItemMenu({ path: "E:\\proj\\misc", name: "misc", isDefaultIcon: true, isOpen: true, handlers });
  const folderIconEntry = defaultFolder.find(e => e.id === "change-icon");
  assert.equal(folderIconEntry.submenu.length, 2);
  folderIconEntry.submenu[1].run();
  const defaultFile = buildFileItemMenu({ path: "E:\\proj\\a.unknown", name: "a.unknown", isDefaultIcon: true, handlers });
  const fileIconEntry = defaultFile.find(e => e.id === "change-icon");
  assert.equal(fileIconEntry.submenu.length, 2);
  fileIconEntry.submenu[1].run();
  assert.deepEqual(calls, [
    ["changeIcon", "E:\\proj\\misc", "misc", true, "default:folder-open", true],
    ["changeIcon", "E:\\proj\\a.unknown", "a.unknown", false, "default:file"],
  ]);
  assert.equal(emptyDisabled[0].run, undefined);

  const emptyEnabled = buildFolderEmptyMenu({ canPaste: true, handlers });
  assert.equal(emptyEnabled[0].disabled, false);
  calls.length = 0;
  emptyEnabled[0].run();
  assert.deepEqual(calls, [["paste"]]);
});

test("chord labels", () => {
  assert.equal(chordLabel("Mod+KeyA"), "Ctrl+A");
  assert.equal(chordLabel("Mod+Equal"), "Ctrl+=");
  assert.equal(chordLabel("Mod+Minus"), "Ctrl+-");
  assert.equal(chordLabel("Mod+Digit0"), "Ctrl+0");
  assert.equal(chordLabel("Delete"), "Del");
});

test("preset menu applies to the current workspace, duplicates, and opens a new preset", () => {
  const calls = [];
  const handlers = {
    applyWorkspace: () => calls.push("applyWorkspace"),
    duplicate: () => calls.push("duplicate"),
    newPipeline: () => calls.push("newPipeline"),
  };
  const full = buildPresetMenu({ canManage: true, hasWorkspace: true, applied: false, handlers });
  assert.deepEqual(ids(full), ["apply-workspace", "|duplicate-preset", "new-preset"]);
  assert.equal(full[0].checked, false);
  full.forEach((e) => e.run());
  assert.deepEqual(calls, ["applyWorkspace", "duplicate", "newPipeline"]);

  const applied = buildPresetMenu({ canManage: true, hasWorkspace: true, applied: true, handlers });
  assert.equal(applied[0].checked, true);

  const noWs = buildPresetMenu({ canManage: false, hasWorkspace: false, applied: false, handlers });
  assert.deepEqual(ids(noWs), ["duplicate-preset", "new-preset"]);
  assert.ok(noWs[0].disabled);
  assert.ok(noWs[1].disabled);

  const cardCalls = [];
  const card = buildPresetCardMenu({
    key: "p-1",
    opened: false,
    readable: true,
    hasWorkspace: true,
    applied: false,
    fixed: false,
    canManage: true,
    handlers: {
      open: (k) => cardCalls.push(["open", k]),
      apply: (k) => cardCalls.push(["apply", k]),
      remove: (k) => cardCalls.push(["remove", k]),
    },
  });
  assert.deepEqual(ids(card), ["open-preset", "apply-preset", "|delete-preset"]);
  card.forEach((e) => e.run());
  assert.deepEqual(cardCalls, [["open", "p-1"], ["apply", "p-1"], ["remove", "p-1"]]);
  const fixedCard = buildPresetCardMenu({
    key: "default",
    opened: true,
    readable: true,
    hasWorkspace: false,
    applied: false,
    fixed: true,
    canManage: true,
    handlers: { open() {}, apply() {}, remove() {} },
  });
  assert.deepEqual(ids(fixedCard), ["open-preset", "|delete-preset"]);
  assert.equal(fixedCard[0].checked, true);
  assert.equal(fixedCard[1].disabled, true);
  assert.equal(fixedCard[1].run, undefined);
});

test("chat fold menu shows only target fold settings and toggles them", () => {
  const modes = {
    "chat.foldThought": "show",
    "chat.foldRead": "fold",
    "chat.foldSearch": "fold",
    "chat.foldEdit": "show",
    "chat.foldExecute": "fold",
    "chat.foldOther": "fold",
  };
  const updated = [];
  const set = (key, next) => updated.push([key, next]);

  const thought = buildChatFoldMenu({ keys: ["chat.foldThought"], modes, set });
  assert.deepEqual(ids(thought), ["chat.foldThought"]);
  assert.equal(thought[0].label, "생각 기본 접기");
  thought[0].run();
  assert.deepEqual(updated, [["chat.foldThought", "fold"]]);

  updated.length = 0;
  const group = buildChatFoldMenu({ keys: ["chat.foldSearch", "chat.foldRead"], modes, set });
  assert.deepEqual(ids(group), ["chat.foldRead", "chat.foldSearch"]);
  assert.equal(group[0].label, "읽기 도구 기본 펼치기");
  assert.equal(group[1].label, "검색 도구 기본 펼치기");
  group.forEach((e) => e.run());
  assert.deepEqual(updated, [
    ["chat.foldRead", "show"],
    ["chat.foldSearch", "show"],
  ]);
});

test("a tab offers the sides to pin it to; a pinned view only the way back", () => {
  const handlers = { pin() {}, unpin() {}, close() {} };
  const menu = (pinned, more = {}) => ids(buildViewMenu({ pinned, pinnable: true, hasSession: true, handlers, ...more }));
  assert.deepEqual(menu(false), ["pin-header", "pin-composer", "pin-sidebar_right", "pin-footer", "|close-view"]);
  assert.deepEqual(menu(false, { pinnable: false }), ["close-view"]);
  assert.deepEqual(menu(true), ["unpin", "close-view"]);
  assert.deepEqual(menu(true, { hasSession: false }), ["close-view"]);
});

test("the footer's menu hides the usage and brings it back, on a device that may", () => {
  const asked = [];
  const menu = (usageShown, canManage = true) => buildFooterMenu({ usageShown, canManage, showUsage: (on) => asked.push(on) });
  for (const shown of [true, false]) menu(shown)[0].run();
  assert.deepEqual(asked, [false, true]);
  assert.deepEqual(menu(true, false), []);
});

test("the pin button offers 2-level scope/role submenus for sessions and dedicated labels for terminals", () => {
  const plain = buildPinMenu({ reach: "workspace", hasSession: false, handlers: { pick() {} } });
  assert.deepEqual(plain.map(e => [e.id, e.checked, !!e.disabled, !!e.submenu]),
    [["reach-all", false, false, false], ["reach-workspace", true, false, false], ["reach-session", false, true, false]]);

  const picked = [];
  const agentMenu = buildPinMenu({
    reach: "all", hasSession: true, role: "roles.worker", shownRole: "roles.lead",
    handlers: { pick: (reach, role) => picked.push([reach, role]) },
  });
  assert.deepEqual(agentMenu[0].submenu.map(e => [e.label, e.checked]), [["모든 역할", false], ["worker 역할군에만 고정", true]]);
  agentMenu[0].submenu[0].run();
  agentMenu[1].submenu[1].run();
  agentMenu[2].run();
  assert.deepEqual(picked, [["all", undefined], ["workspace", "roles.worker"], ["session", undefined]]);

  const standaloneMenu = buildPinMenu({
    reach: "session", hasSession: true, shownRole: "standalone",
    handlers: { pick() {} },
  });
  assert.deepEqual(standaloneMenu[1].submenu.map(e => e.label), ["모든 역할", "단독 세션 역할군에만 고정"]);

  const terminalPicked = [];
  const terminalMenu = buildPinMenu({
    reach: "session", hasSession: true, shownRole: "terminal",
    handlers: { pick: (reach, role) => terminalPicked.push([reach, role]) },
  });
  assert.deepEqual(terminalMenu.map(e => [e.label, e.checked, !!e.submenu]),
    [["모든 터미널에 고정", false, false], ["현재 워크스페이스에 고정", false, false], ["현재 터미널에만 고정", true, false]]);
  terminalMenu[0].run();
  terminalMenu[1].run();
  assert.deepEqual(terminalPicked, [["all", "terminal"], ["workspace", "terminal"]]);
});

test("git commit menu exposes copy actions always and mutating actions only when manageable", () => {
  const calls = [];
  const handlers = {
    copyShort: (v) => calls.push(["copyShort", v]),
    copyFull: (v) => calls.push(["copyFull", v]),
    copySubject: (v) => calls.push(["copySubject", v]),
    createBranchFrom: (v) => calls.push(["createBranchFrom", v]),
    setAsBase: (v) => calls.push(["setAsBase", v]),
    checkout: (v) => calls.push(["checkout", v]),
  };
  const viewOnly = buildGitCommitMenu({ oid: "abcdef123456", short: "abcdef1", subject: "fix bug", canManage: false, handlers });
  assert.deepEqual(ids(viewOnly), ["copy-short-sha", "copy-sha", "copy-subject"]);

  const full = buildGitCommitMenu({ oid: "abcdef123456", short: "abcdef1", subject: "fix bug", canManage: true, handlers });
  assert.deepEqual(ids(full), [
    "copy-short-sha",
    "copy-sha",
    "copy-subject",
    "|branch-from-commit",
    "set-commit-base",
    "|checkout-commit",
  ]);
  full.forEach(e => e.run());
  assert.deepEqual(calls, [
    ["copyShort", "abcdef1"],
    ["copyFull", "abcdef123456"],
    ["copySubject", "fix bug"],
    ["createBranchFrom", "abcdef123456"],
    ["setAsBase", "abcdef123456"],
    ["checkout", "abcdef123456"],
  ]);
});

test("launcher item and empty menus expose open/rename/remove and grid/background controls", () => {
  const calls = [];
  const item = buildLauncherItemMenu({
    address: "plugin/notes",
    handlers: {
      open: (a) => calls.push(["open", a]),
      rename: (a) => calls.push(["rename", a]),
      remove: (a) => calls.push(["remove", a]),
    },
  });
  assert.deepEqual(ids(item), ["open", "rename", "|remove"]);
  item.forEach((e) => e.run());
  assert.deepEqual(calls, [["open", "plugin/notes"], ["rename", "plugin/notes"], ["remove", "plugin/notes"]]);

  const emptyNoBg = buildLauncherEmptyMenu({
    gridCols: 4,
    hasBackground: false,
    handlers: {
      setGridCols: (n) => calls.push(["cols", n]),
      setBackground: () => calls.push(["setBg"]),
      clearBackground: () => calls.push(["clearBg"]),
    },
  });
  assert.deepEqual(ids(emptyNoBg), ["cols-3", "cols-4", "cols-5", "cols-6", "|set-background"]);
  assert.equal(emptyNoBg[1].checked, true);

  const emptyWithBg = buildLauncherEmptyMenu({
    gridCols: 5,
    hasBackground: true,
    handlers: {
      setGridCols: (n) => calls.push(["cols", n]),
      setBackground: () => calls.push(["setBg"]),
      clearBackground: () => calls.push(["clearBg"]),
    },
  });
  assert.deepEqual(ids(emptyWithBg), ["cols-3", "cols-4", "cols-5", "cols-6", "|set-background", "clear-background"]);
  assert.equal(emptyWithBg[2].checked, true);
});
