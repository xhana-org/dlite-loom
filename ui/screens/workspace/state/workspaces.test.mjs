import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addTab, addWorkspace, closeOtherTabs, closeTab, closeWorkspace, current, MAX_TABS,
  visibleTabs, toggleWorkers, nextActivity, removedTabs, rename, selectTab, setFolder, strongest, toggleCollapsed,
} from "./workspaces.ts";

const starter = {
  workspaces:[{ id:"w1", name:"작업 1", folder:null, collapsed:false, tabs:[{ id:"t1", name:"터미널 1" }], active:"t1" }],
  active:"w1",
};
const tabIds = (layout, ws) => layout.workspaces.find(w => w.id === ws).tabs.map(t => t.id);

test("a new workspace takes the folder's name and opens with one tab", () => {
  const next = addWorkspace(starter, "w2", "t2", { path:"/home/me/repo", name:"repo" });
  assert.equal(next.active, "w2");
  assert.deepEqual(current(next).workspace.folder, "/home/me/repo");
  assert.equal(current(next).workspace.name, "repo");
  assert.equal(current(next).tab.id, "t2");
  assert.equal(addWorkspace(next, "w3", "t3", null).workspaces[2].name, "작업 2");
});

test("tabs get fresh names, expand the workspace and stop at the limit", () => {
  let layout = toggleCollapsed(starter, "w1");
  layout = addTab(layout, "w1", "t2");
  assert.equal(layout.workspaces[0].collapsed, false);
  assert.deepEqual(layout.workspaces[0].tabs.map(t => t.name), ["터미널 1", "터미널 2"]);
  layout = closeTab(layout, "t1");
  layout = addTab(layout, "w1", "t3");
  assert.deepEqual(layout.workspaces[0].tabs.map(t => t.name), ["터미널 2", "터미널 1"]);
  for(let i = 0; i < 20; i++) layout = addTab(layout, "w1", "x" + i);
  assert.equal(layout.workspaces[0].tabs.length, MAX_TABS);
});

test("closing the shown tab shows its neighbour, and closed tabs are listed for their shells", () => {
  let layout = addTab(addTab(starter, "w1", "t2"), "w1", "t3");
  layout = selectTab(layout, "t2");
  const closed = closeTab(layout, "t2");
  assert.equal(current(closed).tab.id, "t3");
  assert.equal(current(closeTab(closeTab(closed, "t3"), "t1")).tab, null);
  assert.deepEqual(removedTabs(layout, closeOtherTabs(layout, "t3")), ["t1", "t2"]);
});

test("the last workspace stays; closing the shown one shows a neighbour", () => {
  assert.equal(closeWorkspace(starter, "w1"), starter);
  const two = addWorkspace(starter, "w2", "t2", null);
  const left = closeWorkspace(two, "w2");
  assert.equal(left.active, "w1");
  assert.deepEqual(removedTabs(two, left), ["t2"]);
});

test("rename trims and ignores empty names; folder changes stay on the workspace", () => {
  let layout = rename(starter, "t1", "  빌드   로그 ");
  layout = rename(layout, "w1", "   ");
  assert.equal(layout.workspaces[0].tabs[0].name, "빌드 로그");
  assert.equal(layout.workspaces[0].name, "작업 1");
  assert.equal(setFolder(layout, "w1", "/srv").workspaces[0].folder, "/srv");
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

test("workers group under their terminal and survive closing the parent", () => {
  const roots = addTab(starter,"w1","t2");
  const tree = addTab(addTab(roots,"w1","a","t1"),"w1","b","t1");
  const shown = l => visibleTabs(current(l).workspace.tabs).map(r => r.tab.id);
  assert.deepEqual(shown(tree),["t1","a","b","t2"]);
  assert.equal(addTab(tree,"w1","nested","a"),tree);
  const folded = toggleWorkers(tree,"t1");
  assert.deepEqual(shown(folded),["t1","t2"]);
  assert.deepEqual(shown(addTab(folded,"w1","c","t1")),["t1","a","b","c","t2"]);
  const kept = closeTab(folded,"t1");
  assert.deepEqual(removedTabs(tree,kept),["t1"]);
  assert.deepEqual(shown(kept),["a","b","t2"]);
  assert.deepEqual(shown(closeOtherTabs(tree,"a")),["a"]);
});
