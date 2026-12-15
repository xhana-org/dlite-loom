import type { DocumentNode, GraphRules, Kind, Project } from "../../../services/bake";
import { transition, type Point, type Session } from "./session.ts";
import { uniquePath } from "./blocks.ts";
import { defaultBlocksFor } from "./blockTemplates.ts";

export function sample(rules?: GraphRules): {
  project: Project;
  session: Session;
  serial: number;
  rules?: GraphRules;
} {
  return {
    rules,
    serial: 10,
    session: {
      document: "r",
      selected: ["r"],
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
          name: "Editor",
          description: "Review the draft and report concrete changes.",
          path: "editor.md",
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
export function cardItems(node?:DocumentNode) {
  return node?.stack.filter(item => item.kind === "Script" || item.kind === "Rule") ?? [];
}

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
        point.y + 90 + 22 * cardItems(n).length > y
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
    name: kindLabel(kind) + " " + id,
    yaml: kind === "Entry",
    path: kind === "Script" || kind === "Model" ? "" : id + (kind === "Entry" ? ".yaml" : ".md"),
    model: kind === "Agent" ? "gpt-6.2-sol" : "",
    blocks: kind === "Script" || kind === "Model" ? undefined : defaultBlocksFor(kind, kind === "Entry"),
    stack: [],
  });
  s.session.positions[id] = { x, y };
  const role = s.session.selected.length === 1 ? s.session.document : "";
  if (role && canDock(s.rules, s.project, kind, role)) dock(s, id, undefined, role, false, { x, y });
  transition(s.session, { type: "select", id });
  transition(s.session, { type: "edit" });
}

export const acceptsScript = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined && !!rules?.children.Script?.hosts.includes(kind);

export function choose(s: State, id: string) {
  const g = s.session.gesture;
  if (!s.project.nodes.some((n) => n.id === id)) return;
  if (g.type !== "connect")
    return transition(s.session, { type: "select", id });
  if (g.source === id) return transition(s.session, { type: "cancel" });
  const source = s.project.nodes.find(n => n.id === g.source);
  const target = s.project.nodes.find(n => n.id === id);
  if (stackable(s.rules, source?.kind) || stackable(s.rules, target?.kind)) {
    const sourceChild = source?.kind === "Script" || (target?.kind !== "Script" && stackable(s.rules, source?.kind));
    const [child, host] = sourceChild ? [g.source, id] : [id, g.source];
    if (dock(s, child, undefined, host, false, s.session.positions[child] ?? {x:0,y:0})) return true;
    return transition(s.session, {type:"cancel"});
  }
  const pair = !!source && !!target && paired(s.rules, source.kind, target.kind);
  const existing = s.project.edges.find(
    e => (e.from === g.source && e.to === id) || (pair && e.from === id && e.to === g.source),
  );
  if (!existing && !canConnect(s.rules, s.project, g.source, id)) return transition(s.session, {type:"cancel"});
  const key = existing?.id ?? String(++s.serial);
  const reference = s.project.nodes.some(
    (n) =>
      (n.id === g.source && n.kind === "Entry") ||
      (n.id === id && ["Shared","Skill","SharedSkill"].includes(n.kind)),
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
  transition(s.session, { type: "edge", id: key, source: existing?.from ?? g.source });
}

/** The entry node is the pipeline's one starting point, so it is never deleted. */
export const deletable = (n: DocumentNode) => n.kind !== "Entry";

export function removeSelected(s: State) {
  const p = s.project;
  const edge = s.session.edge;
  if (edge) {
    p.edges = p.edges.filter((e) => e.id !== edge);
    return transition(s.session, { type: "select", id: s.session.document });
  }
  const ids = new Set(s.session.selected.filter((id) => p.nodes.some((n) => n.id === id && deletable(n))));
  if (!ids.size) return;
  p.nodes = p.nodes.filter((n) => !ids.has(n.id));
  p.edges = p.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to));
  for (const e of p.edges)
    for (const m of e.messages) if (m.skill && ids.has(m.skill)) delete m.skill;
  for (const n of p.nodes)
    if (n.docked?.some((d) => ids.has(d))) n.docked = n.docked.filter((d) => !ids.has(d));
  for (const n of p.nodes)
    for (const item of n.stack) if (item.origin && ids.has(item.origin)) delete item.origin;
  for (const id of ids) delete s.session.positions[id];
  transition(s.session, { type: "select", id: p.nodes[0]?.id ?? "" });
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

export function kindLabel(kind: Kind) {
  return kind === "Shared" ? "Skill" : kind === "SharedSkill" ? "Shared Skill" : kind;
}

/** Kinds that stack under a host instead of standing alone. */
export const stackable = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined && !!rules && Object.hasOwn(rules.children, kind);

export function hosts(p: Project, id: string) {
  return p.nodes.filter((n) => n.docked?.includes(id)).map((n) => n.id);
}

const kindOf = (p: Project, id: string) => p.nodes.find((n) => n.id === id)?.kind;

export function isOrchestrator(rules: GraphRules | undefined, p: Project, id: string) {
  if (!rules) return false;
  const o = rules.orchestrator;
  return kindOf(p, id) === o.kind &&
    p.edges.some((e) => e.communicate && e.from === id && kindOf(p, e.to) === o.sendsTo) &&
    !p.edges.some((e) => e.communicate && e.to === id && kindOf(p, e.from) === o.receivesFrom);
}

/** `moving` is the child itself when it is already placed somewhere. */
export function canDock(rules: GraphRules | undefined, p: Project, kind: Kind, host: string, moving?: string) {
  const target = p.nodes.find((n) => n.id === host);
  const child = rules?.children[kind];
  if (!target || !child || !child.hosts.includes(target.kind)) return false;
  if (child.orchestrator === false && isOrchestrator(rules, p, host)) return false;
  return child.perHost === undefined || (target.docked ?? []).filter((d) =>
    d !== moving && kindOf(p, d) === kind).length < child.perHost;
}

export const paired = (rules: GraphRules | undefined, a: Kind, b: Kind) =>
  !!rules?.edges.pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** Whether an edge from → to may exist next to the other edges, leaving out the edge `except`. */
export function canConnect(rules: GraphRules | undefined, p: Project, from: string, to: string, except?: string) {
  const a = kindOf(p, from), b = kindOf(p, to);
  if (!rules || !a || !b || from === to) return false;
  const { noEndpoint, noTarget } = rules.edges;
  if (noEndpoint.includes(a) || noEndpoint.includes(b) || noTarget.includes(b)) return false;
  const pair = paired(rules, a, b);
  return !p.edges.some((e) => e.id !== except &&
    ((e.from === from && e.to === to) || (pair && e.from === to && e.to === from)));
}

/** A script or shared skill can be referenced by multiple hosts. */
export function dock(
  s: State, id: string, from: string | undefined, to: string | undefined,
  copy: boolean, point: Point, before?: string,
) {
  const p = s.project;
  let node = p.nodes.find((n) => n.id === id);
  if (!node || !stackable(s.rules, node.kind)) return false;
  // A free script copies into a new one; docked, it is shared like any shared child.
  const shared = !!s.rules?.children[node.kind]?.shared && (node.kind !== "Script" || !!to);
  if (to && !canDock(s.rules, p, node.kind, to, copy && !shared ? undefined : id)) return false;
  if (copy && shared && !to) return false;
  if (copy && !shared) {
    const clone: DocumentNode = JSON.parse(JSON.stringify(node));
    clone.id = String(++s.serial);
    for (const item of clone.stack) item.id = String(++s.serial);
    if (node.kind !== "Model" && node.kind !== "Script") clone.path = uniquePath(node.path, p.nodes.map((n) => n.path));
    if (node.kind === "Script") delete clone.docked;
    p.nodes.push(clone);
    node = p.nodes[p.nodes.length - 1]!;
    from = undefined;
  }
  const key = node.id;
  const detach = (host: DocumentNode) => {
    if (host.docked?.includes(key)) host.docked = host.docked.filter((d) => d !== key);
  };
  if (from && !(copy && shared)) {
    const origin = p.nodes.find((n) => n.id === from);
    if (origin) detach(origin);
  }
  if (to) {
    for (const host of p.nodes) if (!shared || host.id === to) detach(host);
    const host = p.nodes.find((n) => n.id === to)!;
    const list = [...(host.docked ?? [])];
    const at = before ? list.indexOf(before) : -1;
    list.splice(at < 0 ? list.length : at, 0, key);
    host.docked = list;
  }
  if (!hosts(p, key).length || !s.session.positions[key])
    s.session.positions[key] = { x: point.x, y: point.y };
  transition(s.session, { type: "select", id: key });
  return true;
}


export function dockReferences(rules: GraphRules | undefined, p: Project) {
  const libraries = new Map(p.nodes.filter(n => n.kind === "Script").map(n => [n.id,n]));
  for (const host of p.nodes) {
    if (!acceptsScript(rules, host.kind)) continue;
    const linked = new Set(host.docked ?? []);
    host.stack = host.stack.filter(item => {
      if (!item.origin || item.kind !== "Script") return true;
      const source = libraries.get(item.origin);
      if (!source?.stack.some(i => i.kind === "Script" && i.value === item.value && i.action === item.action)) {
        delete item.origin;
        return true;
      }
      linked.add(source.id);
      return false;
    });
    if (linked.size) host.docked = [...linked];
  }
  p.edges = p.edges.filter((e) => {
    const target = p.nodes.find((n) => n.id === e.to);
    const host = p.nodes.find((n) => n.id === e.from);
    if (!e.reference || !target || host?.kind !== "Role" || !canDock(rules, p, target.kind, host.id, target.id))
      return true;
    if (target.kind !== "SharedSkill" && hosts(p, target.id).length) return false;
    if (!host.docked?.includes(target.id)) host.docked = [...(host.docked ?? []), target.id];
    return false;
  });
}

/** Moves one end of an edge to another node. Returns false when the result is not a valid edge. */
export function rewire(s: State, id: string, end: "from" | "to", target: string, port?: number) {
  const p = s.project;
  const edge = p.edges.find((e) => e.id === id);
  const node = p.nodes.find((n) => n.id === target);
  if (!edge || !node || stackable(s.rules, node.kind)) return false;
  const from = end === "from" ? target : edge.from;
  const to = end === "to" ? target : edge.to;
  if (!canConnect(s.rules, p, from, to, id)) return false;
  const roles = [from, to].every((x) => kindOf(p, x) === "Role");
  edge.from = from;
  edge.to = to;
  const key = end === "to" ? "targetPort" : "sourcePort";
  if (roles) {
    delete edge.targetPort;
    delete edge.sourcePort;
  } else if (port === undefined) delete edge[key];
  else edge[key] = port;
  transition(s.session, { type: "edge", id, source: from });
  return true;
}

export function detach(s: State, id: string) {
  const edge = s.project.edges.find((e) => e.id === id);
  if (!edge) return;
  s.project.edges = s.project.edges.filter((e) => e.id !== id);
  transition(s.session, { type: "select", id: edge.from });
}

export const formats = ["yaml", "markdown", "txt"] as const;
export type Format = (typeof formats)[number];
const extensions: Record<Format, string> = { yaml: ".yaml", markdown: ".md", txt: ".txt" };

export function formatExtension(format: Format) {
  return extensions[format];
}

export function formatOf(path: string): Format {
  return /\.ya?ml$/i.test(path) ? "yaml" : /\.txt$/i.test(path) ? "txt" : "markdown";
}

/** Swaps the output extension; only an entry renders through the YAML entry template. */
export function setFormat(n: DocumentNode, format: Format) {
  if (formatOf(n.path) === format && /\.[^./\\]+$/.test(n.path)) return;
  n.path = n.path.replace(/\.[^./\\]+$/, "") + extensions[format];
  n.yaml = n.kind === "Entry" && format === "yaml";
}
