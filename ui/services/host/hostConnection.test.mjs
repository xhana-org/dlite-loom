import { createRoot, flush } from "solid-js";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";

// Simulate the desktop window and the two transport boundaries, leaving the host protocol intact.
const mocks = {
  "../native": 'export const desktop = true, localSession = async () => ({secret:"local-only"})',
  "./deviceKey": 'export const signedHello = async () => "phone", forgetKey = async () => { globalThis.forgotten = true; }, paired = async () => true',
  "./desktopKey": 'export const signedHello = async name => name, forgetKey = async () => {}, paired = async () => false',
  "./easy": 'export const openEasy = async target => globalThis.openWire(target.host), listenEasy = async () => () => {}',
};
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith("/sessionIndex.ts") && specifier === "../../services/agents")
      return next(specifier + ".ts", context);
    if (context.parentURL?.endsWith("/agents.ts") && specifier === "./host")
      return next("data:text/javascript,export const call=null,listen=null", context);
    if (/\/hostConnection\.ts(\?phone)?$/.test(context.parentURL)) {
      // A phone's page, which its desktop serves over the private network.
      if (specifier === "../native" && context.parentURL.endsWith("?phone"))
        return { shortCircuit:true, url:"data:text/javascript,export const desktop = false, localSession = null" };
      if (Object.hasOwn(mocks, specifier))
        return { shortCircuit:true, url:"data:text/javascript," + encodeURIComponent(mocks[specifier]) };
      if (["./easyTarget", "./hostName", "./keepLink", "./reach", "./version"].includes(specifier)) return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
const { createHost } = await import("./hostConnection.ts");
const { createHost: createPhoneHost } = await import("./hostConnection.ts?phone");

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
    ["local-only", "a", "b"]);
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

/** A page inside its desktop's workspace, that desktop gone, and what covers it. `connect` answers each try. */
async function leftBy(target, connect, create = createHost, code = 1006) {
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page({ visibilityState:"visible" });
  globalThis.location = { protocol:"http:", host:"localhost" };
  globalThis.sessionStorage = { removeItem() {} };
  let wire, up = true;
  globalThis.openWire = () => {
    if (!up) throw connect;
    return wire = { send() {}, close(code = 1000) { this.onclose(code); }, onclose() {} };
  };
  globalThis.WebSocket = class {
    constructor() {
      queueMicrotask(() => {
        if (!up) return this.onclose({ code:1006 });
        const own = openWire();
        own.onmessage = data => this.onmessage({ data });
        own.onclose = code => this.onclose({ code });
        this.send = own.send;
        this.close = () => own.close();
        this.onopen();
      });
    }
    close() {}
  };
  const { createDesktopAway } = await import("../../shell/desktopAway.ts");
  const host = create(target);
  const [cover, end] = createRoot(dispose => [createDesktopAway(() => true, host.hostStatus), dispose]);
  const signIn = async () => {
    wire.onmessage(JSON.stringify({ t:"challenge", nonce:"n", version:"1.0.0" }));
    await setImmediate();
    flush();
    const between = shown();
    wire.onmessage(JSON.stringify({ t:"welcome", principal:target || create !== createHost ? { kind:"device", scope:"manage" } : { kind:"local" } }));
    flush();
    return between;
  };
  const shown = () => cover.lost() ? "start" : cover.reconnecting() ? "veil" : null;
  host.startHost();
  await setImmediate();
  await signIn();
  assert.equal(shown(), null);
  up = false;
  wire.onclose(code);
  flush();
  return { host, shown, signIn, back() { up = true; host.retryNow(); }, stop() { host.stopHost(); end(); } };
}
/** Lets timers that are due run, and what they start. */
async function pass(t, ms) {
  t.mock.timers.tick(ms);
  for (let i = 0; i < 5; i++) await setImmediate();
  flush();
}

test("another desktop that went away leaves the start screen once a try to reach it failed, until it is back", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const { shown, signIn, back, stop } = await leftBy({ host:"gone", relays:[], ticket:null, secret:"" }, "NO_ANSWER");
  assert.equal(shown(), null, "a brief drop shows nothing");
  await pass(t, 500);
  assert.equal(shown(), "start");
  await pass(t, 60_000);
  assert.equal(shown(), "start", "it stays through the tries after");
  back();
  await pass(t, 0);
  assert.equal(await signIn(), "start", "the veil does not come back between the link and the sign-in");
  assert.equal(shown(), null);
  stop();
});

test("a phone on the private network is told why its desktop is away, like one on any other way", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  globalThis.forgotten = false;
  const { host, shown, signIn, back, stop } = await leftBy(null, undefined, createPhoneHost);
  await pass(t, 500);
  assert.deepEqual([shown(), host.currentStatus().problem], ["start", "UNREACHED"]);
  back();
  await pass(t, 0);
  await signIn();
  assert.deepEqual([shown(), host.currentStatus().problem, globalThis.forgotten], [null, null, false]);
  stop();
});

test("a link that ended as unreadable leaves the start screen, as nothing tries again by itself", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  for (const code of [1002, 1009]) {
    const { host, shown, signIn, back, stop } = await leftBy(null, undefined, createPhoneHost, code);
    assert.deepEqual([shown(), host.currentStatus().problem], ["start", "FAILED"]);
    back();
    await pass(t, 0);
    await signIn();
    assert.equal(shown(), null);
    stop();
  }
});

test("a link that looks open is asked when the page is back in front, and closed when nothing comes", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page({ visibilityState:"visible" });
  globalThis.location = { protocol:"https:", host:"pc.tail1.ts.net" };
  globalThis.sessionStorage = { removeItem() {} };
  const sockets = [];
  globalThis.WebSocket = class {
    constructor() { this.sent = []; sockets.push(this); queueMicrotask(() => this.onopen()); }
    send(text) { this.sent.push(JSON.parse(text)); }
    // Its other end is gone: the browser waits for the closing handshake.
    close() { this.closing = true; }
  };
  const host = createPhoneHost(null);
  const say = (at, message) => sockets[at].onmessage({ data:JSON.stringify(message) });
  const signIn = async at => {
    say(at, { t:"challenge", nonce:"n", version:"1.0.0" });
    await setImmediate();
    say(at, { t:"welcome", principal:{ kind:"device", scope:"manage" } });
  };
  const front = () => { document.dispatchEvent(new Event("visibilitychange")); window.dispatchEvent(new Event("online")); };
  host.startHost();
  await setImmediate();
  await signIn(0);
  front();
  say(0, { t:"reply", id:sockets[0].sent.at(-1).id, err:"DENIED" });
  await pass(t, 5000);
  assert.deepEqual([sockets.length, host.currentStatus().link], [1, "open"], "a refusal is an answer");
  front();
  await pass(t, 5000);
  assert.deepEqual([sockets[0].closing, host.currentStatus().link], [true, "offline"]);
  await pass(t, 500);
  await signIn(1);
  assert.equal(host.currentStatus().link, "open");
  host.stopHost();
});

test("a page's own host that restarts is waited for behind the veil, never on the start screen", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const { shown, signIn, back, stop } = await leftBy(null);
  await pass(t, 500);
  assert.equal(shown(), null);
  await pass(t, 100);
  assert.equal(shown(), "veil");
  for (let i = 0; i < 6; i++) { await pass(t, 10_000); assert.equal(shown(), "veil"); }
  back();
  await pass(t, 0);
  await signIn();
  assert.equal(shown(), null);
  stop();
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
  for (const name of [{ a:1 }, 7, "\n\u0000 ", ""]) welcome({ kind:"device", scope:"view" }, name);
  flush();
  assert.equal(host.hostName(), "DESKTOP", "what is no name leaves the one there");
  welcome({ kind:"device", scope:"view" }, "<b>\n" + "가".repeat(100));
  flush();
  assert.equal(host.hostName(), "<b>" + "가".repeat(37), "one line of text");
  welcome({ kind:"device", scope:"view" }, "DESKTOP");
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
  assert.deepEqual(sent, [{ t:"hello", credential:"left" }]);
  wire.onmessage(JSON.stringify({ t:"welcome", principal:{ kind:"device", scope:"manage" } }));
  assert.equal(host.currentStatus().link, "open");
  user.ended(4010);
  assert.equal(host.currentStatus().link, "elsewhere");
  other.stopHost();
});

test("a page opens a host of its own version only, whoever serves the page", async () => {
  for (const target of [null, { host:"other", relays:[], ticket:null, secret:"" }]) {
    globalThis.window = Object.assign(new EventTarget(), { setTimeout });
    globalThis.document = page({ visibilityState:"visible" }, "1.0.0-alpha");
    let wire;
    const sent = [];
    globalThis.openWire = () => wire = { send(text) { sent.push(JSON.parse(text)); }, close() {} };
    const host = createHost(target);
    for (const [version, link] of [["1.0.0-alpha", "connecting"], ["1.0.0", "outdated"], ["1.0.0-alpha+dev.0a", "outdated"], [null, "outdated"]]) {
      if (wire) host.retryNow(); else host.startHost();
      await setImmediate();
      wire.onmessage(JSON.stringify({ t:"challenge", nonce:"n", version }));
      await setImmediate();
      assert.deepEqual([host.currentStatus().link, host.currentStatus().version], [link, version]);
    }
    host.retryNow();
    await setImmediate();
    wire.onmessage(JSON.stringify({ t:"challenge", nonce:"n", version:"1.0.0-alpha<script>" }));
    assert.deepEqual([host.currentStatus().link, host.currentStatus().version], ["outdated", null]);
    host.stopHost();
  }
});

test("a host of another version takes the update alone, and nothing it says is heard", async () => {
  globalThis.window = Object.assign(new EventTarget(), { setTimeout });
  globalThis.document = page({ visibilityState:"visible" });
  let wire, heard = 0;
  const sent = [];
  globalThis.openWire = () => wire = { send(text) { sent.push(JSON.parse(text)); }, close() {} };
  const host = createHost({ host:"old", relays:[], ticket:null, secret:"" });
  const send = message => wire.onmessage(JSON.stringify(message));
  host.listen("workspaces-changed", () => heard++);
  host.startHost();
  await setImmediate();
  send({ t:"challenge", nonce:"n", version:"0.9.0" });
  await setImmediate();
  send({ t:"welcome", principal:{ kind:"device", scope:"manage" } });
  send({ t:"event", name:"workspaces-changed", data:1 });
  assert.deepEqual([host.currentStatus().link, host.canNow("view"), heard], ["outdated", false, 0]);
  await assert.rejects(host.call("workspace_layout"), e => e === "OFFLINE");
  const asked = host.call("app_update");
  assert.deepEqual(sent.map(m => m.name ?? m.t), ["hello", "app_update"]);
  send({ t:"reply", id:sent[1].id, err:"NETWORK" });
  await assert.rejects(asked, e => e === "NETWORK");
  wire.onclose(1006);
  assert.equal(host.currentStatus().link, "offline");
  host.stopHost();
});
