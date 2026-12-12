import entry from "./paseo/SKILLs.yaml?raw";
import lead from "./paseo/RoleOrchestrator.md?raw";
import worker from "./paseo/RoleWorker.md?raw";
import delegate from "./paseo/paseo/delegate.md?raw";
import manage from "./paseo/paseo/orchestrator-manage.yaml?raw";
import ask from "./paseo/paseo/worker-ask.yaml?raw";
import report from "./paseo/paseo/worker-report.yaml?raw";
import { documentBody } from "./blocks";
import { firstLine } from "./graph.ts";
import { catalogChoices, defaultCatalog } from "./models.ts";
import type { FileData } from "../../../services/files";
import type { DocumentNode, Edge } from "../../../services/bake";

export function routingSample(): FileData {
  const nodes: DocumentNode[] = [
    {
      id: "entry",
      kind: "Entry",
      name: "Paseo",
      path: "SKILLs.yaml",
      yaml: true,
      model: "",
      stack: [],
    },
    {
      id: "lead",
      kind: "Role",
      name: "Orchestrator",
      key: "orchestrator",
      description: "Assign work and answer questions.",
      path: "RoleOrchestrator.md",
      model: "",
      stack: [],
      docked: ["delegate", "manage"],
    },
    {
      id: "worker",
      kind: "Role",
      name: "Worker",
      key: "worker",
      description: "Complete assignments and report results.",
      path: "RoleWorker.md",
      model: "",
      stack: [],
      docked: ["ask", "report", "models"],
    },
    {
      id: "delegate",
      kind: "Skill",
      name: "Delegate",
      description: "State the task, scope and expected result.",
      path: "paseo/delegate.md",
      model: "",
      stack: [],
    },
    {
      id: "manage",
      kind: "Skill",
      name: "Manage",
      description: "Receive messages, answer questions and manage workers.",
      path: "paseo/orchestrator-manage.yaml",
      model: "",
      stack: [],
    },
    {
      id: "ask",
      kind: "Skill",
      name: "Ask",
      description: "Ask a question when information is missing.",
      path: "paseo/worker-ask.yaml",
      model: "",
      stack: [],
    },
    {
      id: "report",
      kind: "Skill",
      name: "Report",
      description: "Summarize changes and remaining issues.",
      path: "paseo/worker-report.yaml",
      model: "",
      stack: [],
    },
    {
      id: "models",
      kind: "Model",
      name: "Models",
      path: "",
      model: "",
      stack: [],
      choices: catalogChoices(defaultCatalog).map(({ provider, model, effort }) =>
        ({ provider, model, ...(effort ? { effort } : {}) })),
    },
  ];
  const sources: Record<string, string> = { entry, lead, worker, delegate, manage, ask, report };
  for (const node of nodes) {
    if (node.kind === "Model") continue;
    node.body = documentBody(sources[node.id]!, node.path);
    if (node.kind === "Skill") node.name = firstLine(sources[node.id]) ?? node.name;
  }
  const ref = (id: string, from: string, to: string): Edge => ({
    id,
    from,
    to,
    reference: true,
    communicate: false,
    request: "English",
    response: "Korean",
    messages: [],
  });
  return {
    serial: 20,
    positions: {
      entry: { x: 14, y: 100 },
      lead: { x: 233, y: 28 },
      worker: { x: 233, y: 188 },
      delegate: { x: 480, y: 8 },
      manage: { x: 472, y: 94 },
      ask: { x: 472, y: 180 },
      report: { x: 472, y: 266 },
      models: { x: 472, y: 352 },
    },
    project: {
      nodes,
      scripts: [],
      catalog: structuredClone(defaultCatalog),
      edges: [
        ref("1", "entry", "lead"),
        ref("2", "entry", "worker"),
        {
          id: "6",
          from: "lead",
          to: "worker",
          reference: false,
          communicate: true,
          request: "English",
          response: "Korean",
          messages: [
            {
              id: "7",
              direction: "request",
              kind: "Delegation",
              tag: "[TASK]",
              skill: "delegate",
            },
            {
              id: "8",
              direction: "request",
              kind: "Answer",
              tag: "[ANSWER]",
              skill: "manage",
            },
            {
              id: "9",
              direction: "response",
              kind: "Question",
              tag: "[ASK]",
              skill: "ask",
            },
            {
              id: "10",
              direction: "response",
              kind: "Report",
              tag: "[DONE]",
              skill: "report",
            },
            {
              id: "11",
              direction: "response",
              kind: "Short report",
              tag: "[DONE:INLINE]",
              skill: "report",
            },
          ],
        },
      ],
    },
  };
}
