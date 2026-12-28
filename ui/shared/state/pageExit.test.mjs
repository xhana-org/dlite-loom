import { registerHooks } from "node:module";
import { flush } from "solid-js";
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

test("what cannot be saved holds the user on a desktop that is there, and not on one that went away", async () => {
  const mocks = {
    "../../services/host": "export const activeHost = { id:'gone', viaEasy:true, currentStatus:() => ({ link:globalThis.link }) }",
    "../../services/host/easyTarget": "export const adoptLink = null, selectTarget = id => globalThis.went.push(id), targetsSaved = async () => {}",
  };
  registerHooks({
    resolve(specifier, context, next) {
      if (!context.parentURL?.endsWith("/hostNavigation.ts")) return next(specifier, context);
      return next(Object.hasOwn(mocks, specifier) ? "data:text/javascript," + encodeURIComponent(mocks[specifier]) : specifier === "./pageExit" ? "./pageExit.ts" : specifier, context);
    },
  });
  globalThis.went = [];
  globalThis.location = { reload:() => went.push("reload") };
  const { exitFailed, openHost } = await import("./hostNavigation.ts");
  const off = beforePageExit(() => { throw "OFFLINE"; });
  globalThis.link = "open";
  await openHost("origin");
  flush();
  assert.deepEqual([went, exitFailed()], [[], true]);
  globalThis.link = "offline";
  await openHost("origin");
  flush();
  assert.deepEqual([went, exitFailed()], [["origin", "reload"], false]);
  off();
});
