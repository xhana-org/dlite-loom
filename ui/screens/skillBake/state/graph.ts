import type { DocumentNode, Edge, GraphRules, Kind, Project } from "../../../services/bake";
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
          stack: [],
        },
        {
          id: "r",
          kind: "Role",
          description: { text: "Review the draft and report concrete changes." },
          stack: [
            { kind: "Thinking", value: "English" },
            { kind: "Rule", value: "Quote the source." },
            { kind: "Script", value: "check" },
          ],
        },
        {
          id: "a",
          kind: "Role",
          stack: [],
        },
        {
          id: "s",
          kind: "Skill",
          description: { text: "Keep source citations with each finding." },
          stack: [],
        },
      ],
      edges: [
        {
          from: "e",
          to: "r",
        },
        {
          from: "r",
          to: "a",
        },
        {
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

/** Whether `id` may name a node: lowercase letters, digits and `-`, starting with a letter, up to 64, then an
 * optional `_<n>` that a copy takes (`model`, `model_1`). skill_bake checks the same rule (graph-cases.json). */
export const isNodeId = (id: string) => /^[a-z][a-z0-9-]{0,63}(_[1-9][0-9]*)?$/.test(id);

/** What a typed name is as an id: lowercase, with spaces as `-`. */
export const toNodeId = (text: string) => text.trim().toLowerCase().replace(/\s+/g, "-");

/** Every id the project holds: nodes, command documents, scripts and their actions share one namespace. */
export function takenIds(p: Project) {
  const ids = new Set<string>();
  for (const n of [...p.nodes, ...(p.commands ?? [])]) {
    ids.add(n.id);
  }
  for (const sc of p.scripts) {
    ids.add(sc.id);
    for (const a of sc.actions ?? []) ids.add(a.id);
  }
  return ids;
}

/** `base` when it is free, else the first free `base_<n>`: how a new node or a copy is named. */
export function freeId(p: Project, base: string) {
  const taken = takenIds(p);
  if (!taken.has(base)) return base;
  let n = 1;
  while (taken.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

/** The id a copy of `id` takes: the next free `_<n>` of the same base. */
export const copyId = (p: Project, id: string) => freeId(p, id.replace(/_[1-9][0-9]*$/, ""));

/** Why `text` cannot rename `id`, or `undefined` when it can. */
export function idProblem(p: Project, id: string, text: string) {
  const next = toNodeId(text);
  if (next === id) return undefined;
  if (!isNodeId(next)) return "이름은 영문 소문자로 시작하고 소문자·숫자·-만 씁니다. 끝의 _숫자는 복제본 번호입니다.";
  if (takenIds(p).has(next)) return `${next}은(는) 이미 쓰는 이름입니다.`;
  return undefined;
}

/** Renames node or command document `id` to what `text` is as an id, and every place that names it. False when it cannot. */
export function renameId(s: State, id: string, text: string) {
  const p = s.project;
  const next = toNodeId(text);
  if (next === id) return true;
  if (idProblem(p, id, text)) return false;
  const page = [...p.nodes, ...(p.commands ?? [])].find((n) => n.id === id);
  if (!page) return false;
  const selected = edgeOf(p, s.session.edge);
  page.id = next;
  const swap = (list?: string[]) => list?.map((x) => x === id ? next : x);
  for (const n of p.nodes) {
    if (n.docked?.includes(id)) n.docked = swap(n.docked);
    if (n.picks?.includes(id)) n.picks = swap(n.picks);
  }
  for (const e of p.edges) {
    if (e.from === id) e.from = next;
    if (e.to === id) e.to = next;
  }
  const at = s.session.positions[id];
  if (at) { s.session.positions[next] = at; delete s.session.positions[id]; }
  if (s.session.document === id) s.session.document = next;
  if (s.session.page === id) s.session.page = next;
  s.session.selected = s.session.selected.map((x) => x === id ? next : x);
  if (selected) s.session.edge = edgeKey(selected);
  return true;
}

/** A new command document. */
export function newDoc(s: State): DocumentNode {
  return { id: freeId(s.project, "command-doc"), kind: "Command", stack: [], blocks: defaultBlocksFor("Command") };
}

/** The node or command document `id` names. */
export const findPage = (p: Project, id: string) =>
  p.nodes.find((n) => n.id === id) ?? p.commands?.find((d) => d.id === id);

/** Adds a node of `kind`, named by its kind (`skill`, then `skill_1`) until the user renames it. */
export function addNode(s: State, kind: Kind, base = kind.toLowerCase()) {
  const id = freeId(s.project, base);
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
  // A document starts from its kind's blocks; a command node has no words, and reads every command document.
  const shared = kind === "Command";
  s.project.nodes.push({
    id,
    kind,
    blocks: s.rules?.kinds[kind]?.document && !shared ? defaultBlocksFor(kind) : undefined,
    stack: [],
    picks: shared ? (s.project.commands ?? []).map((d) => d.id) : undefined,
  });
  s.session.positions[id] = { x, y };
  const role = s.session.selected.length === 1 ? s.session.document : "";
  if (role && canDock(s.rules, s.project, kind, role)) dock(s, id, undefined, role, false, { x, y });
  transition(s.session, { type: "select", id });
  transition(s.session, { type: "edit" });
}

/** What the editor knows an edge by: its two ends. A role pair holds one edge, so its key is the way it is drawn. */
export const edgeKey = (e: Pick<Edge, "from" | "to">) => `${e.from}→${e.to}`;
export const edgeOf = (p: Project, key?: string) => key === undefined ? undefined : p.edges.find((e) => edgeKey(e) === key);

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
  // Stacking is done by carrying a card onto its host, never by drawing a connection.
  if (stackable(s.rules, source?.kind) || stackable(s.rules, target?.kind))
    return transition(s.session, {type:"cancel"});
  const pair = !!source && !!target && paired(s.rules, source.kind, target.kind);
  const existing = s.project.edges.find(
    e => (e.from === g.source && e.to === id) || (pair && e.from === id && e.to === g.source),
  );
  if (!existing && !canConnect(s.rules, s.project, g.source, id)) return transition(s.session, {type:"cancel"});
  const edge = existing ?? { from: g.source, to: id };
  if (!existing) s.project.edges.push(edge);
  transition(s.session, { type: "edge", id: edgeKey(edge), source: edge.from });
}

/** The entry node is the pipeline's one starting point, so it is never deleted. */
export const deletable = (n: DocumentNode) => n.kind !== "Entry";

export function removeSelected(s: State) {
  const p = s.project;
  const edge = s.session.edge;
  if (edge) {
    p.edges = p.edges.filter((e) => edgeKey(e) !== edge);
    return transition(s.session, { type: "select", id: s.session.document });
  }
  const ids = new Set(s.session.selected.filter((id) => p.nodes.some((n) => n.id === id && deletable(n))));
  if (!ids.size) return;
  p.nodes = p.nodes.filter((n) => !ids.has(n.id));
  p.edges = p.edges.filter((e) => !ids.has(e.from) && !ids.has(e.to));
  for (const n of p.nodes)
    if (n.docked?.some((d) => ids.has(d))) n.docked = n.docked.filter((d) => !ids.has(d));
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

/** Kinds that stack under a host instead of standing alone. */
export const stackable = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined && !!rules?.kinds[kind]?.hosts?.length;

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

/** Whether an edge from → to may exist next to the other edges, leaving out the edge `except` (the one being moved). */
export function canConnect(rules: GraphRules | undefined, p: Project, from: string, to: string, except?: Pick<Edge, "from" | "to">) {
  const a = kindOf(p, from), b = kindOf(p, to);
  if (!rules || !a || !b || !rules.kinds[a] || !rules.kinds[b] || from === to) return false;
  if (stackable(rules, a) || stackable(rules, b) || rules.edges.noTarget.includes(b)) return false;
  const pair = paired(rules, a, b);
  // An edge either lists its target to read or joins a pair that communicates.
  if (!pair && !rules.edges.referenceFrom.includes(a)) return false;
  return !p.edges.some((e) => !(except && e.from === except.from && e.to === except.to) &&
    ((e.from === from && e.to === to) || (pair && e.from === to && e.to === from)));
}

/** A shared kind (a docked script, a docs node) can be referenced by multiple hosts. */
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
    clone.id = copyId(p, node.id);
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


/** Moves one end of an edge to another node. Returns false when the result is not a valid edge. */
export function rewire(s: State, id: string, end: "from" | "to", target: string, port?: number) {
  const p = s.project;
  const edge = edgeOf(p, id);
  const node = p.nodes.find((n) => n.id === target);
  if (!edge || !node || stackable(s.rules, node.kind)) return false;
  const from = end === "from" ? target : edge.from;
  const to = end === "to" ? target : edge.to;
  if (!canConnect(s.rules, p, from, to, edge)) return false;
  const roles = [from, to].every((x) => kindOf(p, x) === "Role");
  edge.from = from;
  edge.to = to;
  const key = end === "to" ? "targetPort" : "sourcePort";
  if (roles) {
    delete edge.targetPort;
    delete edge.sourcePort;
  } else if (port === undefined) delete edge[key];
  else edge[key] = port;
  transition(s.session, { type: "edge", id: edgeKey(edge), source: from });
  return true;
}

export function detach(s: State, id: string) {
  const edge = edgeOf(s.project, id);
  if (!edge) return;
  s.project.edges = s.project.edges.filter((e) => edgeKey(e) !== id);
  transition(s.session, { type: "select", id: edge.from });
}

