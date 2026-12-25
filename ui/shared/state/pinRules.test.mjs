import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { besides, shown, turned } from "./pinRules.ts";

const cases = JSON.parse(readFileSync(new URL("../../../modules/workspace/tests/pin-cases.json", import.meta.url), "utf8"));
const home = (session) => cases.homes[session];
/** `<plugin> <side> <scope> <role> <on>`, as the table writes a pin. */
function read(line) {
  const [name, side, where, role, on] = line.split(" "), [kind, id] = where.split(":");
  return { side, scope: id === undefined ? "all" : { [kind]: id }, role: role === "any" ? undefined : role, on: on === "on", weight: 1, view: { kind: "plugin", name } };
}
const all = (lines) => lines.map(read);

test("the rules answer the shared cases", () => {
  for (const { why, pins, here, expect } of cases.shown) assert.deepEqual(shown(all(pins), { session: null, ...here }), all(expect), why);
  for (const { why, pins, put, expect } of cases.put) {
    const left = besides(all(pins), read(put), home);
    assert.deepEqual(left, all(expect.filter((line) => line !== put)), why);
  }
});

test("a role's plugin is turned off for one workspace and comes back where it was", () => {
  const here = { workspace: "w1", session: null, role: "roles.worker" }, own = { scope: { workspace: "w1" }, role: "roles.worker" };
  const turn = (pins, name, on) => turned(pins, name, own, on, here, home);
  const first = all(["next composer all any on"]);
  const off = turn(first, "next", false);
  assert.deepEqual(off, all(["next composer all any on", "next composer workspace:w1 roles.worker off"]));
  assert.deepEqual(turn(off, "next", true), first, "no exception is left");
  const mine = all(["next header workspace:w1 roles.worker on"]);
  assert.deepEqual(turn(turn(mine, "next", false), "next", true), mine);
  assert.deepEqual(turn([], "next", true), all(["next sidebar_right workspace:w1 roles.worker on"]));
  const taken = all(["next header workspace:w1 roles.worker off", "cpu header workspace:w1 roles.worker on"]);
  assert.equal(turn(taken, "next", true).at(-1).side, "sidebar_right");
  assert.equal(turned([], "mcp", own, true, here, home, false)[0].side, "background", "one with no view");
});
