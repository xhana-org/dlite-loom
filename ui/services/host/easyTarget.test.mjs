import test from "node:test";
import assert from "node:assert/strict";
import { nameOf, saveAlias } from "./hostName.ts";
import { adoptLink, dropTicket, passOver, selectTarget, selectedTarget, targets } from "./easyTarget.ts";

function storage() {
  const data = new Map();
  return { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v) };
}

test("host selection, credentials and one-time tickets are independent", () => {
  globalThis.location = { hash: "" };
  globalThis.localStorage = storage();
  globalThis.sessionStorage = storage();
  const a = "a".repeat(64), b = "b".repeat(64);
  const link = (host, ticket) => "#h=" + host + "&t=" + ticket + "&r=wss://relay.example";
  assert.equal(selectedTarget(true), null);
  assert.ok(adoptLink(link(a, "aa")));
  const first = selectedTarget(true);
  assert.ok(adoptLink(link(b, "bb")));
  const second = selectedTarget(true);
  assert.notEqual(first.secret, second.secret);
  assert.ok(adoptLink(link(a, "cc")));
  dropTicket(first);
  assert.equal(selectedTarget(true).ticket, "cc");
  assert.equal(selectedTarget(true).secret, first.secret);
  dropTicket(second);
  selectTarget(b);
  assert.equal(selectedTarget(false).ticket, null);
  assert.equal(selectedTarget(false).host, b);
  assert.equal(targets().length, 2);
  assert.equal(adoptLink("#h=" + "c".repeat(64)), false);
  assert.equal(selectedTarget(true).host, b);
  // The one picked last is where a new window starts.
  assert.deepEqual(targets().map(t => t.host), [b, a]);
  selectTarget("origin");
  assert.equal(selectedTarget(true), null);
  // A new window of a page that a desktop serves starts at that one, whatever else was paired in it.
  selectTarget(a);
  assert.equal(selectedTarget(true).host, a);
  globalThis.sessionStorage = storage();
  assert.equal(selectedTarget(true), null);
  assert.equal(selectedTarget(false).host, a);
});

test("a desktop the user would not open does not stand in the way of the others", () => {
  globalThis.location = { hash: "" };
  globalThis.localStorage = storage();
  globalThis.sessionStorage = storage();
  const a = "a".repeat(64), b = "b".repeat(64);
  const link = host => "#h=" + host + "&t=aa&r=wss://relay.example";
  const hosts = () => targets().map(t => t.host);
  adoptLink(link(a));
  dropTicket(selectedTarget(false));
  assert.equal(passOver(selectedTarget(false)), false);
  // Its link was not used yet: nothing of it stays.
  adoptLink(link(b));
  assert.equal(passOver(selectedTarget(false)), true);
  assert.deepEqual([hosts(), selectedTarget(false).host], [[a], a]);
  adoptLink(link(b));
  dropTicket(selectedTarget(false));
  assert.equal(passOver(selectedTarget(false)), true);
  assert.deepEqual([hosts(), selectedTarget(false).host], [[a, b], a]);
  globalThis.localStorage = storage();
  adoptLink(link(b));
  assert.equal(passOver(selectedTarget(false)), true);
  assert.equal(selectedTarget(false), null);
});

test("a desktop goes by the name its link tells, and by the user's own for it before that", () => {
  globalThis.location = { hash:"" };
  globalThis.localStorage = storage();
  globalThis.sessionStorage = storage();
  const a = "a".repeat(64), link = name => "#h=" + a + "&t=aa&r=wss://relay.example" + name;
  adoptLink(link(""));
  assert.equal(nameOf(a), "aaaaaaaaaa");
  adoptLink(link("&n=" + encodeURIComponent("거실 PC & 서버")));
  assert.equal(nameOf(a), "거실 PC & 서버");
  adoptLink(link(""));
  assert.equal(nameOf(a), "거실 PC & 서버", "a link without one leaves the one there");
  saveAlias(a, " 집 ");
  assert.equal(nameOf(a), "집");
});
