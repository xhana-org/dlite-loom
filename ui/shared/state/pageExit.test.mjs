import test from "node:test";
import assert from "node:assert/strict";
import { beforePageExit, leavePage } from "./pageExit.ts";

test("target changes wait for every editor and ignore duplicate attempts", async () => {
  const log = [];
  const save = Promise.withResolvers();
  const off = beforePageExit(() => save.promise);
  const draft = beforePageExit(() => { log.push("draft"); });
  const leaving = leavePage(() => log.push("switch"));
  await leavePage(() => log.push("second"));
  assert.deepEqual(log, ["draft"]);
  save.resolve();
  await leaving;
  assert.deepEqual(log, ["draft", "switch"]);
  off();
  draft();
});

test("failed save prevents a target change and releases the exit guard", async () => {
  let visits = 0;
  const off = beforePageExit(() => { throw Error("save"); });
  await assert.rejects(leavePage(() => visits++), /save/);
  assert.equal(visits, 0);
  off();
  await leavePage(() => visits++);
  assert.equal(visits, 1);
});
