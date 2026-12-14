import { chatSelection, modelKey } from "./newChat.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { describe, effortsOf, plan, sameChoice, waiting, withModel } from "./agentChoice.ts";

const claude = { key:"claude", name:"Claude", custom:false, effort:true, efforts:["low","high","max"], switch_model:true, switch_effort:true,
  models:[{ id:"opus", efforts:["low","high"], custom:false }, { id:"claude-next", efforts:["low","high"], custom:true }] };
const agy = { key:"antigravity", name:"Antigravity", custom:false, effort:true, switch_model:false, switch_effort:true, models:[{ id:"g", efforts:["low"], custom:true }] };
const catalog = { providers:[claude, agy], recent:[] };
const pick = (provider, model = "", effort = "") => ({ provider, model, effort });

test("a newly entered model preserves the running effort only when supported", () => {
  assert.equal(withModel(catalog,pick("claude","opus","high"),"claude-next").effort,"high");
  assert.equal(withModel(catalog,pick("claude","opus","max"),"claude-next").effort,"");
});

test("effort follows the picked model and hides for providers without one", () => {
  assert.deepEqual(effortsOf(catalog, pick("claude", "opus")), ["low", "high"]);
  assert.deepEqual(effortsOf(catalog, pick("claude")), []);
});

test("a change to a running agent switches or needs a CLI that can make it", () => {
  const running = pick("claude", "opus", "low");
  assert.equal(plan(running, running, claude), "same");
  assert.equal(plan(running, pick("claude", "claude-next", "high"), claude), "switch");
  assert.equal(plan(running, pick("claude", "", "low"), claude), "next");
  assert.equal(plan(pick("antigravity", "a", "low"), pick("antigravity", "g", "low"), agy), "next");
  assert.equal(plan(pick("antigravity", "g", "low"), pick("antigravity", "g", "max"), agy), "switch");
  assert.equal(describe(pick("claude"), claude), "Claude · 기본 모델");
});

test("a switch waiting for the agent says what it waits for", () => {
  assert.equal(waiting(null), "");
  assert.equal(waiting("busy"), "작업이 끝나면 전환");
  assert.equal(waiting("draft"), "CLI 입력창이 비면 전환");
  assert.equal(waiting("applying"), "전환 중");
});

test("a model the running agent reported takes the provider's effort levels", () => {
  assert.deepEqual(effortsOf(catalog, pick("claude", "claude-sonnet-5-5-20261001")), ["low", "high", "max"]);
  assert.deepEqual(effortsOf(catalog, pick("claude", "opus")), ["low", "high"]);
});

test("what the terminal could not learn reads as unknown, not as a default", () => {
  const running = pick("claude", "claude-sonnet-5-5", "");
  assert.equal(describe(running, claude, { model:true, effort:false }), "Claude · claude-sonnet-5-5 · effort 알 수 없음");
  assert.equal(describe(pick("claude"), claude, { model:false, effort:false }), "Claude · 모델 알 수 없음 · effort 알 수 없음");
  assert.equal(describe(pick("claude", "opus"), claude), "Claude · opus");
  assert.ok(sameChoice(running, { ...running }));
  assert.ok(!sameChoice(running, pick("claude", "opus")));
  assert.ok(!sameChoice(running, null));
});

test("a saved full model and effort are available before launch, including with an empty project", () => {
  const picked = pick("claude","claude-next","ultra");
  const data = { providers:[{ ...claude, models:[{ id:picked.model, custom:true, efforts:["low","ultra"] }] }] };
  const empty = chatSelection([], [], "standalone", modelKey(picked), data);
  assert.deepEqual(empty.picked,picked);
  assert.deepEqual(empty.efforts.map(m=>m.effort), ["low","ultra"]);
  const bare = { providers:[{ ...claude, key:"mine", custom:true, effort:false, models:[{ id:"m", custom:true, efforts:[] }] }] };
  assert.deepEqual(chatSelection([], [], "standalone", "", bare).models.map(modelKey), ["mine\tm\t"]);
  assert.deepEqual(chatSelection([], [], "standalone", "", { providers:[{ ...bare.providers[0], models:[] }] }).models, []);
  const project = chatSelection([], [picked], "standalone", "", data);
  assert.equal(project.families.length,1);
  assert.equal(project.efforts.filter(m=>m.effort==="ultra").length,1);
  assert.equal(project.picked,picked);
});

test("a trial stays local until the shared catalog includes the successful model",()=>{
  const trial=pick("claude","claude-future","new");
  const draft=chatSelection([],[],"standalone",modelKey(trial),catalog,trial);
  assert.deepEqual(draft.picked,trial);
  assert.deepEqual(draft.efforts.map(m=>m.effort),["","low","high","max","new"]);
  assert.equal(chatSelection([],[],"standalone","",catalog).families.some(m=>m.model===trial.model),false);
});

test("recently started providers and models come first, the rest keep their order", async () => {
  const { recentFirst } = await import("./newChat.ts");
  const models = [pick("claude","opus","high"), pick("claude","sonnet",""), pick("codex","gpt",""), pick("antigravity","g","")];
  const tree = recentFirst(models, [pick("codex","gpt"), pick("claude","sonnet")]);
  assert.deepEqual(tree.map(p=>p.provider), ["codex","claude","antigravity"]);
  assert.deepEqual(tree[1].families.map(m=>m.model), ["sonnet","opus"]);
});

test("a new session starts on the most recent choice still on the list", () => {
  const models = [{provider:"claude",model:"opus",effort:"high"},{provider:"codex",model:"gpt",effort:""}];
  const picked = chatSelection([], models, "standalone", "", { providers:[], recent:[pick("gone","x"), pick("codex","gpt")] }).picked;
  assert.equal(modelKey(picked), modelKey(models[1]));
});
