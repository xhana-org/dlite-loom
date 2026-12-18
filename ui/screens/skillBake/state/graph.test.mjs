import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sample,
  choose,
  removeSelected,
  deletable,
  removeScript,
  reorder,
  addNode,
  rewire,
  detach,
} from "./graph.ts";
import { transition } from "./session.ts";
import { readFileSync as read } from "node:fs";

// skill_bake owns these rules; the desktop app hands the same file to the UI.
const rules = JSON.parse(read(new URL("../../../../modules/skill_bake/graph-rules.json", import.meta.url), "utf8"));
const blockTemplates = JSON.parse(read(new URL("../../../../modules/skill_bake/block-templates.json", import.meta.url), "utf8"));

test("connect, cancel, remove endpoint, preserve overrides and mode", () => {
  const s = sample(rules);
  const role = s.project.nodes[1];
  role.blocks = [{ id: "b1", kind: "text", heading: "", body: "custom" }];
  transition(s.session, { type: "connect" });
  transition(s.session, { type: "cancel" });
  choose(s, "e");
  assert.equal(s.project.edges.length, 3);
  transition(s.session, { type: "connect" });
  choose(s, "a");
  assert.equal(s.project.edges.length, 4);
  removeSelected(s);
  assert.equal(s.project.edges.length, 3);
  transition(s.session, { type: "preview" });
  choose(s, "a");
  assert.equal(s.session.mode, "preview");
  removeSelected(s);
  assert.equal(s.project.edges.length, 2);
  assert.equal(s.session.positions.a, undefined);
  choose(s, "r");
  transition(s.session, { type: "edit" });
  assert.equal(
    s.project.nodes.find((n) => n.id === s.session.document).body,
    role.body,
  );
});

test("move cancellation and stack ownership", () => {
  const s = sample(rules);
  const origin = s.session.positions.r;
  transition(s.session, { type: "start", id: "r", point: { x: 0, y: 0 } });
  transition(s.session, { type: "move", point: { x: 30, y: 20 } });
  assert.equal(s.session.positions.r.x, origin.x + 30);
  transition(s.session, { type: "cancel" });
  assert.deepEqual(s.session.positions.r, origin);
  const role = s.project.nodes[1];
  reorder(role, 2, -1);
  assert.deepEqual(
    role.stack.map((i) => i.kind),
    ["Thinking", "Script", "Rule"],
  );
  s.project.nodes[0].stack.push({ ...role.stack[1], id: "shared" });
  removeScript(s.project, "check");
  assert.equal(
    s.project.nodes.flatMap((n) => n.stack).filter((i) => i.kind === "Script")
      .length,
    0,
  );
  choose(s, "e");
  removeSelected(s);
  assert.ok(s.project.nodes.some((n) => n.id === "e"), "the entry node is never deleted");
  while (s.project.nodes.some(deletable)) {
    choose(s, s.project.nodes.find(deletable).id);
    removeSelected(s);
  }
  assert.deepEqual(s.project.nodes.map((n) => n.kind), ["Entry"]);
  for (const kind of ["Agent", "Shared", "Entry", "Role"]) {
    addNode(s, kind);
    assert.equal(s.project.nodes.at(-1).kind, kind);
  }
});

import { createMemo, createRoot, deep, flush } from "solid-js";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";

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
const { work } = await import("./workspaceStore.ts");
hooks.deregister();
work.useRules(rules);
const { useTemplates, defaultBlocksFor } = await import("./blockTemplates.ts");
useTemplates(blockTemplates);
flush();

test("default blocks follow skill_bake's templates: entry and any YAML document share a layout", () => {
  assert.deepEqual(defaultBlocksFor("Entry"), defaultBlocksFor("Skill", true));
  assert.ok(defaultBlocksFor("Role").some((b) => b.kind === "auto" && b.slot === "models"));
  assert.deepEqual(defaultBlocksFor("Model"), []);
  const first = defaultBlocksFor("Role");
  first[0].heading = "changed";
  assert.notEqual(defaultBlocksFor("Role")[0].heading, "changed", "each call returns a fresh copy");
});
import { flatten, unflatten } from "./words.ts";

const node = (id, kind, name, more = {}) => ({ id, kind, name, path: "", model: "", stack: [], ...more });
/** A small pipeline in the shape the shipped one has: entry, two roles, skills and a model node. */
const routing = {
  lang: "en",
  project: unflatten("en", {
    nodes: [
      node("entry", "Entry", "Entry", { path: "SKILLs.yaml", yaml: true }),
      node("lead", "Role", "Lead", { key: "orchestrator", path: "roles/orchestrator.md", docked: ["delegate"] }),
      node("worker", "Role", "Worker", { key: "worker", path: "roles/worker.md", docked: ["ask", "models"] }),
      node("delegate", "Skill", "Delegate", { path: "skills/delegate.md" }),
      node("ask", "Skill", "Ask", { path: "skills/ask.md" }),
      node("models", "Model", "Models", { choices: [
        { provider: "claude", model: "opus", effort: "high" },
        { provider: "codex", model: "gpt-6.2-sol", effort: "medium" },
      ] }),
    ],
    edges: [
      { id: "1", from: "entry", to: "lead" },
      { id: "2", from: "entry", to: "worker" },
      { id: "3", from: "lead", to: "worker" },
    ],
    scripts: [],
  }),
  positions: { entry: { x: 0, y: 0 }, lead: { x: 300, y: 0 }, worker: { x: 300, y: 240 } },
  serial: 10,
};

test("the user's language is what the editor shows, and a changed text drops its English", () => {
  const project = {
    nodes: [{ id: "s", kind: "Skill", path: "s.md", model: "", stack: [],
      name: { en: "Open a worker", user_lang: "워커 열기" },
      description: { en: "Starts one", user_lang: "하나 연다" },
      blocks: [{ id: "rules", kind: "text", heading: "rules", body: { en: "Be brief", user_lang: "짧게" } }] }],
  };
  const flat = flatten("ko", project);
  assert.equal(flat.nodes[0].name, "워커 열기");
  assert.equal(flat.nodes[0].blocks[0].body, "짧게");
  flat.nodes[0].blocks[0].body = "길게";
  const back = unflatten("ko", flat, project);
  assert.deepEqual(back.nodes[0].name, project.nodes[0].name, "untouched words keep their translation");
  assert.deepEqual(back.nodes[0].blocks[0].body, { user_lang: "길게" }, "changed words wait for English again");
  flat.nodes[0].blocks[0].body = "짧게";
  assert.deepEqual(unflatten("ko", flat, project).nodes[0].blocks[0].body, project.nodes[0].blocks[0].body);
  assert.deepEqual(unflatten("en", flatten("en", project), project).nodes[0].name, project.nodes[0].name);
  flat.nodes[0].name = "";
  assert.deepEqual(unflatten("ko", flat, project).nodes[0].name, {});
});

test("imported text wraps in a text block and duplicate paths are disambiguated", async () => {
  const text = "Custom guide text";
  await work.importDocuments([["guide.md",text],["guide.md",text]]);
  flush();
  assert.equal(work.node.path,"guide-2.md");
  assert.equal(work.node.blocks.find(b => b.kind === "text")?.body, text);
});

test("dock and connect answers match the shared skill_bake cases", async () => {
  const { canDock, canConnect, isOrchestrator } = await import("./graph.ts");
  const { ports } = await import("../graph/ports.ts");
  const cases = JSON.parse(read(new URL("../../../../modules/skill_bake/graph-cases.json", import.meta.url), "utf8"));
  const p = cases.project;
  assert.deepEqual(p.nodes.filter(n => isOrchestrator(rules,p,n.id)).map(n => n.id), cases.orchestrators);
  for (const c of cases.dock)
    assert.equal(canDock(rules,p,c.kind,c.host,c.moving), c.expect, JSON.stringify(c));
  for (const c of cases.connect)
    assert.equal(canConnect(rules,p,c.from,c.to,c.except), c.expect, JSON.stringify(c));
  assert.equal(ports({x:0,y:0,width:100,height:60}).length, rules.ports);
  assert.equal(canDock(undefined,p,"Skill","lead"), false);
});

test("live preview tracks nested changes and keeps the original document", () => {
  createRoot((dispose) => {
    const {project,session,serial} = sample(rules);
    work.load({lang:"en",project:unflatten("en",project),positions:session.positions,serial},session.document);
    flush();
    const input = createMemo(() => deep(work.state.project));
    const before = input();
    work.selectEdge(before.edges[1]);
    flush();
    work.patch({ blocks: [{ id: "b1", kind: "text", heading: "rules", body: "Custom" }] });
    work.send({ type: "preview" });
    flush();
    work.setProperty(before.edges[1].to, "MessageLang", "French");
    flush();
    assert.equal(input().nodes.find(n => n.id === before.edges[1].to).stack.at(-1).value, "French");
    assert.ok(!before.nodes.find(n => n.id === before.edges[1].to).stack.some(i => i.kind === "MessageLang"));
    work.move(1, -1);
    flush();
    assert.equal(input().nodes[1].stack[0].kind, "Rule");
    work.pick("a");
    flush();
    work.append("Script");
    flush();
    const item = work.node.stack.at(-1);
    assert.equal(item.value, "check");
    work.change(item.id);
    flush();
    assert.equal(input().scripts.length, 1);
    assert.equal(input().nodes[1].stack[2].value, "check");
    work.pick("r");
    work.send({ type: "edit" });
    flush();
    assert.equal(work.node.blocks[0].body, "Custom");
    dispose();
  });
});

test("shared skills stack on many roles, plain skills copy into new documents", () => {
  work.load(structuredClone(routing), "worker");
  work.add("Role");
  flush();
  const role = work.node.id;
  work.send({ type: "clear" });
  work.add("SharedSkill");
  flush();
  const skill = work.node.id;
  work.connect(skill,"lead");
  flush();
  assert.ok(work.dock(skill, "lead", role, true, { x: 0, y: 0 }));
  flush();
  const nodes = () => work.capture().project.nodes;
  const docked = id => nodes().find(n => n.id === id).docked ?? [];
  assert.ok(docked("lead").includes(skill) && docked(role).includes(skill));
  assert.equal(work.capture().project.edges.filter(e => e.to === skill).length, 0);
  assert.ok(work.dock(skill, role, undefined, false, { x: 5, y: 6 }));
  flush();
  assert.ok(!docked(role).includes(skill) && docked("lead").includes(skill));
  const count = nodes().length;
  assert.ok(work.dock("delegate", "lead", "worker", true, { x: 0, y: 0 }));
  flush();
  const copy = nodes().at(-1);
  assert.equal(nodes().length, count + 1);
  assert.equal(copy.path, "skills/delegate-2.md");
  assert.ok(docked("worker").includes(copy.id) && docked("lead").includes("delegate"));
  assert.ok(work.dock("delegate", "lead", "worker", false, { x: 0, y: 0 }));
  flush();
  assert.ok(!docked("lead").includes("delegate"));
  work.rename("Custom");
  flush();
  assert.equal(work.node.name, "Custom");
  const err = work.applyNodeJson(JSON.stringify({
    name: "AI Skill",
    description: "AI 설명",
    blocks: [{ id: "t1", kind: "text", heading: "rules", body: "본문" }],
  }));
  flush();
  assert.equal(err, null);
  const broken = (block) => work.applyNodeJson(JSON.stringify({ name: "x", blocks: [block] }));
  assert.match(broken({ id: "t", kind: "text", heading: "규칙", body: "" }), /시스템 키/, "words in an app-made heading are rejected, not converted");
  assert.match(broken({ id: "a", kind: "auto", slot: "references", heading: "documents" }), /시스템 키/);
  flush();
  assert.equal(work.node.name, "AI Skill", "a rejected answer changes nothing");
  assert.equal(work.node.name, "AI Skill");
  assert.equal(work.node.description, "AI 설명");
  assert.ok(work.node.blocks.some(b => b.kind === "text" && b.body === "본문"));
  assert.ok(work.node.blocks.some(b => b.kind === "auto" && b.slot === "instructions"));
});

test("independent script features can be attached and removed without losing siblings", () => {
  work.add("Skill");
  work.register();
  flush();
  const id = work.state.project.scripts.at(-1).id;
  work.addAction(id);
  work.addAction(id);
  flush();
  const [first,second] = work.capture().project.scripts.at(-1).actions;
  work.updateAction(id,second.id,{name:"Build",command:"build",flags:"--fast",args:"file.md"});
  work.bindAction(id,second.id);
  work.bindAction(id,first.id);
  flush();
  assert.deepEqual(work.capture().project.nodes.at(-1).stack.map(i=>i.action), [second.id,first.id]);
  work.updateAction(id,first.id);
  flush();
  assert.equal(work.node.stack.length,1);
  assert.equal(work.node.stack[0].action,second.id);
  assert.equal(work.capture().project.scripts.at(-1).actions[0].flags,"--fast");
});

import { ports, routes, snap } from "../graph/ports.ts";

test("movement crosses both origin axes", () => {
  const {session} = sample(rules);
  const {x,y} = session.positions.r;
  transition(session,{type:"start",id:"r",point:{x,y}});
  transition(session,{type:"move",point:{x:-180,y:-90}});
  transition(session,{type:"end"});
  assert.deepEqual(session.positions.r,{x:-180,y:-90});
});

test("twelve distinct ports snap and terminate the Bezier at the selected point", () => {
  const a={x:-400,y:0,height:68}, b={x:0,y:0,height:112};
  const points=ports(b);
  assert.equal(new Set(points.map(p=>p.x+","+p.y)).size,12);
  points.forEach((p,i)=>{
    assert.equal(snap(b,p),i);
    const [d]=routes(a,b,false,i);
    assert.ok(/ [CQ] /.test(d) && d.endsWith(" "+p.x+" "+p.y));
  });
  assert.match(routes(a,b,false,4)[0],/ Q /);
  assert.equal(snap(b,{x:82,y:50}),undefined);
});

test("role pair uses facing centers and opposite paths under one edge", () => {
  const a={x:0,y:0,height:68}, b={x:0,y:160,height:68};
  const [down,up]=routes(a,b,true);
  assert.equal(down,"M 87 68 L 87 160");
  assert.equal(up,"M 77 160 L 77 68");
  const s=sample(rules);
  addNode(s,"Role");
  const id=s.session.document;
  transition(s.session,{type:"connect"});
  choose(s,"r");
  const edge=s.session.edge;
  transition(s.session,{type:"select",id:"r"});
  transition(s.session,{type:"connect"});
  choose(s,id);
  assert.equal(s.session.edge,edge);
  assert.equal(s.session.document,id);
  assert.equal(s.project.edges.filter(e=>e.to===id || e.from===id).length,1);
});

import { chord } from "../../../shared/interactions/shortcuts.ts";

test("shortcut chords follow physical keys, not IME characters", () => {
  const base = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
  assert.equal(chord({ ...base, code: "KeyS", ctrlKey: true }), "Mod+KeyS");
  assert.equal(chord({ ...base, code: "KeyS", metaKey: true, shiftKey: true }), "Mod+Shift+KeyS");
  assert.equal(chord({ ...base, code: "Delete" }), "Delete");
});

test("area selection moves, cancels and removes nodes as one group", () => {
  const s = sample(rules);
  const { e, r } = structuredClone(s.session.positions);
  transition(s.session, { type: "area", ids: ["e", "r"] });
  transition(s.session, { type: "start", id: "r", point: { x: 0, y: 0 } });
  transition(s.session, { type: "move", point: { x: 10, y: -5 } });
  assert.deepEqual(s.session.positions.e, { x: e.x + 10, y: e.y - 5 });
  assert.deepEqual(s.session.positions.r, { x: r.x + 10, y: r.y - 5 });
  transition(s.session, { type: "cancel" });
  assert.deepEqual(s.session.positions.e, e);
  transition(s.session, { type: "toggle", id: "a" });
  assert.deepEqual(s.session.selected, ["e", "r", "a"]);
  removeSelected(s);
  assert.deepEqual(s.project.nodes.map((n) => n.id), ["e", "s"], "the entry node survives a group delete");
  assert.equal(s.project.edges.length, 0);
  transition(s.session, { type: "clear" });
  removeSelected(s);
  assert.equal(s.project.nodes.length, 2);
});

import { parseCatalog, formatCatalog, catalogChoices, remember, defaultCatalog } from "./models.ts";

test("model catalog round-trips tab hierarchy without repeated input", () => {
  const text = "claude\n\tclaude-opus-5-5\n\t\t? General\n\t\thigh\n\t\t\t? Hard bugs\n\t\tmax\ncodex\n  gpt-6.2-sol\nclaude\n\tclaude-opus-5-5\n\t\thigh";
  const catalog = parseCatalog(text);
  assert.deepEqual(catalog, [
    { name: "claude", models: [{ name: "claude-opus-5-5", when: "General",
      efforts: [{ name: "high", when: "Hard bugs" }, { name: "max" }] }] },
    { name: "codex", models: [{ name: "gpt-6.2-sol", efforts: [] }] },
  ]);
  assert.deepEqual(parseCatalog(formatCatalog(catalog)), catalog);
  assert.deepEqual(parseCatalog(formatCatalog(defaultCatalog)), defaultCatalog);
  assert.deepEqual(catalogChoices(catalog).map(c => [c.provider, c.model, c.effort, c.note]),
    [["claude","claude-opus-5-5","high","Hard bugs"],["claude","claude-opus-5-5","max","General"],
     ["codex","gpt-6.2-sol",undefined,undefined]]);
  let history = remember({}, "a", "one");
  history = remember(history, "a", "two");
  history = remember(history, "a", " one ");
  assert.deepEqual(history.a, ["one", "two"]);
  assert.equal(remember(history, "a", "  "), history);
});

test("model nodes stack once on a non-orchestrator role and keep notes when unchecked", () => {
  work.load(structuredClone(routing), "worker");
  assert.ok(!work.dock("models", "worker", "lead", false, { x: 0, y: 0 }));
  work.send({ type: "clear" });
  work.add("Model");
  flush();
  assert.equal(work.node.path, "");
  assert.ok(!work.dock(work.node.id, undefined, "worker", false, { x: 0, y: 0 }));
  work.pick("models");
  const opus = { provider: "claude", model: "opus", effort: "high" };
  const sol = { provider: "codex", model: "gpt-6.2-sol", effort: "medium" };
  work.choiceWhen(opus, "Hard bugs");
  work.toggleChoice(opus);
  work.toggleChoice(sol);
  flush();
  const choices = () => work.capture().project.nodes.find(n => n.id === "models").choices;
  assert.deepEqual(choices().find(c => c.model === "opus" && c.effort === "high"),
    { ...opus, when: "Hard bugs", off: true });
  assert.equal(choices().some(c => c.model === "gpt-6.2-sol" && c.effort === "medium"), false);
  work.toggleChoice(opus);
  const fresh = { provider: "x", model: "y" };
  work.choiceWhen(fresh, "Later");
  flush();
  assert.equal(choices().find(c => c.effort === "high" && c.model === "opus").off, undefined);
  assert.deepEqual(choices().at(-1), { ...fresh, when: "Later", off: true });
});

test("docs nodes carry only a project path and dock under roles and skills, shared", () => {
  work.load(structuredClone(routing), "worker");
  work.send({ type: "clear" });
  work.add("Docs");
  flush();
  const id = work.node.id;
  assert.equal(work.node.path, `docs/${id}.md`);
  assert.equal(work.node.blocks, undefined);
  assert.ok(work.dock(id, undefined, "worker", false, { x: 0, y: 0 }));
  assert.ok(work.dock(id, undefined, "ask", false, { x: 0, y: 0 }));
  assert.ok(!work.dock(id, undefined, "entry", false, { x: 0, y: 0 }));
  flush();
  const hostsOf = () => work.capture().project.nodes.filter(n => n.docked?.includes(id)).map(n => n.id);
  assert.deepEqual(hostsOf().sort(), ["ask", "worker"]);
});

import { uniquePath } from "./blocks.ts";

test("copies always find a free path, including empty and extensionless names", () => {
  assert.equal(uniquePath("", [""]), "-2");
  assert.equal(uniquePath("tool", ["tool", "tool-2"]), "tool-3");
  assert.equal(uniquePath("a/guide.md", ["a/guide.md"]), "a/guide-2.md");
  work.load(structuredClone(routing), "worker");
  work.add("Model");
  work.add("Model");
  flush();
  const count = work.capture().project.nodes.length;
  assert.ok(work.dock(work.node.id, undefined, undefined, true, { x: 9, y: 9 }));
  flush();
  const nodes = work.capture().project.nodes;
  assert.equal(nodes.length, count + 1);
  assert.equal(nodes.at(-1).path, "");
});

test("arrow ends reconnect to other nodes or detach, rejecting invalid results", () => {
  const s = sample(rules);
  addNode(s, "Role");
  const role = s.session.document;
  assert.ok(!rewire(s, "5", "to", "e", 4));
  assert.ok(rewire(s, "5", "to", "a", 4));
  let edge = s.project.edges.find((e) => e.id === "5");
  assert.deepEqual([edge.from, edge.to, edge.targetPort], ["r", "a", 4]);
  assert.equal(s.session.edge, "5");
  assert.ok(!rewire(s, "5", "to", "r"));
  assert.ok(!rewire(s, "5", "from", "a"));
  assert.ok(!rewire(s, "5", "to", "s"));
  assert.ok(rewire(s, "5", "to", role, 2));
  edge = s.project.edges.find((e) => e.id === "5");
  assert.equal(edge.targetPort, undefined);
  addNode(s, "Skill");
  assert.ok(!rewire(s, "6", "to", s.session.document));
  detach(s, "5");
  assert.equal(s.project.edges.some((e) => e.id === "5"), false);
  assert.equal(s.session.document, "r");
});

import { formatOf, setFormat } from "./graph.ts";

test("format chip swaps the extension and keeps YAML rendering to the entry", () => {
  const role = { kind: "Role", path: "roles/editor.md" };
  setFormat(role, "yaml");
  assert.deepEqual([role.path, role.yaml, formatOf(role.path)], ["roles/editor.yaml", false, "yaml"]);
  setFormat(role, "txt");
  assert.equal(role.path, "roles/editor.txt");
  const entry = { kind: "Entry", path: "SKILLs", yaml: false };
  setFormat(entry, "yaml");
  assert.deepEqual([entry.path, entry.yaml], ["SKILLs.yaml", true]);
  setFormat(entry, "markdown");
  assert.deepEqual([entry.path, entry.yaml], ["SKILLs.md", false]);
});

test("an existing edge takes the ports the user drew from and to", () => {
  work.load(structuredClone(routing), "entry");
  work.connect("entry", "lead", 9, 2);
  flush();
  const edge = () => work.capture().project.edges.find(e => e.from === "entry" && e.to === "lead");
  assert.deepEqual([edge().sourcePort, edge().targetPort], [2, 9]);
  assert.equal(work.capture().project.edges.filter(e => e.from === "entry" && e.to === "lead").length, 1);
  work.connect("entry", "lead", undefined, 5);
  flush();
  assert.deepEqual([edge().sourcePort, edge().targetPort], [5, 9]);
  // Worker ↔ Orchestrator already communicate, so this would duplicate the role pair.
  assert.ok(!work.rewire(edge().id, "from", "worker", 7));
  const s = sample(rules);
  assert.ok(rewire(s, "4", "from", "a", 7));
  assert.equal(s.project.edges.find(e => e.id === "4").sourcePort, 7);
  const a = { x: 0, y: 0, height: 68 }, b = { x: 300, y: 0, height: 68 };
  assert.ok(routes(a, b, false, undefined, 0)[0].startsWith("M " + ports(a)[0].x + " " + ports(a)[0].y));
});
