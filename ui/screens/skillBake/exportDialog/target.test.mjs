import { test } from "node:test";
import assert from "node:assert/strict";
import { scriptHost, scriptField } from "./target.ts";

const node = (id, kind, stack = []) => ({ id, kind, name: id, path: "", model: "", stack });

test("script edit opens the Script node that holds it, else any Script node", () => {
  const project = { nodes: [
    node("r", "Role", [{ id: "1", kind: "Script", value: "a" }]),
    node("lib", "Script"),
    node("tools", "Script", [{ id: "2", kind: "Script", value: "a" }]),
  ], scripts: [] };
  assert.equal(scriptHost(project, "a"), "tools");
  assert.equal(scriptHost(project, "b"), "lib");
  assert.equal(scriptHost({ nodes: [node("r", "Role")], scripts: [] }, "a"), undefined);
});

test("script edit focuses the body for an empty script, the path otherwise", () => {
  const issue = code => ({ code, key: "", line: 0, column: 0 });
  assert.equal(scriptField([issue("EMPTY_SCRIPT")]), "body");
  assert.equal(scriptField([issue("SCRIPT_PATH")]), "path");
  assert.equal(scriptField([issue("DUPLICATE")]), "path");
});
