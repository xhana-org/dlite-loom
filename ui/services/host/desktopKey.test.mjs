import test from "node:test";
import assert from "node:assert/strict";

// The desktop app's window: the app answers over IPC, and the webview's storage is not there to use.
const asked = [];
let refuse = false;
const a = "a".repeat(64), b = "b".repeat(64);
const answers = {
  desktop_list: () => [{ host:a, relays:["wss://relay.example"], ticket:null, device:"d1", runtime:"one" }],
  desktop_link_key: ({ id }) => "key of " + id[0],
};
globalThis.isTauri = true;
globalThis.window = globalThis;
globalThis.location = { hash:"" };
globalThis.__TAURI_INTERNALS__ = { invoke: async (name, args) => {
  asked.push([name, args]);
  if (refuse) throw "WRITE";
  return answers[name]?.(args);
} };
const session = new Map();
globalThis.sessionStorage = { getItem: k => session.get(k) ?? null, setItem: (k,v) => session.set(k,v) };
const { adoptLink, dropTicket, selectedTarget, setTargetRuntime, targetSecret, targets, targetsSaved } = await import("./easyTarget.ts");

test("the app keeps the desktops and their keys, in the order they changed", async () => {
  assert.deepEqual(targets().map(t => t.host), [a]);
  assert.equal(await targetSecret(targets()[0]), "key of a");
  asked.length = 0;
  assert.ok(adoptLink("#h=" + b + "&t=bb&r=wss://relay.example"));
  const target = selectedTarget(true);
  assert.deepEqual([target.host, target.secret], [b, undefined]);
  dropTicket(target);
  setTargetRuntime(b, "two");
  await targetsSaved();
  assert.deepEqual(asked, [
    ["desktop_add", { id:b, relays:["wss://relay.example"], ticket:"bb" }],
    ["desktop_spend", { id:b, ticket:"bb" }],
    ["desktop_set_runtime", { id:b, runtime:"two" }],
  ]);
  assert.deepEqual(targets().map(t => [t.host, t.ticket, t.runtime]), [[b, null, "two"], [a, null, "one"]]);
});

test("a link the app could not keep is told, and does not stop the next", async () => {
  refuse = true;
  adoptLink("#h=" + b + "&t=cc&r=wss://relay.example");
  await assert.rejects(targetsSaved(), e => e === "WRITE");
  refuse = false;
  adoptLink("#h=" + b + "&t=dd&r=wss://relay.example");
  await targetsSaved();
});
