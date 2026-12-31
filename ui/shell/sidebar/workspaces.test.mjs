import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, flush } from "solid-js";
import { createRolePreview, showsIdentity } from "./rolePreview.ts";
import { agentLabel, STANDALONE } from "../../shared/state/agentLabels.ts";
import {
  addTab, addWorkspace, closeTab, closeWorkspace, current, MAX_TABS,
  moveTab, moveWorkspace,
  visibleTabs, toggleWorkers, nextActivity, planClose, removedTabs, selectTab, setFolder, strongest, toggleCollapsed, kindOf, tabOf, terminalName, workspaceName } from "./workspaces.ts";

// A drag that consumed the touch swallows the click after it (horizontalPull.ts `swallowClick`): enough of `window` for that.
globalThis.window ??= {
  setTimeout: (...a) => setTimeout(...a), clearTimeout: id => clearTimeout(id),
  addEventListener() {}, removeEventListener() {},
};

test("identity preview follows one parent group or just the selected worker", () => {
  const tabs = [{ id: "a" }, { id: "x", parent: "a" }, { id: "y", parent: "a" },
    { id: "b" }, { id: "z", parent: "b" }];
  const visible = target => tabs.filter(tab => showsIdentity(tab, target)).map(tab => tab.id);
  assert.deepEqual(visible(null), []);
  assert.deepEqual(visible("a"), ["a", "x", "y"]);
  assert.deepEqual(visible("x"), ["x"]);
  assert.deepEqual(visible("b"), ["b", "z"]);
});

test("sidebar role swipes return after 3.2 seconds or a reverse swipe, without consuming the close direction", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const preview = createRoot(dispose => {
    t.after(dispose);
    return createRolePreview(180);
  });
  const parent = { id: "agent" }, worker = { id: "worker", parent: parent.id };
  const touch = x => ({ touches: [{ identifier: 1, clientX: x, clientY: 0 }], timeStamp: 0 });
  function swipe(tab, x, type = "touchend") {
    const drag = preview.swipe(touch(0), tab, 48, () => {});
    drag.move(touch(x));
    const handled = drag.end({ type, timeStamp: 100 });
    flush();
    return handled;
  }
  assert.equal(swipe(parent, -62), false);
  swipe(parent, 62, "touchcancel");
  assert.equal(preview.visible(parent), false);
  assert.equal(preview.peeked(), null);
  assert.equal(swipe(parent, 62), true);
  assert.equal(preview.peeked(), parent.id);
  assert.equal(preview.visible(parent), true);
  assert.equal(preview.visible(worker), true);
  t.mock.timers.tick(3199);
  flush();
  assert.equal(preview.visible(worker), true);
  t.mock.timers.tick(1);
  flush();
  assert.equal(preview.peeked(), null);
  assert.equal(preview.visible(worker), false);

  const offsets = [];
  const pull = preview.swipe(touch(0), parent, 100, progress => offsets.push(progress));
  for (const x of [39, 89, 54, 132]) pull.move(touch(x));
  flush();
  assert.deepEqual(offsets, [0.25, 0.75, 0.4, 1]);
  assert.equal(preview.dragging(parent), true);
  assert.equal(preview.dragging(worker), true);
  t.mock.timers.tick(4000);
  flush();
  assert.equal(preview.dragging(worker), true);
  pull.move(touch(32));
  pull.end({ type: "touchend", timeStamp: 150 });
  flush();
  assert.equal(preview.dragging(parent), false);
  assert.equal(preview.visible(worker), false);

  const partial = preview.swipe(touch(0), worker, 100, () => {});
  partial.move(touch(82));
  partial.end({ type: "touchend", timeStamp: 150 });
  flush();
  t.mock.timers.tick(3379);
  flush();
  assert.equal(preview.visible(worker), true);
  t.mock.timers.tick(1);
  flush();
  assert.equal(preview.visible(worker), false);

  swipe(worker, 60);
  assert.equal(preview.peeked(), worker.id);
  assert.equal(preview.visible(parent), false);
  assert.equal(preview.visible(worker), true);
  assert.equal(swipe(worker, -60), true);
  assert.equal(preview.peeked(), null);
  assert.equal(preview.visible(worker), false);
  preview.hover(parent.id);
  flush();
  assert.equal(preview.peeked(), null);
  assert.equal(preview.visible(worker), true);
  preview.hover(null);
  flush();
  assert.equal(preview.visible(worker), false);
});

test("agent labels show the role without its section and only append assigned addresses", () => {
  assert.equal(agentLabel(STANDALONE), "단독 세션");
  assert.equal(agentLabel("roles.reviewer"), "reviewer");
  assert.equal(agentLabel("roles.reviewer", "pear"), "reviewer · 🍐 pear");
  assert.equal(agentLabel("roles.reviewer", "pear", false), "reviewer · pear");
  assert.equal(agentLabel("roles.reviewer", "unknown"), "reviewer · unknown");
  assert.equal(agentLabel("roles.reviewer", "pear", { addressFirst: true }), "🍐 pear · reviewer");
  assert.equal(agentLabel("roles.reviewer", "pear", { showEmoji: false, addressFirst: true }), "pear · reviewer");
  assert.equal(agentLabel("roles.reviewer", "unknown", { addressFirst: true }), "unknown · reviewer");
});

const starter = {
  workspaces:[{ id:"w1", name:"me", folder:null, collapsed:false, tabs:[{ id:"t1", kind:"agent" }], active:"t1" }],
  active:"w1",
};
const tabIds = (layout, ws) => layout.workspaces.find(w => w.id === ws).tabs.map(t => t.id);

test("a new workspace takes the folder's name and opens with one tab", () => {
  const next = addWorkspace(starter, "w2", "t2", { path:"/home/me/repo", name:"repo" });
  assert.equal(next.active, "w2");
  assert.deepEqual(current(next).workspace.folder, "/home/me/repo");
  assert.equal(current(next).workspace.name, "repo");
  assert.equal(current(next).tab.id, "t2");
  assert.equal(workspaceName(addWorkspace(next, "w3", "t3", null).workspaces[2]), "홈 폴더");
});

test("tabs expand the workspace and stop at the limit; only terminals past the first are numbered", () => {
  let layout = toggleCollapsed(starter, "w1");
  layout = addTab(layout, "w1", "t2");
  assert.equal(layout.workspaces[0].collapsed, false);
  assert.deepEqual(layout.workspaces[0].tabs.at(-1), { id:"t2", kind:"agent" });
  const terminals = l => l.workspaces[0].tabs.filter(t => kindOf(t) === "terminal").map(terminalName);
  for(const id of ["s1", "s2", "s3"]) layout = addTab(layout, "w1", id, undefined, "terminal");
  assert.deepEqual(layout.workspaces[0].tabs.at(-3), { id:"s1", kind:"terminal" });
  assert.deepEqual(terminals(layout), ["터미널", "터미널 2", "터미널 3"]);
  // Closing one renames no other, and its number is free again.
  layout = closeTab(layout, "s1");
  assert.deepEqual(terminals(layout), ["터미널 2", "터미널 3"]);
  assert.deepEqual(terminals(addTab(layout, "w1", "s4", undefined, "terminal")), ["터미널 2", "터미널 3", "터미널"]);
  for(let i = 0; i < 20; i++) layout = addTab(layout, "w1", "x" + i);
  assert.equal(layout.workspaces[0].tabs.length, MAX_TABS);
});

test("closing the shown tab shows its neighbour, and closed tabs are listed for their shells", () => {
  let layout = addTab(addTab(starter, "w1", "t2"), "w1", "t3");
  layout = selectTab(layout, "t2");
  const closed = closeTab(layout, "t2");
  assert.equal(current(closed).tab.id, "t3");
  assert.equal(current(closeTab(closeTab(closed, "t3"), "t1")).tab, null);
  assert.deepEqual(removedTabs(layout, closed), ["t2"]);
});

test("a pending close preserves a later selection and never absorbs a newly added worker", () => {
  const layout = addTab(addTab(starter, "w1", "t2"), "w1", "t3");
  const close = planClose(l => closeTab(l, "t1"), ["t1"], true);
  const next = close.apply(selectTab(layout, "t2"));
  assert.equal(current(next).tab.id, "t2");
  assert.deepEqual(removedTabs(layout, next), ["t1"]);
  assert.equal(close.apply(addTab(layout, "w1", "worker", "t1")), null);
  assert.equal(close.apply(next), null);
});

test("the last workspace stays; closing the shown one shows a neighbour", () => {
  assert.equal(closeWorkspace(starter, "w1"), starter);
  const two = addWorkspace(starter, "w2", "t2", null);
  const left = closeWorkspace(two, "w2");
  assert.equal(left.active, "w1");
  assert.deepEqual(removedTabs(two, left), ["t2"]);
});

test("folder changes preserve the workspace name and tabs", () => {
  const layout = setFolder(starter, "w1", "/srv");
  assert.equal(layout.workspaces[0].name, starter.workspaces[0].name);
  assert.equal(layout.workspaces[0].folder, "/srv");
  assert.deepEqual(tabIds(layout, "w1"), ["t1"]);
});

test("a tab that finishes out of sight keeps a done dot until it is shown", () => {
  assert.equal(nextActivity(undefined, "busy", false), "busy");
  assert.equal(nextActivity("busy", null, false), "done");
  assert.equal(nextActivity("busy", null, true), undefined);
  assert.equal(nextActivity("done", null, false), "done");
  assert.equal(nextActivity("done", null, true), undefined);
  assert.equal(nextActivity(undefined, null, false), undefined);
  assert.equal(nextActivity("choice", null, false), "done");
  assert.equal(strongest(["done", "busy", undefined]), "busy");
  assert.equal(strongest(["busy", "choice"]), "choice");
  assert.equal(strongest([undefined]), undefined);
});

test("workers group under an agent tab, never under a terminal", () => {
  const withShell = addTab(starter, "w1", "s1", undefined, "terminal");
  assert.equal(addTab(withShell, "w1", "lost", "s1"), withShell);
  assert.equal(addTab(withShell, "w1", "shell-worker", "t1", "terminal"), withShell);
  const worker = addTab(withShell, "w1", "a", "t1");
  assert.deepEqual(current(worker).workspace.tabs.find(t => t.id === "a"), { id:"a", kind:"agent", parent:"t1" });
  assert.equal(kindOf(tabOf(worker, "s1")), "terminal");
  assert.equal(kindOf({ id:"x" }), "agent");
});

test("workers group under their agent and close with the parent", () => {
  const roots = addTab(starter,"w1","t2");
  const tree = addTab(addTab(roots,"w1","a","t1"),"w1","b","t1");
  const shown = l => visibleTabs(current(l).workspace.tabs).map(r => r.tab.id);
  assert.deepEqual(shown(tree),["t1","a","b","t2"]);
  assert.equal(addTab(tree,"w1","nested","a"),tree);
  const folded = toggleWorkers(tree,"t1");
  assert.deepEqual(shown(folded),["t1","t2"]);
  assert.deepEqual(shown(addTab(folded,"w1","c","t1")),["t1","a","b","c","t2"]);
  const closed = closeTab(selectTab(tree,"a"),"t1");
  assert.deepEqual(removedTabs(tree,closed),["t1","a","b"]);
  assert.deepEqual(shown(closed),["t2"]);
  assert.equal(current(closed).tab.id,"t2");
});

test("workspaces, root tabs (agent/terminal), and sibling workers reorder within their own scope", () => {
  let layout = addWorkspace(addWorkspace(starter, "w2", "t2", null), "w3", "t3", null);
  layout = moveWorkspace(layout, "w3", 0);
  assert.deepEqual(layout.workspaces.map(w => w.id), ["w3", "w1", "w2"]);
  assert.equal(moveWorkspace(layout, "w3", 0), layout);

  let tabs = addTab(addTab(starter, "w1", "s1", undefined, "terminal"), "w1", "t2");
  tabs = addTab(addTab(tabs, "w1", "a", "t1"), "w1", "b", "t1");
  tabs = addTab(tabs, "w1", "c", "t2");
  const shown = l => visibleTabs(current(l).workspace.tabs).map(r => r.tab.id);
  assert.deepEqual(shown(tabs), ["t1", "a", "b", "s1", "t2", "c"]);

  // Move agent t1 (with its workers a, b) after terminal s1
  const movedRoot = moveTab(tabs, "t1", 1);
  assert.deepEqual(shown(movedRoot), ["s1", "t1", "a", "b", "t2", "c"]);

  // Move terminal s1 to the end
  const movedTerminal = moveTab(movedRoot, "s1", 2);
  assert.deepEqual(shown(movedTerminal), ["t1", "a", "b", "t2", "c", "s1"]);

  // Reorder workers under t1 only (does not affect t2's worker c)
  const movedWorker = moveTab(movedTerminal, "b", 0);
  assert.deepEqual(shown(movedWorker), ["t1", "b", "a", "t2", "c", "s1"]);
  assert.equal(moveTab(movedWorker, "c", 5), movedWorker);
});

test("the presets the layout and a workspace name outlast every other change", () => {
  const named = { ...starter, preset: "a", workspaces: starter.workspaces.map(w => ({ ...w, preset: "b" })) };
  const { id } = named.workspaces[0];
  const more = addTab(addWorkspace(named, "w9", "t9", null), id, "t8");
  for (const next of [more, closeWorkspace(more, "w9"), closeTab(more, "t8")]) {
    assert.equal(next.preset, "a");
    assert.equal(next.workspaces.find(w => w.id === id).preset, "b");
  }
});
