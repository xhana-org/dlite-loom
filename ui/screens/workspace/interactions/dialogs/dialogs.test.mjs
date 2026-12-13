import { test } from "node:test";
import assert from "node:assert/strict";
import { assemble, buildNewChatDialog, buildQuotaDialog, buildSettingsDialog, catalogModels, chatRoles, modelKey, parseCount, STANDALONE } from "./index.ts";
import { GROUPS } from "../../settings/catalog.ts";

const button = (id) => () => ({ kind: "button", id, label: id, run() {} });
const none = () => null;
const blueprint = (over) => ({ title: "t", size: "narrow", nav: false, header: [], banner: [], sections: [], footer: [], ...over });

test("assemble drops null items and keeps blueprint order", () => {
  const specs = { items: { a: button("a"), gone: none, c: button("c") }, sections: {} };
  const view = assemble(blueprint({ header: ["c", "gone", "a"], footer: ["gone"] }), specs, {});
  assert.deepEqual(view.header.map((i) => i.id), ["c", "a"]);
  assert.deepEqual(view.footer, []);
});

test("assemble flattens section lists and drops empty sections without empty text", () => {
  const note = { kind: "note", id: "n", text: "x" };
  const specs = { items: {}, sections: {
    many: () => [{ id: "one", title: "1", items: [note] }, { id: "two", title: "2", items: [] }],
    waiting: () => ({ id: "three", title: "3", items: [], empty: "nothing yet" }),
    gone: none,
  } };
  const view = assemble(blueprint({ sections: ["gone", "many", "waiting"] }), specs, {});
  assert.deepEqual(view.sections.map((s) => s.id), ["one", "three"]);
});

test("assemble passes the context and the status", () => {
  const specs = { items: { a: (ctx) => (ctx.show ? button("a")() : null) }, sections: {}, status: (ctx) => ctx.status };
  assert.equal(assemble(blueprint({ header: ["a"] }), specs, { show: false }).header.length, 0);
  const view = assemble(blueprint({ header: ["a"] }), specs, { show: true, status: "failed" });
  assert.equal(view.header.length, 1);
  assert.equal(view.status, "failed");
});

test("parseCount takes whole numbers within limits", () => {
  const rule = { min: 500, max: 100000 };
  assert.equal(parseCount("5000", rule), 5000);
  assert.equal(parseCount(" 12,000 ", rule), 12000);
  assert.equal(parseCount("499", rule), null);
  assert.equal(parseCount("100001", rule), null);
  assert.equal(parseCount("5e3", rule), null);
  assert.equal(parseCount("-1", rule), null);
  assert.equal(parseCount("", rule), null);
});

const settings = (over) => ({
  values: { "chat.historyLines": 5000, "usage.showUsed": false }, rules: [], problem: null, native: true,
  failure: "", save() {}, close() {}, ...over,
});

test("each setting has one row and the settings window shows every group", () => {
  const keys = GROUPS.flatMap((group) => group.rows.map((row) => row.key));
  assert.equal(new Set(keys).size, keys.length);
  const view = buildSettingsDialog(settings());
  assert.deepEqual(view.sections.map((s) => s.id), GROUPS.map((g) => g.id));
  assert.ok(view.nav);
});

test("settings fields follow the backend's rules and wait for them", () => {
  const saved = [];
  const rules = [
    { key: "chat.historyLines", kind: "count", min: 500, max: 100000, default: 5000 },
    { key: "usage.showUsed", kind: "toggle", default: false },
  ];
  const view = buildSettingsDialog(settings({ rules, save: (key, value) => saved.push([key, value]), problem: "FORMAT", failure: "x" }));
  const fields = view.sections.flatMap((s) => s.items);
  const count = fields.find((f) => f.id === "chat.historyLines");
  assert.equal(count.kind, "count");
  assert.equal(count.fallback, 5000);
  const toggle = fields.find((f) => f.id === "usage.showUsed");
  assert.equal(toggle.kind, "choice");
  assert.equal(toggle.value, "off");
  toggle.pick("on");
  assert.deepEqual(saved, [["usage.showUsed", true]]);
  assert.equal(view.banner[0].tone, "warn");
  assert.equal(view.status, "x");
  const waiting = buildSettingsDialog(settings()).sections.flatMap((s) => s.items);
  assert.ok(waiting.every((f) => f.kind === "note" && f.text === "불러오는 중…"));
});

test("the quota window has one section per agent and locks refresh while one runs", () => {
  const report = (agent, over) => ({ agent, name: agent, windows: [], error: null, manual: false, fetched_at: null, ...over });
  const windows = [{ label: "five_hour", scope: null, used_pct: 80, resets_at: null, summary: true }];
  const ctx = { reports: [report("claude", { windows }), report("agy", { manual: true })], used: false, busy: "claude",
    choose() {}, refresh() {}, close() {} };
  const view = buildQuotaDialog(ctx);
  assert.deepEqual(view.header.map((i) => [i.id, i.pressed]), [["show-left", true], ["show-used", false], ["close", undefined]]);
  assert.deepEqual(view.sections.map((s) => s.id), ["claude", "agy"]);
  const [claude, agy] = view.sections;
  assert.deepEqual(claude.items.map((i) => [i.kind, i.percent, i.level]), [["meter", 20, "warn"]]);
  assert.equal(claude.actions[0].label, "조회 중…");
  assert.ok(agy.actions[0].disabled);
  assert.equal(agy.items[0].kind, "note");
  assert.equal(buildQuotaDialog({ ...ctx, reports: [] }).sections.length, 0);
  assert.equal(buildQuotaDialog({ ...ctx, reports: [] }).empty, "로그인된 에이전트가 없습니다.");
});

const project = {
  nodes: [
    { id: "1", kind: "Role", name: "Orchestrator", key: "orchestrator", docked: ["2", "5"], stack: [] },
    { id: "2", kind: "Model", name: "m", docked: [], stack: [], choices: [
      { provider: "claude", model: "claude-opus-5-5", effort: "high", when: "main" },
      { provider: "codex", model: "gpt-6.2-sol", effort: "medium", off: true },
    ] },
    { id: "3", kind: "Role", name: "reviewer", key: " ", stack: [] },
    { id: "4", kind: "Role", name: "Again", key: "orchestrator", stack: [] },
    { id: "5", kind: "Skill", name: "s", stack: [] },
    { id: "6", kind: "Role", name: "Solo", key: "standalone", stack: [] },
  ],
};
const catalog = [{ name: "codex", models: [{ name: "gpt-6.2-sol", efforts: [{ name: "high" }, { name: "medium", when: "wide" }] },
  { name: "plain", efforts: [] }] }];

const newChat = (over) => ({
  roles: chatRoles(project), catalog: catalogModels(catalog), role: STANDALONE, model: "", ready: true, busy: false, failure: "",
  pickRole() {}, pickModel() {}, create() {}, close() {}, ...over,
});

test("new chat roles come from role nodes, models from the role's model node", () => {
  const roles = chatRoles(project);
  assert.deepEqual(roles.map((r) => [r.key, r.name]), [["orchestrator", "Orchestrator"], ["reviewer", "reviewer"]]);
  assert.deepEqual(roles[0].models, [{ provider: "claude", model: "claude-opus-5-5", effort: "high", when: "main" }]);
  assert.deepEqual(roles[1].models, []);
  assert.deepEqual(catalogModels(catalog).map(modelKey), ["codex\tgpt-6.2-sol\thigh", "codex\tgpt-6.2-sol\tmedium", "codex\tplain\t"]);
});

test("the new chat dialog offers standalone and each role, and the role's models", () => {
  const created = [];
  const view = buildNewChatDialog(newChat({ role: "orchestrator", create: (m, r) => created.push([m.model, r]) }));
  const [role, model] = view.sections[0].items;
  assert.deepEqual(role.options.map((o) => o.value), ["standalone", "orchestrator", "reviewer"]);
  assert.equal(role.value, "orchestrator");
  assert.deepEqual(model.options.map((o) => o.label), ["claude · claude-opus-5-5 · high"]);
  assert.equal(model.options[0].hint, "main");
  assert.deepEqual(view.banner, []);
  const create = view.footer.find((i) => i.id === "create");
  assert.ok(!create.disabled);
  create.run();
  assert.deepEqual(created, [["claude-opus-5-5", "orchestrator"]]);
});

test("a role without models and standalone use the catalog; a missing shell prompt blocks create", () => {
  const reviewer = buildNewChatDialog(newChat({ role: "reviewer", model: "codex\tgpt-6.2-sol\tmedium" }));
  const items = reviewer.sections[0].items;
  assert.equal(items[1].value, "codex\tgpt-6.2-sol\tmedium");
  assert.equal(items[2].id, "role-note");
  const gone = buildNewChatDialog(newChat({ role: "deleted", ready: false }));
  assert.equal(gone.sections[0].items[0].value, STANDALONE);
  assert.equal(gone.sections[0].items[1].value, "codex\tgpt-6.2-sol\thigh");
  assert.equal(gone.banner[0].id, "not-ready");
  assert.ok(gone.footer.find((i) => i.id === "create").disabled);
  const empty = buildNewChatDialog(newChat({ catalog: [] }));
  assert.equal(empty.sections[0].items[1].kind, "note");
  assert.ok(empty.footer.find((i) => i.id === "create").disabled);
});
