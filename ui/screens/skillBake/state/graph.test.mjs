import { test } from "node:test";
import assert from "node:assert/strict";
import { addNode, at, canConnect, canDock, choose, children, deletable, detach, dock, held, hostOf, idOf, isNodeId, places, removeSelected, renameId, rewire, roots, idProblem, showSystem, withoutSystem } from "./graph.ts";
import { transition } from "./session.ts";
import { readFileSync as read } from "node:fs";
import { createMemo, createRoot, deep, flush } from "solid-js";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { ports, routes, snap } from "../graph/ports.ts";
import { chord } from "../../../shared/interactions/shortcuts.ts";
import { rewrite } from "./words.ts";
import { originalOf, sameSaid } from "./originals.ts";

// skill_bake owns these rules; the desktop app hands the same file to the UI.
const rules = JSON.parse(read(new URL("../../../../modules/skill_bake/graph-rules.json", import.meta.url), "utf8"));
const blockTemplates = JSON.parse(read(new URL("../../../../modules/skill_bake/embedded/block-templates.json", import.meta.url), "utf8"));
const inject = JSON.parse(read(new URL("../../../../modules/skill_bake/embedded/inject.json", import.meta.url), "utf8"));
const cases = JSON.parse(read(new URL("../../../../modules/skill_bake/tests/graph-cases.json", import.meta.url), "utf8"));

// Node runs these tests directly, without Vite's raw text loader.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith(".") && !/\.\w+(\?raw)?$/.test(specifier))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith("?raw")) return next(url, context);
    const text = readFileSync(new URL(url), "utf8");
    return { format: "module", shortCircuit: true, source: "export default " + JSON.stringify(text) };
  },
});
globalThis.sessionStorage = { getItem:() => null, setItem() {} };
const { work } = await import("./workspaceStore.ts");
hooks.deregister();
work.useRules(rules);
const { useTemplates, defaultBlocksFor } = await import("./blockTemplates.ts");
useTemplates({ ...blockTemplates, slots: inject });
flush();

const empty = () => ({ entry: {}, roles: {}, skills: {}, docs: {}, commands: {}, plugins: {}, models: {} });
/** A small pipeline in the shape the shipped one has: the entry, two roles, skills, a command list and model preferences. */
const routing = () => ({
  ...empty(),
  entry: { position: [0, 0] },
  roles: {
    lead: { position: [300, 0], stack: ["skills.delegate"] },
    worker: {
      position: [300, 240], stack: ["skills.ask", "roles.worker.commands", "roles.worker.modelPreferences"],
    },
  },
  skills: { delegate: {}, ask: {} },
  commands: { "roles.worker.commands": { commands: { open: {}, send: {} } } },
  models: { "roles.worker.modelPreferences": { modelPreferences: ["claude/opus/high", "codex/gpt-6.2-sol/medium"] } },
  edges: [{ from: "entry", to: "roles.lead" }, { from: "entry", to: "roles.worker" }, { from: "roles.lead", to: "roles.worker" }],
});
const state = (preset = routing()) => ({ preset, rules, session: { document: "entry", selected: ["entry"], gesture: { type: "idle" }, mode: "edit" } });

test("dock and connect answers match the shared skill_bake cases", () => {
  const preset = cases.preset;
  for (const c of cases.dock)
    assert.equal(canDock(rules, preset, c.kind, c.host, c.moving), c.expect, JSON.stringify(c));
  for (const c of cases.connect)
    assert.equal(canConnect(rules, preset, c.from, c.to, c.except && { from: c.except[0], to: c.except[1] }), c.expect, JSON.stringify(c));
  for (const c of cases.ids)
    assert.equal(isNodeId(c.id), c.expect, JSON.stringify(c));
  assert.equal(ports({ x: 0, y: 0, width: 100, height: 60 }).length, rules.ports);
  assert.equal(canDock(undefined, preset, "Skill", "roles.lead"), false);
});

test("every node is found by its path, and the canvas stands what no stack holds", () => {
  const preset = routing();
  preset.skills.free = { position: [9, 9] };
  preset.commands.commands = { position: [1, 2], commands: { relay: {} } };
  preset.plugins["plugins-2"] = { plugins: ["a", "b"] };
  assert.equal(at(preset, "roles.worker.commands").kind, "Command");
  assert.equal(at(preset, "roles.worker.modelPreferences").kind, "Model");
  assert.equal(at(preset, "roles.lead.commands"), undefined, "a role with no list has no list node");
  assert.equal(at(preset, "commands").kind, "Command");
  assert.equal(at(preset, "roles.worker.commands.open").kind, "CommandDoc");
  assert.equal(at(preset, "commands.relay").kind, "CommandDoc");
  assert.equal(at(preset, "commands.open"), undefined, "a command is its list's");
  assert.equal(at(preset, "plugins.next").kind, "PluginDoc");
  assert.equal(held(at(preset, "plugins-2")), 2);
  assert.equal(at(preset, "skills.toString"), undefined, "a path names only what the preset holds");
  assert.deepEqual(roots(preset), ["entry", "roles.lead", "roles.worker", "skills.free", "commands", "plugins-2"], "one no stack holds stands alone, with nothing said of it");
  assert.deepEqual(children(preset, "roles.worker"), ["skills.ask", "roles.worker.commands", "roles.worker.modelPreferences"]);
  assert.equal(hostOf(preset, "roles.worker.commands"), "roles.worker");
  assert.equal(hostOf(preset, "commands"), undefined);
  assert.equal(idOf("roles.worker"), "worker");
});

test("default blocks follow skill_bake's templates, one layout per kind", () => {
  assert.deepEqual(defaultBlocksFor("Entry").map((b) => b.title.text), ["Rules"]);
  assert.deepEqual(defaultBlocksFor("Model"), []);
  const first = defaultBlocksFor("Role");
  assert.deepEqual(first[0].title, { text: "Role" }, "a new node's titles are words");
  first[0].title = { text: "changed" };
  assert.notDeepEqual(defaultBlocksFor("Role")[0].title, { text: "changed" }, "each call returns a fresh copy");
});

test("a changed text keeps its English, an emptied one has none left", () => {
  const words = { text: "워커 열기", en: "Open a worker" };
  assert.equal(rewrite(words, "워커 열기"), words);
  assert.deepEqual(rewrite(words, "워커 하나 열기"), { text: "워커 하나 열기", en: "Open a worker" });
  assert.deepEqual(rewrite(words, " "), { text: " " });
  assert.deepEqual(rewrite(undefined, "새 글"), { text: "새 글" });
  createRoot((dispose) => {
    work.load({ ...empty(), skills: { s: { description: words, blocks: [{ title: { text: "규칙", en: "Rules" }, body: { text: "짧게", en: "Be brief" } }] } } }, "skills.s");
    flush();
    work.describe("워커 열기");
    work.updateBlock(0, { body: "길게" });
    flush();
    const saved = work.capture().skills.s;
    assert.deepEqual(saved.description, words, "untouched text keeps its English");
    assert.deepEqual(saved.blocks[0].body, { text: "길게", en: "Be brief" }, "changed text keeps its English until it is translated again");
    dispose();
  });
});

test("the English view writes only the translation, and a field with no text has none to write", () => {
  createRoot((dispose) => {
    work.load({ ...empty(), skills: { s: { description: { text: "워커 열기" }, blocks: [
      { title: { text: "규칙" }, body: { text: "짧게" } },
      { title: { text: "보고" }, body: { text: "" } },
    ] } } }, "skills.s");
    flush();
    work.showEnglish(true);
    flush();
    work.describe("Open a worker");
    work.updateBlock(0, { body: "Be brief" });
    work.updateBlock(0, { title: "Rules" });
    work.updateBlock(1, { body: "Orphan" });
    flush();
    let saved = work.capture().skills.s;
    assert.deepEqual(saved.blocks[0].title, { text: "규칙", en: "Rules" }, "a title translates like its body");
    assert.deepEqual(saved.description, { text: "워커 열기", en: "Open a worker" });
    assert.deepEqual(saved.blocks.map((b) => b.body), [{ text: "짧게", en: "Be brief" }, { text: "" }]);
    work.updateBlock(0, { body: "" });
    flush();
    assert.deepEqual(work.capture().skills.s.blocks[0].body, { text: "짧게" }, "an emptied translation is dropped");
    work.showEnglish(false);
    dispose();
  });
});

test("imported text wraps in a text block, named by its file", async () => {
  work.load(empty());
  const text = "Custom guide text";
  await work.importDocuments([["docs/Guide.md", text], ["notes.yaml", text], ["다른 글.md", text], ["docs/guide.md", text]]);
  flush();
  assert.deepEqual(Object.keys(work.capture().skills), ["guide", "notes", "skill", "guide-2"], "a file's name, written as an id; a taken one the next free number");
  assert.deepEqual(work.capture().skills.guide.blocks[0].body, { text });
});

test("live preview tracks nested changes and keeps the original document", () => {
  createRoot((dispose) => {
    work.load(routing(), "roles.lead");
    flush();
    const input = createMemo(() => deep(work.state.preset));
    const before = input();
    work.addBlock();
    flush();
    const custom = work.page.node.blocks.length - 1;
    assert.ok(!work.page.node.blocks[custom].title, "a new block comes last, untitled");
    work.updateBlock(custom, { body: "Custom" });
    work.send({ type: "preview" });
    work.setting("roles.worker", "messageLang", "French");
    flush();
    assert.equal(input().roles.worker.settings.messageLang, "French");
    assert.equal(before.roles.worker.settings, undefined);
    work.setting("roles.worker", "messageLang", "");
    flush();
    assert.equal(input().roles.worker.settings, undefined, "an emptied setting leaves no settings behind");
    assert.deepEqual(input().roles.lead.blocks[custom].body, { text: "Custom" });
    dispose();
  });
});

test("dragging cards keeps both store stacks and orders role lists by their paths", () => {
  work.load(routing());
  flush();
  const worker = work.state.preset.roles.worker.stack;
  const lead = work.state.preset.roles.lead.stack;
  function move(path, to, before) {
    assert.ok(work.dock(path, "roles.worker", to, false, { x: 0, y: 0 }, before));
    flush();
    assert.equal(work.state.preset.roles.worker.stack, worker);
    assert.equal(work.state.preset.roles.lead.stack, lead);
  }
  move("skills.ask", "roles.worker", "roles.worker.modelPreferences");
  assert.deepEqual([...worker], ["roles.worker.commands", "skills.ask", "roles.worker.modelPreferences"]);
  move("roles.worker.modelPreferences", "roles.worker", "roles.worker.commands");
  assert.deepEqual([...worker], ["roles.worker.modelPreferences", "roles.worker.commands", "skills.ask"]);
  move("roles.worker.modelPreferences", "roles.worker");
  assert.deepEqual([...worker], ["roles.worker.commands", "skills.ask", "roles.worker.modelPreferences"]);
  move("skills.ask", "roles.lead", "skills.delegate");
  assert.deepEqual([...worker], ["roles.worker.commands", "roles.worker.modelPreferences"]);
  assert.deepEqual([...lead], ["skills.ask", "skills.delegate"]);
});

test("a document is one node wherever it is stacked: carried it moves, copied it links", () => {
  const s = state();
  assert.equal(dock(s, "skills.delegate", "roles.lead", "roles.worker", true, { x: 0, y: 0 }), "skills.delegate");
  assert.deepEqual(s.preset.roles.lead.stack, ["skills.delegate"]);
  assert.deepEqual(s.preset.roles.worker.stack, ["skills.ask", "roles.worker.commands", "roles.worker.modelPreferences", "skills.delegate"], "a copy is the same skill, linked");
  assert.equal(dock(s, "skills.delegate", "roles.lead", "roles.worker", false, { x: 0, y: 0 }), undefined, "no host holds a node twice");
  assert.equal(dock(s, "skills.ask", "roles.worker", "roles.worker", false, { x: 0, y: 0 }, "roles.worker.commands"), "skills.ask", "carried within its host it moves");
  assert.equal(dock(s, "skills.delegate", "roles.lead", undefined, false, { x: 5.4, y: 6.6 }), "skills.delegate");
  assert.equal(s.preset.skills.delegate.position, undefined, "still stacked on the worker, it stands nowhere of its own");
  assert.equal(dock(s, "skills.delegate", "roles.worker", undefined, false, { x: 5.4, y: 6.6 }), "skills.delegate");
  assert.deepEqual(s.preset.skills.delegate.position, [5, 7], "stacked nowhere, it stands where it was left, in whole units");
  assert.ok(roots(s.preset).includes("skills.delegate"));
  assert.equal(dock(s, "skills.delegate", undefined, "entry", false, { x: 0, y: 0 }), undefined, "the entry holds no stack");
});

test("a new list stacks on the one selected role that takes it, else stands alone", () => {
  const s = state();
  const node = { commands: { talk: { inline: true } } };
  s.session.selected = [];
  addNode(s, "Command", { id: "", node });
  assert.equal(s.session.document, "commands");
  assert.ok(s.preset.commands.commands.position);
  s.session.selected = ["roles.lead"];
  s.session.document = "roles.lead";
  addNode(s, "Command", { id: "", node: structuredClone(node) });
  assert.deepEqual(s.preset.commands["roles.lead.commands"], node, "stacked, it has no place of its own");
  assert.deepEqual(s.preset.roles.lead.stack, ["skills.delegate", "roles.lead.commands"]);
  addNode(s, "Skill", { id: "ask", node: { description: { text: "받은 글" } } });
  assert.deepEqual(s.preset.skills["ask-2"].description, { text: "받은 글" }, "one made elsewhere keeps its words and takes a free name");
});

test("a list is one role's: carried it moves and is named after the role, copied it is another", () => {
  const s = state();
  const words = structuredClone(s.preset.commands["roles.worker.commands"]);
  assert.equal(dock(s, "roles.worker.commands", "roles.worker", "roles.lead", false, { x: 0, y: 0 }), "roles.lead.commands");
  assert.deepEqual(Object.keys(s.preset.commands), ["roles.lead.commands"]);
  assert.deepEqual(s.preset.roles.worker.stack, ["skills.ask", "roles.worker.modelPreferences"]);
  assert.equal(dock(s, "roles.lead.commands", "roles.lead", "roles.worker", true, { x: 0, y: 0 }), "roles.worker.commands", "a copy is a list of its own");
  assert.deepEqual(s.preset.commands["roles.worker.commands"], words, "with every word of it");
  assert.notEqual(s.preset.commands["roles.worker.commands"].commands, s.preset.commands["roles.lead.commands"].commands);
  assert.equal(dock(s, "roles.lead.commands", "roles.lead", "roles.worker", false, { x: 0, y: 0 }), undefined, "one list a role");
  assert.equal(dock(s, "roles.worker.modelPreferences", "roles.worker", undefined, false, { x: 10, y: 20 }), "modelPreferences");
  assert.deepEqual(s.preset.models, { modelPreferences: { modelPreferences: ["claude/opus/high", "codex/gpt-6.2-sol/medium"], position: [10, 20] } });
  assert.equal(dock(s, "modelPreferences", undefined, undefined, false, { x: 30, y: 40 }), "modelPreferences");
  assert.deepEqual(s.preset.models.modelPreferences.position, [30, 40]);
  assert.equal(dock(s, "modelPreferences", undefined, "roles.lead", false, { x: 0, y: 0 }), "roles.lead.modelPreferences");
  assert.equal(s.preset.models["roles.lead.modelPreferences"].position, undefined);
});

test("renaming renames every place that names it, within its section", () => {
  const s = state();
  s.session.selected = ["roles.worker.commands"];
  assert.ok(renameId(s, "skills.ask", "Ask Lead"), "written as an id: lowercase, spaces as -");
  assert.deepEqual(s.preset.roles.worker.stack, ["skills.ask-lead", "roles.worker.commands", "roles.worker.modelPreferences"]);
  assert.ok(renameId(s, "roles.worker", "doer"));
  assert.deepEqual(Object.keys(s.preset.roles), ["lead", "doer"], "in its place");
  assert.ok(s.preset.edges.some((e) => e.to === "roles.doer"));
  assert.deepEqual(s.session.selected, ["roles.doer.commands"], "a list named after it follows");
  assert.deepEqual(s.preset.roles.doer.stack, ["skills.ask-lead", "roles.doer.commands", "roles.doer.modelPreferences"]);
  assert.ok(renameId(s, "roles.doer.commands.open", "start"));
  assert.deepEqual(Object.keys(s.preset.commands["roles.doer.commands"].commands), ["start", "send"]);
  for (const bad of ["작업", "1st", "a_01", "lead"]) assert.equal(renameId(s, "roles.doer", bad), false, bad);
  assert.ok(renameId(s, "skills.delegate", "lead"), "another section may hold the same id");
});

test("removing takes a node out of every stack and edge; the entry stays", () => {
  const s = state();
  s.session.selected = ["entry", "skills.ask", "roles.lead"];
  removeSelected(s);
  assert.ok(deletable("roles.lead") && !deletable("entry"));
  assert.deepEqual(Object.keys(s.preset.roles), ["worker"]);
  assert.deepEqual(s.preset.roles.worker.stack, ["roles.worker.commands", "roles.worker.modelPreferences"]);
  assert.deepEqual(s.preset.edges, [{ from: "entry", to: "roles.worker" }]);
  s.session.selected = ["roles.worker.modelPreferences"];
  removeSelected(s);
  assert.deepEqual(s.preset.models, {});
  assert.deepEqual(s.preset.roles.worker.stack, ["roles.worker.commands"]);
  s.session.selected = ["roles.worker"];
  removeSelected(s);
  assert.deepEqual(s.preset.commands, {}, "a role's list goes with it");
});

test("a role holds one model list, in the order checked", () => {
  createRoot((dispose) => {
    work.load(routing(), "roles.worker.modelPreferences");
    flush();
    const models = () => work.capture().models["roles.worker.modelPreferences"].modelPreferences;
    work.toggleModel("x/y");
    work.toggleModel("claude/opus/high");
    work.toggleModel("claude/opus/high");
    work.toggleModel("codex/gpt-6.2-sol/medium");
    flush();
    assert.deepEqual(models(), ["x/y", "claude/opus/high"]);
    dispose();
  });
});

test("a command list holds its commands with their words, and one taken off comes back as it was", () => {
  createRoot((dispose) => {
    work.load(routing(), "roles.worker.commands");
    flush();
    const list = () => work.capture().commands["roles.worker.commands"].commands;
    work.inlineCommand("open", true);
    flush();
    assert.deepEqual(list().open, { inline: true });
    work.openDoc("roles.worker.commands.open");
    flush();
    work.describe("직접 쓴 글");
    flush();
    work.check("open", false);
    flush();
    assert.deepEqual(Object.keys(list()), ["send"]);
    work.check("open", true);
    flush();
    assert.deepEqual(list().open, { inline: true, description: { text: "직접 쓴 글" } }, "no word of it is lost");
    work.addDoc();
    flush();
    assert.equal(work.page.path, "roles.worker.commands.command-doc", "a new command opens in the editor");
    assert.ok(work.renameId("roles.worker.commands.command-doc", "mine"));
    flush();
    assert.equal(work.page.path, "roles.worker.commands.mine");
    work.removeDoc("mine");
    flush();
    assert.ok(!Object.hasOwn(list(), "mine") && !work.commandIds().includes("mine"));
    dispose();
  });
});

test("a plugin list names the plugins its role uses", () => {
  createRoot((dispose) => {
    const preset = routing();
    preset.plugins["roles.worker.plugins"] = { plugins: ["a"] };
    preset.roles.worker.stack.push("roles.worker.plugins");
    work.load(preset, "roles.worker.plugins");
    flush();
    work.togglePlugin("b", true);
    work.togglePlugin("a", false);
    work.togglePlugin("b", true);
    flush();
    assert.deepEqual(work.capture().plugins["roles.worker.plugins"].plugins, ["b"]);
    work.openDoc("plugins.b");
    flush();
    assert.equal(work.page.kind, "PluginDoc");
    dispose();
  });
});

test("movement crosses both origin axes, in the preset's own places", () => {
  const s = state();
  const at = places(s.preset);
  transition(s.session, { type: "start", id: "roles.lead", point: { x: 300, y: 0 } }, at);
  transition(s.session, { type: "move", point: { x: -180, y: -90.4 } }, at);
  transition(s.session, { type: "end" }, at);
  assert.deepEqual(s.preset.roles.lead.position, [-180, -90]);
});

test("area selection moves and cancels nodes as one group", () => {
  const s = state();
  const at = places(s.preset);
  transition(s.session, { type: "area", ids: ["entry", "roles.lead"] });
  transition(s.session, { type: "start", id: "roles.lead", point: { x: 0, y: 0 } }, at);
  transition(s.session, { type: "move", point: { x: 10, y: -5 } }, at);
  assert.deepEqual([s.preset.entry.position, s.preset.roles.lead.position], [[10, -5], [310, -5]]);
  transition(s.session, { type: "cancel" }, at);
  assert.deepEqual([s.preset.entry.position, s.preset.roles.lead.position], [[0, 0], [300, 0]]);
});

test("twelve distinct ports snap and terminate the Bezier at the selected point", () => {
  const a = { x: -400, y: 0, height: 68 }, b = { x: 0, y: 0, height: 112 };
  const points = ports(b);
  assert.equal(new Set(points.map((p) => p.x + "," + p.y)).size, 12);
  points.forEach((p, i) => {
    assert.equal(snap(b, p), i);
    const [d] = routes(a, b, false, i);
    assert.ok(/ [CQ] /.test(d) && d.endsWith(" " + p.x + " " + p.y));
  });
  assert.match(routes(a, b, false, 4)[0], / Q /);
  assert.equal(snap(b, { x: 82, y: 50 }), undefined);
});

test("role pair uses facing centers and opposite paths under one edge", () => {
  const a = { x: 0, y: 0, height: 68 }, b = { x: 0, y: 160, height: 68 };
  const [down, up] = routes(a, b, true);
  assert.equal(down, "M 87 68 L 87 160");
  assert.equal(up, "M 77 160 L 77 68");
  const s = state();
  addNode(s, "Role");
  const id = s.session.document;
  assert.equal(id, "roles.role");
  transition(s.session, { type: "connect" });
  choose(s, "roles.lead");
  const edge = s.session.edge;
  transition(s.session, { type: "select", id: "roles.lead" });
  transition(s.session, { type: "connect" });
  choose(s, id);
  assert.equal(s.session.edge, edge);
  assert.equal(s.preset.edges.filter((e) => e.to === id || e.from === id).length, 1);
});

test("shortcut chords follow physical keys, not IME characters", () => {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  assert.equal(chord({ ...base, code: "KeyS", ctrlKey: true }), "Mod+KeyS");
  assert.equal(chord({ ...base, code: "KeyS", metaKey: true, shiftKey: true }), "Mod+Shift+KeyS");
  assert.equal(chord({ ...base, code: "Delete" }), "Delete");
});

test("arrow ends reconnect to other nodes or detach, rejecting invalid results", () => {
  const s = state();
  addNode(s, "Role");
  const role = s.session.document;
  const edge = (from, to) => s.preset.edges.find((e) => e.from === from && e.to === to);
  assert.ok(!rewire(s, "roles.lead→roles.worker", "to", "entry", 4));
  assert.ok(rewire(s, "entry→roles.lead", "to", role, 4));
  assert.deepEqual(edge("entry", role)?.targetPort, 4, "an edge is known by its ends, so moving one renames it");
  assert.ok(!rewire(s, "roles.lead→roles.worker", "to", "roles.lead"));
  assert.ok(!rewire(s, "roles.lead→roles.worker", "to", "roles.worker.commands"), "a role's own list takes no edge");
  assert.ok(rewire(s, "roles.lead→roles.worker", "to", role, 2));
  assert.equal(edge("roles.lead", role).targetPort, undefined, "a role pair takes no ports");
  detach(s, `roles.lead→${role}`);
  assert.equal(edge("roles.lead", role), undefined);
  assert.equal(s.session.document, "roles.lead");
});

test("an existing edge takes the ports the user drew from and to", () => {
  work.load(routing(), "entry");
  work.connect("entry", "roles.lead", 9, 2);
  flush();
  const edge = () => work.capture().edges.find((e) => e.from === "entry" && e.to === "roles.lead");
  assert.deepEqual([edge().sourcePort, edge().targetPort], [2, 9]);
  work.connect("entry", "roles.lead", undefined, 5);
  flush();
  assert.deepEqual([edge().sourcePort, edge().targetPort], [5, 9]);
  assert.ok(!work.rewire("entry→roles.lead", "from", "roles.worker", 7), "the role pair already communicates");
});

test("the graph reads the preset through the store, so it sees the preset a load puts in", () => {
  createRoot((dispose) => {
    const before = work.state.preset;
    work.load({ ...empty(), roles: { lead: { position: [0, 0] } } });
    flush();
    assert.notEqual(before, work.state.preset, "a load puts in a new preset");
    for (const file of ["../graph/Graph.tsx", "../graph/Card.tsx"]) {
      const source = read(new URL(file, import.meta.url), "utf8");
      assert.doesNotMatch(source, /=\s*w\.state\.preset\s*[;,]/, `${file} holds no preset of its own`);
    }
    dispose();
  });
});

test("a role's command list and model preferences are their lists, not the role", () => {
  const preset = { ...empty(),
    roles: { lead: { position: [40, 60], stack: ["skills.s", "roles.lead.commands", "roles.lead.modelPreferences"] } },
    skills: { s: {} },
    commands: { "roles.lead.commands": { commands: { open: {} } }, commands: { position: [300, 20], commands: { open: {} } } },
    models: { "roles.lead.modelPreferences": { modelPreferences: ["claude/opus"] } } };
  for (const path of ["roles.lead.commands", "roles.lead.modelPreferences", "commands"]) {
    assert.deepEqual(children(preset, path), [], `${path} stacks nothing`);
  }
  assert.deepEqual(places(preset).get("roles.lead.commands"), { x: 0, y: 0 }, "a stacked list stands nowhere of its own");
  places(preset).set("roles.lead.commands", { x: 9, y: 9 });
  assert.deepEqual(preset.roles.lead.position, [40, 60], "moving a role's list leaves its role where it is");
  assert.equal(preset.commands["roles.lead.commands"].position, undefined);
  assert.deepEqual(places(preset).get("commands"), { x: 300, y: 20 }, "one on no role stands where it was left");
});

test("copying a command list in the store gives the other role a list of its own", () => {
  createRoot((dispose) => {
    work.load({ ...empty(), commands: { "roles.lead.commands": { commands: { open: { description: { text: "연다" } } } } },
      roles: { lead: { position: [0, 0], stack: ["roles.lead.commands"] }, worker: { position: [200, 0] } } });
    flush();
    assert.ok(work.dock("roles.lead.commands", "roles.lead", "roles.worker", true, { x: 0, y: 0 }));
    flush();
    const preset = work.capture();
    assert.deepEqual(preset.commands["roles.worker.commands"], preset.commands["roles.lead.commands"]);
    assert.deepEqual(preset.roles.worker.stack, ["roles.worker.commands"]);
    assert.deepEqual(preset.roles.lead.stack, ["roles.lead.commands"], "a copy leaves the first role its list");
    dispose();
  });
});

test("system nodes are drawn beside the preset's, never edited and never saved", () => {
  const list = "roles.system_b.commands";
  const guide = "skills.system_g";
  const system = { ...empty(), roles: { system_b: { stack: [list, guide] } }, skills: { system_g: {} }, commands: { [list]: { commands: { talk: {} } } }, edges: [{ from: "entry", to: "roles.system_b" }] };
  const s = state();
  const before = structuredClone(s.preset);
  showSystem(s.preset, system);
  const builder = "roles.system_b";
  assert.ok(roots(s.preset).includes(builder) && !roots(s.preset).includes(guide));
  assert.deepEqual(children(s.preset, builder), [list, guide], "stacked as its preset has it");
  for (const path of [list, guide]) {
    assert.equal(deletable(path), false);
    assert.equal(dock(s, path, builder, "roles.worker", true, { x: 0, y: 0 }), undefined);
    assert.equal(dock(s, path, builder, undefined, false, { x: 0, y: 0 }), undefined);
  }
  s.preset.roles.system_b.stack.push("x");
  assert.equal(system.roles.system_b.stack.length, 2, "what is drawn is a copy");
  s.preset.roles.system_b.stack.pop();
  assert.deepEqual(withoutSystem(s.preset), before);
  assert.equal(canDock(rules, s.preset, "Skill", builder), false);
  assert.ok(idProblem(s.preset, builder, "mine"));
  removeSelected({ ...s, session: { ...s.session, document: builder, selected: [builder] } });
  assert.ok(s.preset.roles.system_b);
  assert.deepEqual(withoutSystem(s.preset), before);
  // An edge from a role of the user's is the user's: it is saved.
  s.preset.edges.push({ from: "roles.lead", to: builder });
  const saved = structuredClone(withoutSystem(s.preset));
  assert.deepEqual(saved, { ...before, edges: [...before.edges, { from: "roles.lead", to: builder }] });
});

test("a document the app ships is found by its path, and a command on any list", () => {
  const talk = { blocks: [{ body: { text: "talk" } }] };
  const shipped = { ...empty(), entry: { blocks: [{ title: { text: "공통" } }] }, roles: { worker: { description: { text: "일" }, blocks: [] } },
    commands: { "roles.worker.commands": { commands: { talk } } } };
  const app = { talk, quota: { blocks: [] } };
  assert.equal(originalOf(shipped, app, "entry"), shipped.entry);
  assert.equal(originalOf(shipped, app, "roles.worker"), shipped.roles.worker);
  assert.equal(originalOf(shipped, app, "roles.worker.commands.talk"), talk);
  assert.equal(originalOf(shipped, app, "roles.mine.commands-2.quota"), app.quota);
  assert.equal(originalOf(shipped, app, "commands.mine"), undefined);
  assert.equal(originalOf(shipped, app, "roles.mine"), undefined);
  assert.equal(originalOf(shipped, app, "skills.talk"), undefined, "a skill that goes by a command's name is no command");
});

test("only what a document says is compared, not how it is set or an empty field", () => {
  const said = { description: { text: "a" }, blocks: [{ title: { text: "" }, body: { text: "b" } }] };
  assert.ok(sameSaid(said, { description: { en: undefined, text: "a" }, blocks: [{ body: { text: "b" } }], settings: { thinking: "English" }, stack: ["x"] }));
  assert.ok(!sameSaid(said, { ...said, blocks: [] }));
  assert.ok(!sameSaid(said, { ...said, description: { text: "a", en: "A" } }));
});

test("the app's own command list opens its documents and takes no edit", () => {
  createRoot((dispose) => {
    const list = "roles.system_b.commands";
    work.load({ ...empty(), roles: { system_b: { stack: [list] } }, commands: { [list]: { commands: { talk: { inline: true } } } } }, list);
    flush();
    const held = () => JSON.stringify(work.state.preset.commands[list]);
    const before = held();
    work.addDoc(); work.inlineCommand("talk", false); work.check("talk", false); work.removeDoc("talk");
    flush();
    assert.equal(held(), before);
    assert.deepEqual(work.commandIds(), ["talk"]);
    work.openDoc(`${list}.talk`);
    flush();
    assert.equal(work.page.path, `${list}.talk`);
    dispose();
  });
});
