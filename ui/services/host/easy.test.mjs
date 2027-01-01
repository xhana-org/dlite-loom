import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";
import { finalizeEvent, getPublicKey } from "nostr-tools/pure";
import { decrypt, encrypt, getConversationKey } from "nostr-tools/nip44";

registerHooks({ resolve: (specifier, context, next) =>
  next(/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier) ? specifier + ".ts" : specifier, context) });

const desktop = new Uint8Array(32).fill(7), phone = new Uint8Array(32).fill(9);
const key = getConversationKey(desktop, getPublicKey(phone));
const target = { host:getPublicKey(desktop), relays:["wss://a", "wss://b"], ticket:null, secret:"09".repeat(32) };

/** Two relays and a browser whose WebRTC finds one candidate late and never says it has them all. */
async function setup(t) {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const net = { relays:[], heard:[], peer:null };
  globalThis.window = globalThis;
  globalThis.WebSocket = class {
    static CONNECTING = 0; static OPEN = 1;
    readyState = 0;
    constructor() { net.relays.push(this); }
    send(frame) { const [kind, event] = JSON.parse(frame); if (kind === "EVENT") net.heard.push(JSON.parse(decrypt(event.content, key))); }
    open() { this.readyState = 1; this.onopen(); }
    close() { this.readyState = 3; }
  };
  globalThis.RTCPeerConnection = class extends EventTarget {
    connectionState = "new";
    constructor() { super(); net.peer = this; }
    createDataChannel() { return this.channel = {}; }
    async createOffer() { return { sdp:"offer" }; }
    async setLocalDescription(d) { this.localDescription = d; }
    async setRemoteDescription(d) { this.answer = d.sdp; }
    async addIceCandidate({ candidate }) { (this.added ??= []).push(candidate); }
    close() { this.connectionState = "closed"; }
    find(candidate) { this.dispatchEvent(Object.assign(new Event("icecandidate"), { candidate:{ candidate } })); }
  };
  const { openEasy, askEasy, listenEasy } = await import("./easy.ts");
  const settle = async () => { for (let i = 0; i < 10; i++) await setImmediate(); };
  const say = body => net.relays[0].onmessage({ data:JSON.stringify(["EVENT", "preset", finalizeEvent({ kind:25050, created_at:Math.floor(Date.now() / 1000),
    tags:[], content:encrypt(JSON.stringify({ v:1, session:net.heard[0]?.session, ...body }), key) }, desktop)]) });
  const start = async (failed, open = openEasy) => {
    const run = { end:null };
    open(target, failed).then(wire => { run.end = wire; }, why => { run.end = why; });
    await settle();
    return run;
  };
  return { net, askEasy, listenEasy, start, settle, say, pass:async ms => { t.mock.timers.tick(ms); await settle(); } };
}

test("the offer goes out with the first relay, and candidates follow without anyone waiting for them", async t => {
  const { net, start, settle, say, pass } = await setup(t);
  const run = await start(0);
  assert.deepEqual(net.heard, []);
  net.relays[0].open();
  await settle();
  assert.deepEqual(net.heard.map(m => [m.type, m.sdp]), [["offer", "offer"]]);
  net.peer.find("candidate:late");
  net.peer.find("candidate:later");
  await pass(100);
  assert.deepEqual(net.heard.at(-1).candidates, ["candidate:late", "candidate:later"]);
  // The desktop's may come before its answer does.
  say({ type:"candidates", candidates:["candidate:pc"] });
  say({ type:"answer", sdp:"answer" });
  await settle();
  assert.deepEqual([net.peer.answer, net.peer.added], ["answer", ["candidate:pc"]]);
  net.peer.channel.onopen();
  await settle();
  assert.equal(typeof run.end.send, "function");
});

test("each step has its time, and more of it after a try that failed", async t => {
  const { net, start, settle, pass } = await setup(t);
  let run = await start(0);
  await pass(2999);
  assert.equal(run.end, null);
  await pass(1);
  assert.equal(run.end, "NO_RELAY");
  run = await start(1);
  net.relays.at(-1).open();
  await settle();
  await pass(5999);
  assert.equal(run.end, null);
  await pass(1);
  assert.equal(run.end, "NO_ANSWER");
});

test("what the relays or the desktop say no to ends at once", async t => {
  const { net, start, settle, say } = await setup(t);
  let run = await start(0);
  for (const relay of net.relays) relay.onerror();
  await settle();
  assert.equal(run.end, "NO_RELAY");
  net.relays.length = 0;
  run = await start(0);
  net.relays[0].open();
  await settle();
  say({ type:"error", code:"DENIED" });
  await settle();
  assert.equal(run.end, "DENIED");
  for (const code of ["constructor", 4010, { a:1 }, "<img onerror=alert(1)>", undefined]) {
    net.relays.length = net.heard.length = 0;
    run = await start(0);
    net.relays[0].open();
    await settle();
    say({ type:"error", code });
    await settle();
    assert.equal(run.end, "FAILED", String(code));
  }
});

test("only a version is heard in the answer to whether a desktop is there", async t => {
  const { net, askEasy, start, settle, say } = await setup(t);
  for (const version of ["<img src=x onerror=alert(1)>", "javascript:alert(1)", "../../x", "1".repeat(65), 9, { toString:"x" }, ["1"], undefined]) {
    let heard = "none";
    net.relays.length = net.heard.length = 0;
    await start(v => { heard = v; }, askEasy);
    net.relays[0].open();
    await settle();
    say({ type:"here", version, run:"alert(1)", __proto__:{ on:false } });
    await settle();
    assert.equal(heard, null, JSON.stringify(version));
  }
});

test("a desktop that says it is up is heard without being asked anything", async t => {
  const { net, listenEasy, settle, say } = await setup(t);
  let ups = 0;
  const close = await listenEasy(target, () => ups++);
  net.relays[0].open();
  say({ type:"here", version:"1" });
  say({ type:"up" });
  await settle();
  assert.deepEqual([ups, net.heard, net.peer], [1, [], null]);
  close();
  assert.ok(net.relays.every(relay => relay.readyState === 3));
});

test("a desktop asked whether it is there says its version, and no link is made for it", async t => {
  const { net, askEasy, start, settle, say, pass } = await setup(t);
  let version;
  const ask = async () => { version = "none"; net.relays.length = net.heard.length = 0; return start(v => { version = v; }, askEasy); };
  let run = await ask();
  net.relays[0].open();
  await settle();
  const { session, ...body } = net.heard[0];
  assert.deepEqual(body, { v:1, type:"ask" });
  say({ type:"here", version:"0.9.1" });
  await settle();
  assert.deepEqual([version, net.peer, net.relays[0].readyState], ["0.9.1", null, 3]);
  // Late is not in time, and is heard all the same.
  run = await ask();
  await pass(2000);
  net.relays[0].open();
  await settle();
  await pass(2999);
  assert.equal(run.end, null, "the wait is from when it was asked");
  await pass(1);
  assert.deepEqual([run.end, version], ["NO_ANSWER", "none"]);
  say({ type:"here", version:"0.9.2" });
  await settle();
  assert.deepEqual([version, net.relays[0].readyState], ["0.9.2", 3]);
  run = await ask();
  await pass(3000);
  assert.equal(run.end, "NO_RELAY");
  await pass(9000);
  assert.equal(net.relays[0].readyState, 3, "nothing is left open");
});
