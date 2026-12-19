import type { DocumentNode, Edge, Format, GraphRules, Kind, Project } from "../../../services/bake";
import { transition, type Point, type Session } from "./session.ts";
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
          name: { text: "Editorial" },
          stack: [],
        },
        {
          id: "r",
          kind: "Role",
          name: { text: "Editor" },
          description: { text: "Review the draft and report concrete changes." },
          stack: [
            { id: "1", kind: "Thinking", value: "English" },
            { id: "2", kind: "Rule", value: "Quote the source." },
            { id: "3", kind: "Script", value: "check" },
          ],
        },
        {
          id: "a",
          kind: "Role",
          name: { text: "Reader" },
          stack: [],
        },
        {
          id: "s",
          kind: "Skill",
          name: { text: "Citations" },
          description: { text: "Keep source citations with each finding." },
          stack: [],
        },
      ],
      edges: [
        {
          id: "4",
          from: "e",
          to: "r",
        },
        {
          id: "5",
          from: "r",
          to: "a",
        },
        {
          id: "6",
          from: "r",
          to: "s",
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

/** A new document of the shared skill. */
export function newDoc(s: State): DocumentNode {
  const id = String(++s.serial);
  return { id, kind: "SharedSkill", name: { text: kindLabel("Skill") + " " + id }, stack: [], blocks: defaultBlocksFor("SharedSkill") };
}

/** The project's one shared skill node. */
export const sharedSkill = (p: Project) => p.nodes.find((n) => n.kind === "SharedSkill");

/** The node or shared skill document `id` names. */
export const findPage = (p: Project, id: string) =>
  p.nodes.find((n) => n.id === id) ?? sharedSkill(p)?.docs?.find((d) => d.id === id);

/** Keeps each host's picks in step with where the shared skill stacks: a new host reads every document, a
 * host reads only documents that exist, and a host left reading none lets the shared skill go. */
export function syncPicks(p: Project) {
  const shared = sharedSkill(p);
  const ids = shared?.docs?.map((d) => d.id) ?? [];
  for (const host of p.nodes) {
    if (!shared || !host.docked?.includes(shared.id)) { delete host.picks; continue; }
    const kept = (host.picks ?? []).filter((id) => ids.includes(id));
    const picks = host.picks === undefined ? ids : kept;
    if (picks.length) host.picks = [...picks];
    else { delete host.picks; host.docked = host.docked.filter((d) => d !== shared.id); }
  }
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
    name: { text: kindLabel(kind) + " " + id },
    // A kind written as a document of its own starts from its kind's blocks.
    blocks: s.rules?.kinds[kind]?.file ? defaultBlocksFor(kind) : undefined,
    stack: [],
    docs: kind === "SharedSkill" ? [newDoc(s)] : undefined,
  });
  s.session.positions[id] = { x, y };
  const role = s.session.selected.length === 1 ? s.session.document : "";
  if (role && canDock(s.rules, s.project, kind, role)) dock(s, id, undefined, role, false, { x, y });
  transition(s.session, { type: "select", id });
  transition(s.session, { type: "edit" });
}

export const acceptsScript = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined && !!rules?.kinds.Script?.hosts?.includes(kind);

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
  if (!existing)
    s.project.edges.push({
      id: key,
      from: g.source,
      to: id,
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
  for (const n of p.nodes)
    if (n.docked?.some((d) => ids.has(d))) n.docked = n.docked.filter((d) => !ids.has(d));
  syncPicks(p);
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

export { kindLabel } from "../../../shared/nodeKinds.ts";
import { kindLabel } from "../../../shared/nodeKinds.ts";

/** Kinds that stack under a host instead of standing alone. */
export const stackable = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined && !!rules?.kinds[kind]?.hosts?.length;

/** Where `n` is written, as the bake does it from the graph rules: for the first host it stacks on, else standing
 * free; empty for a node that writes no file. */
export function writtenAt(rules: GraphRules | undefined, p: Project, n: DocumentNode | undefined) {
  const kind = n && rules?.kinds[n.kind];
  if (!n || !kind) return "";
  const shared = sharedSkill(p)?.docs?.some((d) => d.id === n.id);
  const host = p.nodes.find((h) => shared ? h.picks?.includes(n.id) : h.docked?.includes(n.id));
  const template = host ? kind.stacked ?? kind.file : kind.file;
  if (!template) return "";
  const folder = (name: string) => name.trim().replace(/[^\p{L}\p{N}_-]/gu, "-") || "role";
  const key = (r: DocumentNode) => r.key?.trim() || (r.name.en?.trim() || r.name.text).trim();
  const file = template.replace("{id}", n.id).replace("{key}", folder(key(n)))
    .replace("{host}", host ? folder(host.kind === "Role" ? key(host) : "entry") : "");
  return file + extensions[kind.format ?? (kind.formats ? n.format : undefined) ?? "markdown"];
}

export function hosts(p: Project, id: string) {
  return p.nodes.filter((n) => n.docked?.includes(id)).map((n) => n.id);
}

const kindOf = (p: Project, id: string) => p.nodes.find((n) => n.id === id)?.kind;

/** Whether an edge lists its target as a document to read, by the kind it leaves; every other edge communicates. */
export function references(rules: GraphRules | undefined, p: Project, e: Pick<Edge, "from">) {
  return !!rules?.edges.referenceFrom.includes(kindOf(p, e.from)!);
}

/** `moving` is the child itself when it is already placed somewhere. */
export function canDock(rules: GraphRules | undefined, p: Project, kind: Kind, host: string, moving?: string) {
  const target = p.nodes.find((n) => n.id === host);
  const child = rules?.kinds[kind];
  if (!target || !child?.hosts?.includes(target.kind)) return false;
  return child.perHost === undefined || (target.docked ?? []).filter((d) =>
    d !== moving && kindOf(p, d) === kind).length < child.perHost;
}

export const paired = (rules: GraphRules | undefined, a: Kind, b: Kind) =>
  !!rules?.edges.pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** Whether an edge from → to may exist next to the other edges, leaving out the edge `except`. */
export function canConnect(rules: GraphRules | undefined, p: Project, from: string, to: string, except?: string) {
  const a = kindOf(p, from), b = kindOf(p, to);
  if (!rules || !a || !b || !rules.kinds[a] || !rules.kinds[b] || from === to) return false;
  if (stackable(rules, a) || stackable(rules, b) || rules.edges.noTarget.includes(b)) return false;
  const pair = paired(rules, a, b);
  // An edge either lists its target to read or joins a pair that communicates.
  if (!pair && !rules.edges.referenceFrom.includes(a)) return false;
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
  const shared = !!s.rules?.kinds[node.kind]?.shared && (node.kind !== "Script" || !!to);
  if (to && !canDock(s.rules, p, node.kind, to, copy && !shared ? undefined : id)) return false;
  if (copy && shared && !to) return false;
  if (copy && !shared) {
    const clone: DocumentNode = JSON.parse(JSON.stringify(node));
    clone.id = String(++s.serial);
    for (const item of clone.stack) item.id = String(++s.serial);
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
  syncPicks(p);
  if (!hosts(p, key).length || !s.session.positions[key])
    s.session.positions[key] = { x: point.x, y: point.y };
  transition(s.session, { type: "select", id: key });
  return true;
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

export type { Format } from "../../../services/bake";
export const formats: readonly Format[] = ["yaml", "markdown", "txt"];
const extensions: Record<Format, string> = { yaml: ".yaml", markdown: ".md", txt: ".txt" };

export function formatExtension(format: Format) {
  return extensions[format];
}

export const formatOf = (n: DocumentNode | undefined): Format => n?.format ?? "markdown";

/** Sets the format a node is written in; Markdown is the default, so it is left unset. */
export function setFormat(n: DocumentNode, format: Format) {
  if (format === "markdown") delete n.format;
  else n.format = format;
}
