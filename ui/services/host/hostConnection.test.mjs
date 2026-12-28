import { createRoot, flush } from "solid-js";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";

// Simulate the desktop window and the two transport boundaries, leaving the host protocol intact.
const mocks = {
  "../native": 'export const desktop = true, localSession = async () => ({secret:"local-only"})',
  "./deviceKey": 'export const signedHello = async name => name, forgetKey = async () => {}, paired = async () => false',
  "./easy": 'export const openEasy = async target => globalThis.openWire(target.host)',
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith("/sessionIndex.ts") && specifier === "../../services/agents")
      return next(specifier + ".ts", context);
    if (context.parentURL?.endsWith("/agents.ts") && specifier === "./host")
      return next("data:text/javascript,export const call=null,listen=null", context);
    if (context.parentURL?.endsWith("/hostConnection.ts")) {
      if (Object.hasOwn(mocks, specifier))
        return { shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(mocks[specifier]) };
      if (["./easyTarget", "./keepLink", "./version"].includes(specifier)) return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
const { createHost } = await import("./hostConnection.ts");

/** A page on the UI of a version. */
const page = (more = {}, version = "1.0.0") => Object.assign(new EventTarget(), { documentElement:{ dataset:{ version } } }, more);

test("local and Easy connections isolate authentication, matching call IDs, events and shutdown", async () => {
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page();
  globalThis.location = { protocol:"http:", host:"localhost" };
  globalThis.sessionStorage = { removeItem() {} };
  const wires = new Map();
  globalThis.openWire = id => {
    const sent = [];
    const wire = { sent, send(text) { sent.push(JSON.parse(text)); }, close(code = 1000) { this.closed = true; this.onclose(code); } };
    wires.set(id, wire);
    return wire;
  };
  globalThis.WebSocket = class {
    constructor() {
      const wire = openWire("origin");
      wire.onmessage = data => this.onmessage({ data });
      wire.onclose = code => this.onclose({ code });
      this.send = wire.send;
      this.close = () => wire.close();
      queueMicrotask(() => this.onopen());
    }
  };
  const target = host => ({ host, relays:[], ticket:null, secret:"" });
  const local = createHost(null), a = createHost(target("a")), b = createHost(target("b"));
  const hosts = [local, a, b];
  const send = (host, data) => wires.get(host.id).onmessage(JSON.stringify(data));
  for (const host of hosts) host.startHost();
  await setImmediate();
  for (const host of hosts) send(host, { t:"challenge", nonce:"n", version:"1.0.0" });
  await setImmediate();
  assert.deepEqual(hosts.map(h => wires.get(h.id).sent[0].credential),
    ["local-only", "loom.device.a", "loom.device.b"]);
  for (const host of hosts) send(host, { t:"welcome", versions:{},
    principal:host === local ? { kind:"local" } : { kind:"device", scope:host === a ? "view" : "manage" } });
  assert.deepEqual(hosts.map(h => h.canNow("manage")), [true, false, true]);
  flush();
  assert.deepEqual(hosts.map(h => h.can("manage")), [true, false, true]);
  const seen = [];
  for (const host of hosts) await host.listen("agent-activity-changed", data => seen.push([host.id, data.tab]));
  const replies = hosts.map(h => h.call("agent_identities", { keys:["t1"] }));
  for (const host of [b, local, a]) send(host, { t:"reply", id:1, ok:host.id });
  assert.deepEqual(await Promise.all(replies), ["origin", "a", "b"]);
  const waiting = a.call("workspace_layout");
  a.stopHost();
  await assert.rejects(waiting, e => e === "OFFLINE");
  for (const host of [a,b]) send(host, { t:"event", name:"agent-activity-changed", data:{ tab:"t1" } });
  assert.deepEqual(seen, [["b", "t1"]]);
  assert.equal(b.currentStatus().link, "open");
  assert.equal(wires.get("a").closed, true);
  wires.get("b").close(4001);
  assert.equal(b.currentStatus().link, "revoked");
  assert.equal(local.currentStatus().link, "open");
  b.stopHost();
  local.stopHost();
});

test("permissions follow the live connection and unanswered calls expire independently", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page();
  globalThis.sessionStorage = { removeItem() {} };
  let wire;
  const sent = [];
  globalThis.openWire = () => wire = {
    send(text) { sent.push(JSON.parse(text)); },
    close() { this.onclose(1000); },
  };
  const host = createHost({ host:"bounded", relays:[], ticket:null, secret:"" });
  const send = msg => wire.onmessage(JSON.stringify(msg));
  const welcome = principal => send({ t:"welcome", versions:{}, principal });
  const seen = [];
  host.watchStatus(s => seen.push([s.link, host.canNow("manage")]));
  host.startHost();
  await setImmediate();
  welcome({ kind:"anonymous" });
  assert.equal(host.canNow("view"), false);
  const pairing = host.call("pair_claim");
  send({ t:"reply", id:sent.at(-1).id, ok:true });
  assert.equal(await pairing, true);
  host.retryNow();
  await setImmediate();
  welcome({ kind:"device", scope:"manage" });
  assert.deepEqual(seen.at(-1), ["open", true]);
  flush();
  assert.equal(host.can("manage"), true);
  const circular = {};
  circular.self = circular;
  await assert.rejects(host.call("bad", circular), TypeError);
  const slow = host.call("quota_refresh_all", {}, "extended");
  const slowId = sent.at(-1).id;
  const waiting = Array.from({ length:31 }, () => assert.rejects(host.call("agent_prompt"), e => e === "UNCONFIRMED"));
  const late = sent.at(-1).id;
  await assert.rejects(host.call("overflow"), e => e === "BUSY");
  assert.equal(sent.length, 33);
  t.mock.timers.tick(120_000);
  await Promise.all(waiting);
  const fresh = host.call("workspace_layout");
  send({ t:"reply", id:late, ok:"old" });
  send({ t:"reply", id:sent.at(-1).id, ok:"fresh" });
  send({ t:"reply", id:slowId, ok:"slow" });
  assert.deepEqual(await Promise.all([fresh, slow]), ["fresh", "slow"]);
  const lost = host.call("workspace_layout");
  wire.onclose(1006);
  assert.deepEqual(seen.at(-1), ["offline", false]);
  assert.equal(host.currentStatus().principal.kind, "anonymous");
  flush();
  assert.equal(host.can("manage"), false);
  await assert.rejects(lost, e => e === "OFFLINE");
  host.stopHost();
  assert.equal(sent.filter(call => call.name === "agent_prompt").length, 31);
});

test("a host's name is kept for while it is offline", async () => {
  const saved = new Map();
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page();
  globalThis.localStorage = { getItem:k => saved.get(k) ?? null, setItem:(k, v) => saved.set(k, v) };
  let wire;
  globalThis.openWire = () => wire = { send() {}, close() { this.onclose(1000); } };
  const target = { host:"named", relays:[], ticket:null, secret:"" };
  const welcome = (principal, name) => wire.onmessage(JSON.stringify({ t:"welcome", versions:{}, principal, name }));
  const host = createHost(target);
  host.startHost();
  await setImmediate();
  welcome({ kind:"anonymous" }, null);
  flush();
  assert.equal(host.hostName(), "");
  welcome({ kind:"device", scope:"view" }, "DESKTOP");
  flush();
  assert.equal(host.hostName(), "DESKTOP");
  host.stopHost();
  assert.equal(createHost(target).hostName(), "DESKTOP");
  delete globalThis.localStorage;
});

test("an observed host batches metadata without subscribing to conversation bodies", async () => {
  const { createSessionIndex } = await import("../../shared/state/sessionIndex.ts");
  const calls = [], listeners = new Map(), updates = [];
  const snapshot = Promise.withResolvers();
  const host = {
    call: async (name,args) => { calls.push([name,args.keys]); return name === "agent_activities" ? snapshot.promise : {}; },
    watchStatus: fn => { fn({link:"open"}); return () => {}; },
    listen: async (name,fn) => { listeners.set(name,fn); return () => listeners.delete(name); },
  };
  let stop;
  const index = createRoot(dispose => {
    stop = dispose;
    return createSessionIndex(host, (id,now) => updates.push([id,now.busy]));
  });
  flush();
  index.sync(["t1","t2"]);
  await setImmediate();
  index.sync(["t1","t2"]);
  listeners.get("agent-activity-changed")({ tab:"t1", activity:{busy:true} });
  listeners.get("agent-activity-changed")({ tab:"not-in-layout", activity:{busy:true} });
  snapshot.resolve({ t1:{busy:false} });
  await setImmediate();
  assert.deepEqual(updates, [["t1",true]]);
  assert.deepEqual(calls, [["agent_identities",["t1","t2"]], ["agent_activities",["t1","t2"]]]);
  stop();
  flush();
  await setImmediate();
  assert.equal(listeners.size, 0);
});

test("the UI takes over the link of the webgate it runs in, and only for that desktop", async () => {
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page({ visibilityState:"visible" });
  const made = [], sent = [];
  globalThis.openWire = id => { made.push(id); return { send() {}, close() {} }; };
  let user;
  globalThis.loomWebgate = { host:"left", leave:null, link:{ start(next) { user = next; }, stop() {}, retry() {} } };
  const other = createHost({ host:"other", relays:[], ticket:null, secret:"" });
  const host = createHost({ host:"left", relays:[], ticket:null, secret:"" });
  delete globalThis.loomWebgate;
  other.startHost();
  host.startHost();
  await setImmediate();
  assert.deepEqual(made, ["other"]);
  const wire = { send(text) { sent.push(JSON.parse(text)); }, close() {} };
  user.opened(wire);
  wire.onmessage(JSON.stringify({ t:"challenge", nonce:"n", version:"1.0.0" }));
  await setImmediate();
  assert.deepEqual(sent, [{ t:"hello", credential:"loom.device.left" }]);
  // A host of another version hangs up on a page that says nothing, and is there all the same.
  const link = () => host.currentStatus().link;
  const another = JSON.stringify({ t:"challenge", nonce:"n", version:"1.0.1" });
  wire.onmessage(another);
  user.ended(1008);
  user.trying();
  assert.equal(link(), "outdated");
  user.ended("NO_ANSWER");
  assert.equal(link(), "offline");
  user.opened(wire);
  wire.onmessage(another);
  user.opened(wire);
  wire.onmessage(JSON.stringify({ t:"challenge", nonce:"n", version:"1.0.0" }));
  assert.equal(link(), "connecting");
  wire.onmessage(JSON.stringify({ t:"welcome", principal:{ kind:"device", scope:"manage" } }));
  assert.equal(host.currentStatus().link, "open");
  user.ended(4010);
  assert.equal(host.currentStatus().link, "elsewhere");
  other.stopHost();
});

test("a page signs in to a host of its own version only, whoever serves the page", async () => {
  for (const target of [null, { host:"other", relays:[], ticket:null, secret:"" }]) {
    globalThis.window = Object.assign(new EventTarget(), { setTimeout });
    globalThis.document = page({ visibilityState:"visible" }, "1.0.0-alpha");
    let wire;
    const sent = [];
    globalThis.openWire = () => wire = { send(text) { sent.push(JSON.parse(text)); }, close() {} };
    const host = createHost(target);
    for (const [version, link] of [["1.0.0-alpha", "connecting"], ["1.0.0", "outdated"], ["1.0.0-alpha-dev-0a", "outdated"], [null, "outdated"]]) {
      if (wire) host.retryNow(); else host.startHost();
      await setImmediate();
      wire.onmessage(JSON.stringify({ t:"challenge", nonce:"n", version }));
      await setImmediate();
      assert.deepEqual([host.currentStatus().link, host.currentStatus().version], [link, version]);
    }
    assert.equal(sent.length, 1);
    host.stopHost();
  }
});

test("a host of another version is signed in to for its update alone", async () => {
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page({ visibilityState:"visible" });
  let wire, sent;
  globalThis.openWire = () => { sent = []; return wire = { send(text) { sent.push(JSON.parse(text)); }, close() {} }; };
  const host = createHost({ host:"old", relays:[], ticket:null, secret:"" });
  const send = message => wire.onmessage(JSON.stringify(message));
  await assert.rejects(host.updateApp(), e => e === "OFFLINE");
  host.startHost();
  await setImmediate();
  send({ t:"challenge", nonce:"n", version:"0.9.0", updates:true });
  assert.equal(host.currentStatus().updates, true);
  await assert.rejects(host.call("workspace_layout"), e => e === "OFFLINE");
  assert.equal(sent.length, 0);
  const asked = host.updateApp();
  await setImmediate();
  assert.deepEqual(sent, [{ t:"hello", credential:"loom.device.old" }]);
  send({ t:"welcome", principal:{ kind:"device", scope:"manage" } });
  await setImmediate();
  assert.equal(host.currentStatus().link, "outdated");
  assert.equal(host.canNow("view"), false);
  assert.deepEqual([sent[1].name, sent[1].args], ["app_update", {}]);
  send({ t:"reply", id:sent[1].id, err:"NETWORK" });
  await assert.rejects(asked, e => e === "NETWORK");
  // Signed in on this connection already.
  const again = host.updateApp();
  await setImmediate();
  assert.deepEqual(sent.slice(2).map(m => m.name), ["app_update"]);
  send({ t:"reply", id:sent[2].id, ok:null });
  await again;
  // Lost before it let the page in.
  host.retryNow();
  await setImmediate();
  send({ t:"challenge", nonce:"n", version:"0.9.0", updates:true });
  const lost = host.updateApp();
  host.stopHost();
  await assert.rejects(lost, e => e === "OFFLINE");
});
