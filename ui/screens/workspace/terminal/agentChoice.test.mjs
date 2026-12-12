import { test } from "node:test";
import assert from "node:assert/strict";
import { describe, effortsOf, normalize, plan, waiting } from "./agentChoice.ts";

const claude = { key:"claude", name:"Claude", custom:false, effort:true, switch_model:true, switch_effort:true,
  models:[{ id:"opus", efforts:["low","high"], custom:false }, { id:"claude-next", efforts:["low","high"], custom:true }] };
const agy = { key:"antigravity", name:"Antigravity", custom:false, effort:true, switch_model:false, switch_effort:true, models:[{ id:"g", efforts:["low"], custom:true }] };
const gemini = { key:"gemini", name:"gemini", custom:true, effort:false, switch_model:false, switch_effort:false, models:[] };
const catalog = { providers:[claude, agy, gemini], choice:null };
const pick = (provider, model = "", effort = "") => ({ provider, model, effort });

test("effort follows the picked model and hides for providers without one", () => {
  assert.deepEqual(effortsOf(catalog, pick("claude", "opus")), ["low", "high"]);
  assert.deepEqual(effortsOf(catalog, pick("claude")), []);
  assert.equal(effortsOf(catalog, pick("gemini", "x")), null);
});

test("a saved choice drops what the catalog no longer has", () => {
  assert.deepEqual(normalize(catalog, pick("claude", "opus", "high")), pick("claude", "opus", "high"));
  assert.deepEqual(normalize(catalog, pick("claude", "gone", "high")), pick("claude"));
  assert.deepEqual(normalize(catalog, pick("claude", "opus", "max")), pick("claude", "opus"));
  assert.equal(normalize(catalog, pick("removed")), null);
});

test("a change to a running agent switches, waits for the next launch, or is another agent", () => {
  const running = pick("claude", "opus", "low");
  assert.equal(plan(null, running, claude), null);
  assert.equal(plan(running, running, claude), "same");
  assert.equal(plan(running, pick("claude", "claude-next", "high"), claude), "switch");
  assert.equal(plan(running, pick("claude", "", "low"), claude), "next");
  assert.equal(plan(pick("antigravity", "a", "low"), pick("antigravity", "g", "low"), agy), "next");
  assert.equal(plan(pick("antigravity", "g", "low"), pick("antigravity", "g", "max"), agy), "switch");
  assert.equal(plan(running, pick("gemini"), gemini), "other");
  assert.equal(describe(pick("claude"), claude), "Claude · 기본 모델");
});

test("a switch waiting for the agent says what it waits for", () => {
  assert.equal(waiting(null), "");
  assert.equal(waiting("busy"), "작업이 끝나면 전환");
  assert.equal(waiting("draft"), "CLI 입력창이 비면 전환");
  assert.equal(waiting("applying"), "전환 중");
});
