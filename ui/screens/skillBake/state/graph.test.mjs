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
  role.blocks = [{ body: "custom" }];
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
  for (const kind of ["Skill", "Entry", "Role"]) {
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

test("default blocks follow skill_bake's templates, one layout per kind", () => {
  assert.ok(defaultBlocksFor("Entry").some((b) => b.slot === "references"));
  assert.ok(!defaultBlocksFor("Entry").some((b) => b.slot === "roles"), "every reader already has its role");
  assert.ok(defaultBlocksFor("Role").some((b) => b.slot === "models"));
  assert.deepEqual(defaultBlocksFor("Model"), []);
  const first = defaultBlocksFor("Role");
  assert.deepEqual(first[0].title, { text: "Role" }, "a new node's titles are words");
  first[0].title = { text: "changed" };
  assert.notDeepEqual(defaultBlocksFor("Role")[0].title, { text: "changed" }, "each call returns a fresh copy");
});
import { rewrite } from "./words.ts";

const node = (id, kind, more = {}) => ({ id, kind, stack: [], ...more });
/** A small pipeline in the shape the shipped one has: entry, two roles, skills and a model node. */
const routing = {
  project: {
    nodes: [
      node("entry", "Entry"),
      node("lead", "Role", { docked: ["delegate"] }),
      node("worker", "Role", { docked: ["ask", "models"] }),
      node("delegate", "Skill"),
      node("ask", "Skill"),
      node("models", "Model", { models: [{ key: "claude/opus/high" }, { key: "codex/gpt-6.2-sol/medium" }] }),
    ],
    edges: [
      { id: "1", from: "entry", to: "lead" },
      { id: "2", from: "entry", to: "worker" },
      { id: "3", from: "lead", to: "worker" },
    ],
    scripts: [],
  },
  positions: { entry: { x: 0, y: 0 }, lead: { x: 300, y: 0 }, worker: { x: 300, y: 240 } },
  serial: 10,
};

test("a changed text drops its English, an unchanged one keeps it", () => {
  const words = { text: "워커 열기", en: "Open a worker" };
  assert.equal(rewrite(words, "워커 열기"), words);
  assert.deepEqual(rewrite(words, "워커 하나 열기"), { text: "워커 하나 열기" });
  assert.deepEqual(rewrite(undefined, "새 글"), { text: "새 글" });
  createRoot((dispose) => {
    work.load({ project: { nodes: [{ id: "s", kind: "Skill", stack: [], description: words,
      blocks: [{ title: { text: "규칙", en: "Rules" }, body: { text: "짧게", en: "Be brief" } }] }], edges: [], scripts: [] },
      positions: {}, serial: 0 }, "s");
    flush();
    work.patch({ description: "워커 열기" });
    work.updateBlock(0, { body: "길게" });
    flush();
    const saved = work.capture().project.nodes[0];
    assert.deepEqual(saved.description, words, "untouched text keeps its English");
    assert.deepEqual(saved.blocks[0].body, { text: "길게" }, "changed text waits for English again");
    dispose();
  });
});

test("the English view writes only the translation, and a field with no text has none to write", () => {
  createRoot((dispose) => {
    work.load({ project: { nodes: [{ id: "s", kind: "Skill", stack: [], description: { text: "워커 열기" }, blocks: [
      { title: { text: "규칙" }, body: { text: "짧게" } },
      { title: { text: "보고" }, body: { text: "" } },
    ] }], edges: [], scripts: [] }, positions: {}, serial: 0 }, "s");
    flush();
    work.showEnglish(true);
    flush();
    work.patch({ description: "Open a worker" });
    work.updateBlock(0, { body: "Be brief" });
    work.updateBlock(0, { title: "Rules" });
    work.updateBlock(1, { body: "Orphan" });
    flush();
    assert.deepEqual(work.capture().project.nodes[0].blocks[0].title, { text: "규칙", en: "Rules" }, "a title translates like its body");
    let saved = work.capture().project.nodes[0];
    assert.deepEqual(saved.description, { text: "워커 열기", en: "Open a worker" });
    assert.deepEqual(saved.blocks.map((b) => b.body), [{ text: "짧게", en: "Be brief" }, { text: "" }]);
    work.updateBlock(0, { body: "" });
    flush();
    saved = work.capture().project.nodes[0];
    assert.deepEqual(saved.blocks[0].body, { text: "짧게" }, "an emptied translation is dropped");
    work.showEnglish(false);
    flush();
    work.updateBlock(0, { body: "길게" });
    flush();
    assert.deepEqual(work.capture().project.nodes[0].blocks[0].body, { text: "길게" });
    dispose();
  });
});

test("imported text wraps in a text block, named by its file", async () => {
  const text = "Custom guide text";
  await work.importDocuments([["docs/Guide.md",text],["notes.yaml",text],["다른 글.md",text],["docs/guide.md",text]]);
  flush();
  const ids = work.capture().project.nodes.slice(-4).map(n => n.id);
  assert.deepEqual(ids.slice(0, 2), ["guide", "notes"], "a file's name, written as an id, is its skill's id");
  assert.match(ids[2], /^skill(_[0-9]+)?$/, "a name that cannot be an id leaves the kind's");
  assert.equal(ids[3], "guide_1", "a name taken already gets the next free number");
  assert.deepEqual(work.node.blocks.find(b => !("slot" in b))?.body, { text });
});

test("dock and connect answers match the shared skill_bake cases", async () => {
  const { canDock, canConnect } = await import("./graph.ts");
  const { ports } = await import("../graph/ports.ts");
  const cases = JSON.parse(read(new URL("../../../../modules/skill_bake/graph-cases.json", import.meta.url), "utf8"));
  const p = cases.project;
  for (const c of cases.dock)
    assert.equal(canDock(rules,p,c.kind,c.host,c.moving), c.expect, JSON.stringify(c));
  for (const c of cases.connect)
    assert.equal(canConnect(rules,p,c.from,c.to,c.except && { from: c.except[0], to: c.except[1] }), c.expect, JSON.stringify(c));
  const { isNodeId } = await import("./graph.ts");
  for (const c of cases.ids)
    assert.equal(isNodeId(c.id), c.expect, JSON.stringify(c));
  assert.equal(ports({x:0,y:0,width:100,height:60}).length, rules.ports);
  assert.equal(canDock(undefined,p,"Skill","lead"), false);
});

test("live preview tracks nested changes and keeps the original document", () => {
  createRoot((dispose) => {
    const {project,session,serial} = sample(rules);
    work.load({project,positions:session.positions,serial},session.document);
    flush();
    const input = createMemo(() => deep(work.state.project));
    const before = input();
    work.selectEdge(before.edges[1]);
    flush();
    work.addBlock();
    flush();
    const custom = work.node.blocks.findIndex(b => "title" in b);
    assert.ok(custom >= 0, "a new block is the user's own");
    work.updateBlock(custom, { body: "Custom" });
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
    work.change(work.node.stack.length - 1);
    flush();
    assert.equal(input().scripts.length, 1);
    assert.equal(input().nodes[1].stack[2].value, "check");
    work.pick("r");
    work.send({ type: "edit" });
    flush();
    assert.deepEqual(work.node.blocks[custom].body, { text: "Custom" });
    dispose();
  });
});

test("a command node is a node of its own, and drawing a connection never stacks", () => {
  work.load(structuredClone(routing), "worker");
  work.add("Role");
  flush();
  const role = work.node.id;
  work.send({ type: "clear" });
  work.add("Command");
  flush();
  const skill = work.node.id;
  const nodes = () => work.capture().project.nodes;
  const docked = id => nodes().find(n => n.id === id).docked ?? [];
  work.connect(skill, "lead");
  work.connect("lead", skill);
  flush();
  assert.ok(!docked("lead").includes(skill), "a connection drawn to a role never stacks on it");
  assert.equal(work.capture().project.edges.filter(e => e.to === skill || e.from === skill).length, 0);
  assert.ok(work.dock(skill, undefined, "lead", false, { x: 0, y: 0 }));
  flush();
  const before = nodes().length;
  assert.ok(work.dock(skill, "lead", role, true, { x: 0, y: 0 }));
  flush();
  const shared = nodes().at(-1);
  assert.equal(nodes().length, before + 1, "a copy is a command node of its own");
  assert.ok(docked("lead").includes(skill) && docked(role).includes(shared.id) && !docked(role).includes(skill));
  assert.ok(!work.dock(skill, "lead", role, false, { x: 0, y: 0 }), "one command node to a role");
  assert.ok(work.dock(skill, "lead", undefined, false, { x: 5, y: 6 }));
  flush();
  assert.ok(!docked("lead").includes(skill));
  const count = nodes().length;
  assert.ok(work.dock("delegate", "lead", "worker", true, { x: 0, y: 0 }));
  flush();
  const copy = nodes().at(-1);
  assert.equal(nodes().length, count + 1);
  assert.ok(docked("worker").includes(copy.id) && docked("lead").includes("delegate"));
  assert.ok(work.dock("delegate", "lead", "worker", false, { x: 0, y: 0 }));
  flush();
  assert.ok(!docked("lead").includes("delegate"));
  assert.equal(shared.id, skill + "_1", "a copy takes its base's next free number");
  assert.equal(copy.id, "delegate_1");
  // Renaming renames every place that names it, and a name breaking the rule or taken is refused.
  assert.ok(work.renameId("delegate", "Delegate Work"), "written as an id: lowercase, spaces as -");
  flush();
  assert.ok(docked("worker").includes("delegate-work") && !nodes().some(n => n.id === "delegate"));
  assert.ok(work.renameId("lead", "orchestrator"));
  flush();
  assert.ok(work.capture().project.edges.some(e => e.from === "orchestrator") && "orchestrator" in work.capture().positions);
  for (const bad of ["작업", "1st", "a_01", "worker"]) assert.equal(work.renameId("ask", bad), false, bad);
  assert.ok(nodes().some(n => n.id === "ask"));
});

test("each command node reads the command documents it picks", () => {
  const doc = (id) => node(id, "Command");
  const data = structuredClone(routing);
  data.project.commands = [doc("open"), doc("send")];
  work.load(data, "worker");
  work.send({ type: "clear" });
  work.add("Command");
  flush();
  const a = work.node.id;
  const project = () => work.capture().project;
  const picks = (id) => project().nodes.find(n => n.id === id).picks;
  assert.deepEqual(picks(a), ["open", "send"], "a new command node reads every command document");
  assert.equal(a, "command", "a new node is named by its kind");
  work.send({ type: "clear" });
  work.add("Command");
  flush();
  const b = work.node.id;
  work.read("open", false);
  flush();
  assert.deepEqual(picks(b), ["send"]);
  assert.deepEqual(picks(a), ["open", "send"], "one command node's picks never touch another's");
  work.read("send", false);
  flush();
  assert.deepEqual(picks(b), [], "a command node may read none");
  work.read("send", true);
  work.read("open", true);
  flush();
  assert.deepEqual(picks(b), ["open", "send"], "picks follow the command documents' order");
  work.send({ type: "select", id: a });
  work.addDoc();
  flush();
  const added = project().commands.at(-1).id;
  assert.equal(work.page.id, added, "a new document opens in the editor");
  assert.deepEqual(picks(a), ["open", "send", added], "the command node that added it reads it");
  assert.deepEqual(picks(b), ["open", "send"]);
  assert.ok(work.renameId(added, "mine"));
  flush();
  assert.equal(project().commands.at(-1).id, "mine", "the editor renames the document, not the node");
  assert.deepEqual(picks(a), ["open", "send", "mine"], "and every pick of it");
  work.removeDoc("mine");
  flush();
  assert.deepEqual(picks(a), ["open", "send"], "a deleted document leaves every pick");
  assert.ok(!project().commands.some(d => d.id === "mine"));
  work.load(structuredClone(routing), "worker");
  flush();
  assert.equal(project().commands, undefined, "another project brings its own command documents");
});

test("independent script features can be attached and removed without losing siblings", () => {
  work.add("Skill");
  const [id] = work.registerFiles([{ path: "/tools/build.sh", exists: true, reference: false, reuse: null }]);
  flush();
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

test("a role holds one model node, any role, and a model's note goes with its check", () => {
  work.load(structuredClone(routing), "worker");
  assert.ok(work.dock("models", "worker", "lead", false, { x: 0, y: 0 }));
  assert.ok(work.dock("models", "lead", "worker", false, { x: 0, y: 0 }));
  work.send({ type: "clear" });
  work.add("Model");
  flush();
  assert.ok(!work.dock(work.node.id, undefined, "worker", false, { x: 0, y: 0 }));
  work.pick("models");
  const models = () => work.capture().project.nodes.find(n => n.id === "models").models;
  work.modelWhen("claude/opus/high", " Hard bugs ");
  work.modelWhen("x/y", "nowhere");
  work.toggleModel("codex/gpt-6.2-sol/medium");
  work.toggleModel("x/y");
  flush();
  assert.deepEqual(models(), [{ key: "claude/opus/high", when: { text: "Hard bugs" } }, { key: "x/y" }]);
  work.modelWhen("claude/opus/high", "");
  work.toggleModel("x/y");
  flush();
  assert.deepEqual(models(), [{ key: "claude/opus/high" }]);
});

test("docs nodes hold their own words, are read by id and dock under roles and skills, shared", () => {
  work.load(structuredClone(routing), "worker");
  work.send({ type: "clear" });
  work.add("Docs");
  flush();
  const id = work.node.id;
  assert.ok(work.node.blocks?.length, "a docs node starts from the document blocks");
  assert.ok(work.dock(id, undefined, "worker", false, { x: 0, y: 0 }));
  assert.ok(work.dock(id, undefined, "ask", false, { x: 0, y: 0 }));
  assert.ok(!work.dock(id, undefined, "entry", false, { x: 0, y: 0 }));
  flush();
  const hostsOf = () => work.capture().project.nodes.filter(n => n.docked?.includes(id)).map(n => n.id);
  assert.deepEqual(hostsOf().sort(), ["ask", "worker"]);
});

test("arrow ends reconnect to other nodes or detach, rejecting invalid results", () => {
  const s = sample(rules);
  addNode(s, "Role");
  const role = s.session.document;
  const edge = (from, to) => s.project.edges.find((e) => e.from === from && e.to === to);
  assert.ok(!rewire(s, "r→a", "to", "e", 4));
  assert.ok(rewire(s, "e→r", "to", "a", 4));
  assert.deepEqual(edge("e", "a")?.targetPort, 4, "an edge is known by its ends, so moving one renames it");
  assert.equal(s.session.edge, "e→a");
  assert.ok(!rewire(s, "r→a", "to", "r"));
  assert.ok(!rewire(s, "r→a", "from", "a"));
  assert.ok(!rewire(s, "r→a", "to", "s"));
  assert.ok(rewire(s, "r→a", "to", role, 2));
  assert.equal(edge("r", role).targetPort, undefined);
  addNode(s, "Skill");
  assert.ok(!rewire(s, "r→s", "to", s.session.document));
  detach(s, `r→${role}`);
  assert.equal(edge("r", role), undefined);
  assert.equal(s.session.document, "r");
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
  assert.ok(!work.rewire("entry→lead", "from", "worker", 7));
  const s = sample(rules);
  assert.ok(rewire(s, "e→r", "from", "e", 7));
  assert.equal(s.project.edges.find(e => e.from === "e" && e.to === "r").sourcePort, 7);
  const a = { x: 0, y: 0, height: 68 }, b = { x: 300, y: 0, height: 68 };
  assert.ok(routes(a, b, false, undefined, 0)[0].startsWith("M " + ports(a)[0].x + " " + ports(a)[0].y));
});
