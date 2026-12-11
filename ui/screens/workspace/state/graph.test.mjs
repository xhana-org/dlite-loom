import { test } from "node:test";
import assert from "node:assert/strict";
import {
  sample,
  choose,
  removeSelected,
  removeScript,
  reorder,
  addNode,
} from "./graph.ts";
import { transition } from "./session.ts";

test("connect, cancel, remove endpoint, preserve overrides and mode", () => {
  const s = sample();
  const role = s.project.nodes[1];
  role.body = "custom {{name}}";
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
  const s = sample();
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
  while (s.project.nodes.length) removeSelected(s);
  assert.equal(s.session.document, "");
  for (const kind of ["Agent", "Shared", "Entry", "Role"]) {
    addNode(s, kind);
    assert.equal(s.project.nodes.at(-1).kind, kind);
  }
});

import { createMemo, createRoot, deep, flush } from "solid-js";
import { work } from "./workspaceStore.ts";

test("live preview tracks nested changes and keeps the original document", () => {
  createRoot((dispose) => {
    const input = createMemo(() => deep(work.state.project));
    const before = input();
    work.selectEdge(before.edges[1]);
    flush();
    work.patch({ body: "Custom {{name}}" });
    work.send({ type: "preview" });
    flush();
    work.connection({ response: "French" });
    flush();
    assert.equal(input().edges[1].response, "French");
    assert.equal(input().edges[1].request, "English");
    assert.equal(before.edges[1].response, "English");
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
    assert.equal(work.node.body, "Custom {{name}}");
    dispose();
  });
});
