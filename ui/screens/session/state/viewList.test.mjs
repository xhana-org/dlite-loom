import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { add, closeRoom, EMPTY, pinChanges, pinned, prune, putBack, remove, roomOf, setRoom, SIDES, record, tabsOf, toPin, toTab, turnOff } from "./viewList.ts";

const view = (id, place) => ({ id, place, view: { kind: "folder", path: id }, back: [], forward: [], loads: 0, weight: 1 });
const S = { session: "s" }, T = { session: "t" };
const W = { workspace: "w" }, scene = { workspace: "w", session: "s" };
const home = (session) => ({ s: "w" })[session];
const at = (side, scope = W) => ({ side, scope });
const ids = (views, place, now = scene) => (typeof place === "string" ? pinned(views, place, now) : tabsOf(views, place.session)).map(v => v.id).join("");
const open = (...entries) => entries.reduce((all, [id, place]) => add(all, view(id, place)), EMPTY);

test("permission changes hide and restore a plugin without changing its saved pin", () => {
  const plugin = { ...view("p", at("footer")), view: { kind: "plugin", name: "clock" } };
  const visible = add(EMPTY, plugin);
  const saved = record(visible);
  const changes = (views, manage) => pinChanges(views, saved, manage, () => true);
  assert.equal(changes(visible, true), null);
  assert.deepEqual(changes(visible, false), { visible: [], rest: saved });
  const hidden = { ...EMPTY, rest: saved };
  assert.equal(changes(hidden, false), null);
  assert.deepEqual(changes(hidden, true), { visible: saved, rest: [] });
});

test("removing the shown tab shows its neighbour, and the last one folds the pane", () => {
  let views = setRoom(open(["a", S], ["x", T], ["b", S], ["c", S]), "s", { active: "b", visible: true });
  views = remove(views, "b");
  assert.deepEqual(roomOf(views, "s"), { active: "c", visible: true });
  views = remove(remove(views, "c"), "a");
  assert.deepEqual(roomOf(views, "s"), { active: null, visible: false });
  assert.equal(ids(views, T), "x");
});

test("a tab taken out goes back where it was, shown if it was", () => {
  const all = setRoom(open(["a", S], ["x", T], ["b", S], ["c", S]), "s", { active: "b", visible: true });
  const taken = { view: all.list.find(v => v.id === "b"), at: 1, active: true };
  const back = putBack(remove(all, "b"), taken);
  assert.equal(ids(back, S), "abc");
  assert.deepEqual(roomOf(back, "s"), { active: "b", visible: true });
  assert.equal(putBack(back, taken), back, "once");
  const quiet = putBack(remove(all, "a"), { view: all.list[0], at: 0, active: false });
  assert.deepEqual([ids(quiet, S), roomOf(quiet, "s").active], ["abc", "b"]);
  const only = open(["a", S]);
  assert.equal(roomOf(putBack(remove(only, "a"), { view: only.list[0], at: 0, active: false }), "s").active, "a", "with none left it shows");
});

test("tabs reorder among their own, without touching what shows", () => {
  const views = setRoom(open(["a", S], ["x", T], ["b", S], ["c", S]), "s", { active: "b", visible: false });
  assert.equal(ids(toTab(views, "a", "s", 2), S), "bca");
  assert.equal(ids(toTab(views, "c", "s", 0), S), "cab");
  assert.equal(toTab(views, "b", "s", 1), views);
  assert.deepEqual(roomOf(toTab(views, "c", "s", 0), "s"), { active: "b", visible: false });
});

test("a tab pinned to the right leaves its session and stacks where it is dropped", () => {
  let views = setRoom(open(["a", S], ["b", S], ["p", at("sidebar_right")], ["q", at("sidebar_right", "all")]), "s", { active: "a", visible: true });
  views = toPin(views, "a", at("sidebar_right"), scene, home, "q");
  assert.equal(ids(views, "sidebar_right"), "paq");
  assert.deepEqual(roomOf(views, "s"), { active: "b", visible: true });
  // A new reach keeps its place in the column.
  views = toPin(views, "p", at("sidebar_right", S), scene, home);
  assert.equal(ids(views, "sidebar_right"), "paq");
  assert.equal(ids(views, "sidebar_right", { workspace: "w", session: "t" }), "aq");
  views = toTab(views, "a", "s");
  assert.equal(ids(views, S), "ba");
  assert.deepEqual(roomOf(views, "s"), { active: "a", visible: true });
});

test("the other sides show one view: pinned alike, the newcomer takes the place", () => {
  const views = open(["a", S], ["t", at("header")], ["b", at("composer")]);
  const swapped = toPin(views, "t", at("composer"), scene, home);
  assert.equal(ids(swapped, "composer") + ids(swapped, "header"), "tb");
  const pushed = toPin(views, "a", at("header"), scene, home);
  assert.equal(ids(pushed, "header") + ids(pushed, S), "at");
  assert.deepEqual(roomOf(pushed, "s"), { active: "t", visible: false });
  assert.equal(toPin(views, "b", at("header", "all"), { workspace: "w", session: null }, home).list.length, 3);
});

test("a view pinned for less shows over one pinned for more, which the others keep", () => {
  let views = open(["h", at("header", "all")], ["a", S], ["o", at("header", { workspace: "o" })]);
  const other = { workspace: "o", session: "t" }, third = { workspace: "x", session: "u" };
  views = toPin(views, "a", at("header"), scene, home);
  assert.equal(ids(views, "header") + ids(views, "header", other) + ids(views, "header", third), "aoh");
  assert.equal(ids(remove(views, "a"), "header"), "h");
  // Pinned for all, it takes the place of the other one for all, and the scene goes on showing it.
  const wide = toPin(views, "a", at("header", "all"), scene, home);
  assert.equal(ids(wide, "header") + ids(wide, "header", other) + ids(wide, "header", third) + ids(wide, S), "aoah");
  // One that would hide it goes too.
  const over = toPin(open(["n", at("header", S)], ["b", at("composer", "all")]), "b", at("header", "all"), scene);
  assert.equal(ids(over, "header") + ids(over, "composer"), "bn");
});

test("a closed session takes its tabs, and one that is gone the views pinned for it", () => {
  const views = closeRoom(open(["a", S], ["x", T], ["p", at("sidebar_right")], ["q", at("sidebar_right", S)]), "s");
  assert.equal(views.list.map(v => v.id).join(""), "xpq");
  assert.equal(prune(views, scope => "workspace" in scope).list.map(v => v.id).join(""), "xp");
  assert.equal(prune(views, () => true), views);
});

test("the places go by one set of names, in the screens, the host and what agents read", () => {
  const read = (file) => readFileSync(new URL("../../../../" + file, import.meta.url), "utf8");
  for (const side of SIDES) {
    for (const file of ["core/contract/brief-and-refusals.toml", "modules/skill_bake/default_preset.ko.toml"]) assert.ok(read(file).includes("`" + side + "`"), `${file}: ${side}`);
    const variant = side.split("_").map((word) => word[0].toUpperCase() + word.slice(1)).join("");
    assert.match(read("modules/workspace/src/pins.rs"), new RegExp(`^    ${variant},$`, "m"));
  }
});

test("a pin for a role shows with its sessions alone, over one for any", () => {
  const plugin = (id, place) => ({ ...view(id, place), view: { kind: "plugin", name: "next" } });
  const worker = { ...scene, role: "roles.worker" };
  const all = add(open(["b", at("header")]), plugin("n", { ...at("header"), role: "roles.worker" }));
  assert.equal(ids(all, "header", worker), "n");
  assert.equal(ids(all, "header", { ...scene, role: "roles.lead" }), "b");
  assert.equal(ids(all, "header", scene), "b", "a session with no role");
  // Pinned for the same role and place, the newcomer takes it; what is for any role stays under it.
  const next = toPin(add(all, view("c", { session: S.session })), "c", { ...at("header"), role: "roles.worker" }, worker, home);
  assert.equal(ids(next, "header", worker), "c");
  assert.equal(ids(next, "header", scene), "b");
});

test("a plugin closed is off for whom it was, and pinned again the last word holds", () => {
  const plugin = (id, place) => ({ ...view(id, place), view: { kind: "plugin", name: "next" } });
  let views = add(add(EMPTY, plugin("all", at("composer", "all"))), plugin("own", at("header")));
  assert.equal(ids(views, "header") + ids(views, "composer"), "own", "a view shows once");
  views = remove(turnOff(views, "own", home), "own");
  assert.equal(ids(views, "composer"), "", "off here, though on for all");
  assert.equal(ids(views, "composer", { workspace: "x", session: "u" }), "all");
  assert.deepEqual(record(views).map((p) => [p.side, p.on]), [["composer", true], ["header", false]]);
  views = toPin(views, "all", at("header", "all"), scene, home);
  assert.deepEqual([ids(views, "header"), views.rest.length], ["all", 0]);
});

test("the footer lines up any number, in the order they are dropped", () => {
  let views = open(["a", at("footer", "all")], ["b", at("footer")], ["c", at("header")]);
  views = toPin(views, "c", { ...at("footer"), end: true }, scene, home, "b");
  assert.equal(ids(views, "footer"), "acb", "none makes way");
  assert.deepEqual(record(views).map((p) => !!p.end), [false, true, false], "and the end it is at is kept");
  views = toPin(views, "a", at("footer", "all"), scene, home, null);
  assert.equal(ids(views, "footer"), "cba");
  views = toPin(views, "c", at("footer", S), scene, home);
  assert.equal(ids(views, "footer"), "cba", "a new reach keeps its place");
});

test("the usage hidden is off and keeps its side", () => {
  const usage = { ...view("u", at("footer", "all")), view: { kind: "usage" } };
  const views = remove(turnOff(add(EMPTY, usage), "u", home), "u");
  assert.deepEqual(record(views).map((p) => [p.view.kind, p.side, p.on]), [["usage", "footer", false]]);
});
