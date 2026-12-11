import type { DocumentNode, Kind, Project } from "../../../services/bake";
import { transition, type Session } from "./session.ts";

export function sample(): {
  project: Project;
  session: Session;
  serial: number;
} {
  return {
    serial: 10,
    session: {
      document: "r",
      gesture: { type: "idle" },
      mode: "edit",
      positions: {
        e: { x: 28, y: 95 },
        r: { x: 268, y: 65 },
        a: { x: 520, y: 20 },
        s: { x: 520, y: 160 },
      },
    },
    project: {
      nodes: [
        {
          id: "e",
          kind: "Entry",
          name: "Editorial",
          path: "index.yaml",
          yaml: true,
          model: "",
          stack: [],
        },
        {
          id: "r",
          kind: "Role",
          name: "Reviewer",
          description: "Review the draft and report concrete changes.",
          path: "review.md",
          model: "",
          stack: [
            { id: "1", kind: "Thinking", value: "English" },
            { id: "2", kind: "Rule", value: "Quote the source." },
            { id: "3", kind: "Script", value: "check" },
          ],
        },
        {
          id: "a",
          kind: "Agent",
          name: "Reader",
          path: "reader.md",
          model: "reader-01",
          stack: [],
        },
        {
          id: "s",
          kind: "Shared",
          name: "Citations",
          description: "Keep source citations with each finding.",
          path: "sources.md",
          model: "",
          stack: [],
        },
      ],
      edges: [
        {
          id: "4",
          reference: true,
          communicate: true,
          messages: [],
          from: "e",
          to: "r",
          request: "English",
          response: "Korean",
        },
        {
          id: "5",
          reference: false,
          communicate: true,
          messages: [],
          from: "r",
          to: "a",
          request: "English",
          response: "English",
        },
        {
          id: "6",
          reference: true,
          communicate: true,
          messages: [],
          from: "r",
          to: "s",
          request: "Korean",
          response: "English",
        },
      ],
      scripts: [{ id: "check", path: "check-sources" }],
    },
  };
}
export type State = ReturnType<typeof sample>;
export function addNode(s: State, kind: Kind) {
  const id = String(++s.serial);
  let x = 28,
    y = 20;
  while (
    s.project.nodes.some((n) => {
      const point = s.session.positions[n.id];
      return (
        point &&
        Math.abs(point.x - x) < 185 &&
        point.y < y + 90 &&
        point.y + 90 + 22 * n.stack.length > y
      );
    })
  ) {
    x += 240;
    if (x > 510) {
      x = 28;
      y += 150;
    }
  }
  s.project.nodes.push({
    id,
    kind,
    name: kind + " " + id,
    yaml: kind === "Entry",
    path: id + (kind === "Entry" ? ".yaml" : ".md"),
    model: "",
    stack: [],
  });
  s.session.positions[id] = { x, y };
  transition(s.session, { type: "select", id });
  transition(s.session, { type: "edit" });
}

export function choose(s: State, id: string) {
  const g = s.session.gesture;
  if (!s.project.nodes.some((n) => n.id === id)) return;
  if (g.type !== "connect")
    return transition(s.session, { type: "select", id });
  if (g.source === id) return transition(s.session, { type: "cancel" });
  const existing = s.project.edges.find(
    (e) => e.from === g.source && e.to === id,
  );
  const key = existing?.id ?? String(++s.serial);
  const reference = s.project.nodes.some(
    (n) =>
      (n.id === g.source && n.kind === "Entry") ||
      (n.id === id && n.kind === "Shared"),
  );
  if (!existing)
    s.project.edges.push({
      reference,
      communicate: !reference,
      messages: [],
      id: key,
      from: g.source,
      to: id,
      request: "English",
      response: "English",
    });
  transition(s.session, { type: "edge", id: key, source: g.source });
}

export function removeSelected(s: State) {
  const p = s.project;
  const id = s.session.document;
  const edge = s.session.edge;
  if (edge) {
    p.edges = p.edges.filter((e) => e.id !== edge);
    transition(s.session, { type: "select", id });
  } else {
    p.nodes = p.nodes.filter((n) => n.id !== id);
    p.edges = p.edges.filter((e) => e.from !== id && e.to !== id);
    for (const e of p.edges)
      for (const m of e.messages) if (m.skill === id) delete m.skill;
    delete s.session.positions[id];
    transition(s.session, { type: "select", id: p.nodes[0]?.id ?? "" });
  }
}

export function removeScript(p: Project, id: string) {
  p.scripts = p.scripts.filter((x) => x.id !== id);
  for (const n of p.nodes)
    n.stack = n.stack.filter((i) => i.kind !== "Script" || i.value !== id);
}

export function reorder(n: DocumentNode, index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= n.stack.length || !n.stack[index]) return;
  const [item] = n.stack.splice(index, 1);
  if (item) n.stack.splice(target, 0, item);
}
