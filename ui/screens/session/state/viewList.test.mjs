import assert from "node:assert/strict";
import test from "node:test";
import { add, closeRoom, EMPTY, pinned, prune, remove, roomOf, setRoom, tabsOf, toPin, toTab } from "./viewList.ts";

const view = (id, place) => ({ id, place, view: { kind: "blank" }, back: [], forward: [], loads: 0, weight: 1 });
const S = { session: "s" }, T = { session: "t" };
const W = { workspace: "w" }, scene = { workspace: "w", session: "s" };
const at = (side, scope = W) => ({ side, scope });
const ids = (views, place, now = scene) => (typeof place === "string" ? pinned(views, place, now) : tabsOf(views, place.session)).map(v => v.id).join("");
const open = (...entries) => entries.reduce((all, [id, place]) => add(all, view(id, place)), EMPTY);

test("removing the shown tab shows its neighbour, and the last one folds the pane", () => {
  let views = setRoom(open(["a", S], ["x", T], ["b", S], ["c", S]), "s", { active: "b", visible: true });
  views = remove(views, "b");
  assert.deepEqual(roomOf(views, "s"), { active: "c", visible: true });
  views = remove(remove(views, "c"), "a");
  assert.deepEqual(roomOf(views, "s"), { active: null, visible: false });
  assert.equal(ids(views, T), "x");
});

test("tabs reorder among their own, without touching what shows", () => {
  const views = setRoom(open(["a", S], ["x", T], ["b", S], ["c", S]), "s", { active: "b", visible: false });
  assert.equal(ids(toTab(views, "a", "s", 2), S), "bca");
  assert.equal(ids(toTab(views, "c", "s", 0), S), "cab");
  assert.equal(toTab(views, "b", "s", 1), views);
  assert.deepEqual(roomOf(toTab(views, "c", "s", 0), "s"), { active: "b", visible: false });
});

test("a tab pinned to the right leaves its session and stacks where it is dropped", () => {
  let views = setRoom(open(["a", S], ["b", S], ["p", at("right")], ["q", at("right", "all")]), "s", { active: "a", visible: true });
  views = toPin(views, "a", at("right"), scene, "q");
  assert.equal(ids(views, "right"), "paq");
  assert.deepEqual(roomOf(views, "s"), { active: "b", visible: true });
  // A new reach keeps its place in the column.
  views = toPin(views, "p", at("right", S), scene);
  assert.equal(ids(views, "right"), "paq");
  assert.equal(ids(views, "right", { workspace: "w", session: "t" }), "aq");
  views = toTab(views, "a", "s");
  assert.equal(ids(views, S), "ba");
  assert.deepEqual(roomOf(views, "s"), { active: "a", visible: true });
});

test("the other sides show one view: pinned alike, the newcomer takes the place", () => {
  const views = open(["a", S], ["t", at("top")], ["b", at("bottom")]);
  const swapped = toPin(views, "t", at("bottom"), scene);
  assert.equal(ids(swapped, "bottom") + ids(swapped, "top"), "tb");
  const pushed = toPin(views, "a", at("top"), scene);
  assert.equal(ids(pushed, "top") + ids(pushed, S), "at");
  assert.deepEqual(roomOf(pushed, "s"), { active: "t", visible: false });
  assert.equal(toPin(views, "b", at("top", "all"), { workspace: "w", session: null }).list.length, 3);
});

test("a view pinned for less shows over one pinned for more, which the others keep", () => {
  let views = open(["h", at("top", "all")], ["a", S], ["o", at("top", { workspace: "o" })]);
  const other = { workspace: "o", session: "t" }, third = { workspace: "x", session: "u" };
  views = toPin(views, "a", at("top"), scene);
  assert.equal(ids(views, "top") + ids(views, "top", other) + ids(views, "top", third), "aoh");
  assert.equal(ids(remove(views, "a"), "top"), "h");
  // Pinned for all, it takes the place of the other one for all, and the scene goes on showing it.
  const wide = toPin(views, "a", at("top", "all"), scene);
  assert.equal(ids(wide, "top") + ids(wide, "top", other) + ids(wide, "top", third) + ids(wide, S), "aoah");
  // One that would hide it goes too.
  const over = toPin(open(["n", at("top", S)], ["b", at("bottom", "all")]), "b", at("top", "all"), scene);
  assert.equal(ids(over, "top") + ids(over, "bottom"), "bn");
});

test("a closed session takes its tabs, and one that is gone the views pinned for it", () => {
  const views = closeRoom(open(["a", S], ["x", T], ["p", at("right")], ["q", at("right", S)]), "s");
  assert.equal(views.list.map(v => v.id).join(""), "xpq");
  assert.equal(prune(views, scope => "workspace" in scope).list.map(v => v.id).join(""), "xp");
  assert.equal(prune(views, () => true), views);
});
