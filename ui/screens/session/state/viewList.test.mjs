import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { add, EMPTY, pinChanges, pinned, prune, putBack, remove, setRoom, SIDES, record, tabsOf, toPin, toTab, turnOff } from "./viewList.ts";

const view = (id, place) => ({ id, place, view: { kind: "folder", path: id }, back: [], forward: [], loads: 0, weight: 1 });
const TAB = "tab";
const S = { session: "s" };
const W = { workspace: "w" }, scene = { workspace: "w", session: "s" };
const home = (session) => ({ s: "w" })[session];
const at = (side, scope = W) => ({ side, scope });
const ids = (views, place, now = scene) => (place === TAB ? tabsOf(views) : pinned(views, place, now)).map(v => v.id).join("");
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

test("removing the shown tab shows its neighbour, and the last one returns to home", () => {
  let views = setRoom(open(["a", TAB], ["b", TAB], ["c", TAB]), { active: "b", visible: true });
  views = remove(views, "b");
  assert.deepEqual(views.room, { active: "c", visible: true });
  views = remove(remove(views, "c"), "a");
  assert.deepEqual(views.room, { active: null, visible: true });
});

test("a tab taken out goes back where it was, shown if it was", () => {
  const all = setRoom(open(["a", TAB], ["b", TAB], ["c", TAB]), { active: "b", visible: true });
  const taken = { view: all.list.find(v => v.id === "b"), at: 1, active: true };
  const back = putBack(remove(all, "b"), taken);
  assert.equal(ids(back, TAB), "abc");
  assert.deepEqual(back.room, { active: "b", visible: true });
  assert.equal(putBack(back, taken), back, "once");
  const quiet = putBack(remove(all, "a"), { view: all.list[0], at: 0, active: false });
  assert.deepEqual([ids(quiet, TAB), quiet.room.active], ["abc", "b"]);
  const only = open(["a", TAB]);
  assert.equal(putBack(remove(only, "a"), { view: only.list[0], at: 0, active: false }).room.active, "a", "with none left it shows");
});

test("tabs reorder among their own, without touching what shows", () => {
  const views = setRoom(open(["a", TAB], ["b", TAB], ["c", TAB]), { active: "b", visible: false });
  assert.equal(ids(toTab(views, "a", 2), TAB), "bca");
  assert.equal(ids(toTab(views, "c", 0), TAB), "cab");
  assert.equal(toTab(views, "b", 1), views);
  assert.deepEqual(toTab(views, "c", 0).room, { active: "b", visible: false });
});

test("a tab pinned to the right leaves the tabs and stacks where it is dropped", () => {
  let views = setRoom(open(["a", TAB], ["b", TAB], ["p", at("sidebar_right")], ["q", at("sidebar_right", "all")]), { active: "a", visible: true });
  views = toPin(views, "a", at("sidebar_right"), scene, home, "q");
  assert.equal(ids(views, "sidebar_right"), "paq");
  assert.deepEqual(views.room, { active: "b", visible: true });
  // A new reach keeps its place in the column.
  views = toPin(views, "p", at("sidebar_right", S), scene, home);
  assert.equal(ids(views, "sidebar_right"), "paq");
  assert.equal(ids(views, "sidebar_right", { workspace: "w", session: "t" }), "aq");
  views = toTab(views, "a");
  assert.equal(ids(views, TAB), "ba");
  assert.deepEqual(views.room, { active: "a", visible: true });
});

test("the other sides show one view: pinned alike, the newcomer takes the place", () => {
  const views = open(["a", TAB], ["t", at("header")], ["b", at("composer")]);
  const swapped = toPin(views, "t", at("composer"), scene, home);
  assert.equal(ids(swapped, "composer") + ids(swapped, "header"), "tb");
  const pushed = toPin(views, "a", at("header"), scene, home);
  assert.equal(ids(pushed, "header") + ids(pushed, TAB), "at");
  assert.deepEqual(pushed.room, { active: "t", visible: false });
  const withoutSession = toPin(views, "b", at("header", "all"), { workspace: "w", session: null }, home);
  assert.equal(ids(withoutSession, "header") + ids(withoutSession, "composer") + ids(withoutSession, TAB), "bta");
});

test("a view pinned for less shows over one pinned for more, which the others keep", () => {
  let views = open(["h", at("header", "all")], ["a", TAB], ["o", at("header", { workspace: "o" })]);
  const other = { workspace: "o", session: "t" }, third = { workspace: "x", session: "u" };
  views = toPin(views, "a", at("header"), scene, home);
  assert.equal(ids(views, "header") + ids(views, "header", other) + ids(views, "header", third), "aoh");
  assert.equal(ids(remove(views, "a"), "header"), "h");
  // Pinned for all, it takes the place of the other one for all, and the scene goes on showing it.
  const wide = toPin(views, "a", at("header", "all"), scene, home);
  assert.equal(ids(wide, "header") + ids(wide, "header", other) + ids(wide, "header", third) + ids(wide, TAB), "aoah");
  // One that would hide it goes too.
  const over = toPin(open(["n", at("header", S)], ["b", at("composer", "all")]), "b", at("header", "all"), scene);
  assert.equal(ids(over, "header") + ids(over, "composer"), "bn");
});

test("pruning removes views pinned for gone scopes while keeping global tabs", () => {
  const views = open(["a", TAB], ["p", at("sidebar_right")], ["q", at("sidebar_right", S)]);
  assert.equal(prune(views, scope => "workspace" in scope).list.map(v => v.id).join(""), "ap");
  assert.equal(prune(views, () => true), views);
});

test("the places go by one set of names, in the screens, the host and what agents read", () => {
  const read = (file) => readFileSync(new URL("../../../../" + file, import.meta.url), "utf8");
  for (const side of SIDES) {
    for (const file of ["core/contract/brief-and-refusals.toml", "modules/skill_bake/system_context/default_preset.ko/commands.toml"]) assert.ok(read(file).includes("`" + side + "`"), `${file}: ${side}`);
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
  const next = toPin(add(all, view("c", TAB)), "c", { ...at("header"), role: "roles.worker" }, worker, home);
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
