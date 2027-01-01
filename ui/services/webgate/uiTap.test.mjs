import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { tapUi } from "./uiTap.ts";

function setup() {
  globalThis.window = { setTimeout };
  const asked = [], named = [], heard = [];
  const raw = { send: text => asked.push(JSON.parse(text)), close(code) { this.onclose(code); } };
  const link = tapUi(raw, version => named.push(version));
  return { raw, link, asked, named, heard, say: message => raw.onmessage(JSON.stringify(message)) };
}
const piece = (path, at, size, text) => ({ t:"asset", path, at, size, data:deflateRawSync(text).toString("base64") });

test("files come over the link beside everything else, which waits for the UI to listen", async () => {
  const { link, asked, named, heard, say } = setup();
  say({ t:"challenge", version:"1.0.0" });
  assert.deepEqual(named, ["1.0.0"]);
  const file = link.read("a.js");
  say(piece("a.js", 0, 5, "abc"));
  for (let i = 0; i < 200 && asked.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(asked.map(a => a.at), [0, 3]);
  link.wire.onmessage = text => heard.push(JSON.parse(text));
  assert.deepEqual(heard, [{ t:"challenge", version:"1.0.0" }]);
  say({ t:"event", data:{ t:"asset" } });
  say(piece("a.js", 3, 5, "de"));
  assert.equal(new TextDecoder().decode(await file), "abcde");
  assert.equal(heard.length, 2);
  const none = link.read("none");
  say({ t:"asset", path:"none", at:0, size:null, data:"" });
  assert.equal(await none, null);
});

test("a link that does not answer is closed, and nothing is read over a closed one", async () => {
  const { link } = setup();
  let code;
  link.wire.onclose = c => { code = c; };
  await assert.rejects(link.read("a.js", 5), e => e === "OFFLINE");
  assert.deepEqual([code, link.open], [1006, false]);
  await assert.rejects(link.read("a.js"), e => e === "OFFLINE");
});

test("an answer behind other messages is waited for while they come", async t => {
  t.mock.timers.enable({ apis:["setTimeout"] });
  const { link, say } = setup();
  let code;
  link.wire.onclose = c => { code = c; };
  say({ t:"challenge", version:"1" });
  const file = link.read("a.js", 5000);
  file.catch(() => {});
  for (let n = 0; n < 4; n++) { t.mock.timers.tick(4000); say({ t:"event" }); }
  assert.equal(link.open, true);
  t.mock.timers.tick(5000);
  assert.deepEqual([code, link.open], [1006, false]);
});
