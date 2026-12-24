import type { Doc, Edge, Entry, GraphRules, Kind, Preset, Loose, Position, Role, Words } from "../../../services/bake";
import { transition, type Places, type Point, type Session } from "./session.ts";
import { defaultBlocksFor, defaultInlineCommands } from "./blockTemplates.ts";
import { isSystemNode } from "../../../shared/state/systemNodes.ts";

export type State = { preset: Preset; session: Session; rules?: GraphRules };

/** Each section of the preset and the kind of the nodes it holds: a node's path is `<section>.<id>`. */
export const SECTIONS = { roles: "Role", skills: "Skill", commands: "CommandDoc", docs: "Docs" } as const;
export type Section = keyof typeof SECTIONS;
type DocSection = Exclude<Section, "roles">;
/** The lists a role holds of its own, one of each, by kind: the field, which is also the word for it in the role's stack. */
export const OWN = { Command: "commands", Model: "modelPreferences" } as const;
export type OwnKind = keyof typeof OWN;
const OWN_KINDS = Object.keys(OWN) as OwnKind[];
export const isOwn = (kind?: Kind): kind is OwnKind => kind !== undefined && Object.hasOwn(OWN, kind);
const isOwnWord = (word: string) => OWN_KINDS.some((kind) => OWN[kind] === word);
type OwnList = { Command: string[]; Model: Record<string, Words> };
/** The section a plugin's document is read in: its words are its folder's, so the preset holds none. */
export const PLUGINS = "plugins";

export const sectionOf = (kind: Kind) => (Object.keys(SECTIONS) as Section[]).find((s) => SECTIONS[s] === kind);

/** A node by its path: the entry, a role, a document, or one of a role's own lists. A list is the list
 * itself; `holder` is the role or loose card it is a field of, so nothing reads the role's own fields as the list's. */
export type At =
  | { kind: "Entry"; node: Entry }
  | { kind: "Role"; node: Role; id: string }
  | { kind: "Skill" | "Docs" | "CommandDoc"; node: Doc; id: string }
  | { kind: "PluginDoc"; id: string }
  | { [K in OwnKind]: { kind: K; list: OwnList[K]; holder: Role | Loose } }[OwnKind];

/** The list of `kind` that `holder` holds. */
const listIn = (holder: Role | Loose, kind: OwnKind) =>
  holder[OWN[kind]] && ({ kind, list: holder[OWN[kind]], holder } as Extract<At, { kind: OwnKind }>);

export function at(preset: Preset, path: string): At | undefined {
  if (path === "entry") return { kind: "Entry", node: preset.entry };
  const [head, id, own, ...rest] = path.split(".");
  if (id === undefined || rest.length) return undefined;
  if (head === "island") {
    const loose = own === undefined ? preset.island?.[Number(id)] : undefined;
    if (!loose) return undefined;
    return OWN_KINDS.map((kind) => listIn(loose, kind)).find(Boolean);
  }
  if (head === "roles") {
    const role = Object.hasOwn(preset.roles, id) ? preset.roles[id]! : undefined;
    if (!role) return undefined;
    if (own === undefined) return { kind: "Role", node: role, id };
    const kind = OWN_KINDS.find((k) => OWN[k] === own);
    return kind && listIn(role, kind);
  }
  if (head === PLUGINS) return own === undefined ? { kind: "PluginDoc", id } : undefined;
  const kind = (SECTIONS as Record<string, Kind>)[head ?? ""];
  const docs = kind && (preset[head as DocSection] as Record<string, Doc>);
  if (!docs || own !== undefined || !Object.hasOwn(docs, id)) return undefined;
  return { kind: kind as "Skill" | "Docs" | "CommandDoc", node: docs[id]!, id };
}

export const kindAt = (preset: Preset, path: string) => at(preset, path)?.kind;
/** The id a path ends in: what a card shows. */
export const idOf = (path: string) => path.slice(path.lastIndexOf(".") + 1);

/** The paths stacked on `path`, in order. */
export function children(preset: Preset, path: string): string[] {
  const stack = stackHolder(preset, path)?.stack ?? [];
  return stack.map((item) => (isOwnWord(item) ? `${path}.${item}` : item));
}

/** The rules a standing card lists under its name. */
export function cardItems(preset: Preset, path: string): string[] {
  const found = at(preset, path);
  return found && "node" in found ? found.node.settings?.rules ?? [] : [];
}

/** Every path a stack names. */
const stacked = (preset: Preset) =>
  new Set([...Object.keys(preset.roles).map((id) => `roles.${id}`), ...Object.keys(preset.skills).map((id) => `skills.${id}`)]
    .flatMap((host) => children(preset, host)));

/** The cards that stand on their own: the entry, the roles, documents no stack holds, and the loose lists. */
export function roots(preset: Preset): string[] {
  const held = stacked(preset);
  const free = (["skills", "docs"] as const).flatMap((s) => Object.keys(preset[s]).map((id) => `${s}.${id}`)).filter((p) => !held.has(p));
  return ["entry", ...Object.keys(preset.roles).map((id) => `roles.${id}`), ...free, ...(preset.island ?? []).map((_, i) => `island.${i}`)];
}

/** Where a standing card is, read from and written to the preset in whole units. */
export function places(preset: Preset): Places {
  return {
    get(path) {
      const found = at(preset, path);
      const p = found && standing(preset, found)?.position;
      return found && { x: p?.[0] ?? 0, y: p?.[1] ?? 0 };
    },
    set(path, point) {
      const found = at(preset, path);
      const node = found && standing(preset, found);
      if (!node) return;
      const [x, y] = [Math.round(point.x), Math.round(point.y)];
      // Written in place, so only the coordinate that moved tells its readers.
      if (node.position) { node.position[0] = x; node.position[1] = y; }
      else node.position = [x, y];
    },
  };
}

const isLoose = (preset: Preset, node: object): node is Loose => !!preset.island?.includes(node as Loose);

/** What holds the `position` of the card at `found`: the node itself, or a loose list's own card. A role's list and a
 * command document have none: one sits under its role, the other never stands. */
function standing(preset: Preset, found: At): { position?: Position } | undefined {
  if ("list" in found) return isLoose(preset, found.holder) ? found.holder : undefined;
  return found.kind === "CommandDoc" || found.kind === "PluginDoc" ? undefined : found.node;
}

/** The role or skill at `path`, the two kinds that hold a stack. */
function stackHolder(preset: Preset, path: string): Role | Doc | undefined {
  const found = at(preset, path);
  return found?.kind === "Role" || found?.kind === "Skill" ? found.node : undefined;
}

/** Whether `id` may name a node in its section: lowercase letters, digits and `-`, starting with a letter, up to 64.
 * skill_bake checks the same rule (tests/graph-cases.json). */
export const isNodeId = (id: string) => /^[a-z][a-z0-9-]{0,63}$/.test(id);

/** What a typed name is as an id: lowercase, with spaces as `-`. */
export const toNodeId = (text: string) => text.trim().toLowerCase().replace(/\s+/g, "-");

/** `base` when it is free in `section`, else the first free `base-<n>`. */
export function freeId(preset: Preset, section: Section, base: string) {
  const taken = preset[section] as Record<string, unknown>;
  if (!Object.hasOwn(taken, base)) return base;
  let n = 2;
  while (Object.hasOwn(taken, `${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Why `text` cannot rename node `path`, or `undefined` when it can. */
export function idProblem(preset: Preset, path: string, text: string) {
  const [section, id] = path.split(".") as [Section, string];
  const next = toNodeId(text);
  if (next === id || !(section in SECTIONS)) return undefined;
  if (isSystemNode(path)) return "시스템 노드의 이름은 바꿀 수 없습니다.";
  if (!isNodeId(next)) return "이름은 영문 소문자로 시작하고 소문자·숫자·-만 씁니다.";
  if (Object.hasOwn(preset[section], next)) return `${next}은(는) 이미 쓰는 이름입니다.`;
  return undefined;
}

/** `record` with key `from` renamed to `to`, in place. */
function renameKey<T>(record: Record<string, T>, from: string, to: string) {
  const entries = Object.entries(record);
  for (const key of Object.keys(record)) delete record[key];
  for (const [key, value] of entries) record[key === from ? to : key] = value;
}

/** Renames node `path` to what `text` is as an id, and every place that names it. False when it cannot. */
export function renameId(s: State, path: string, text: string) {
  const { preset, session } = s;
  const [section, id] = path.split(".") as [Section, string];
  const next = toNodeId(text);
  if (next === id) return true;
  if (!(section in SECTIONS) || !Object.hasOwn(preset[section], id) || idProblem(preset, path, text)) return false;
  const selected = edgeOf(preset, session.edge);
  renameKey(preset[section] as Record<string, unknown>, id, next);
  const to = `${section}.${next}`;
  // A path names the node itself, or a role's own list beneath it.
  const swap = (p: string) => (p === path ? to : p.startsWith(path + ".") ? to + p.slice(path.length) : p);
  for (const host of [...Object.values(preset.roles), ...Object.values(preset.skills)]) if (host.stack) host.stack = host.stack.map(swap);
  if (section === "commands")
    for (const list of [...Object.values(preset.roles), ...(preset.island ?? [])])
      for (const key of ["commands", "inlineCommands"] as const)
        if (list[key]) list[key] = list[key].map((c) => (c === id ? next : c));
  for (const e of preset.edges ?? []) {
    e.from = swap(e.from);
    e.to = swap(e.to);
  }
  session.document = swap(session.document);
  if (session.page) session.page = swap(session.page);
  session.selected = session.selected.map(swap);
  if (selected) session.edge = edgeKey(selected);
  return true;
}

/** A new command document. */
export function newDoc(preset: Preset) {
  const id = freeId(preset, "commands", "command-doc");
  preset.commands[id] = { blocks: defaultBlocksFor("CommandDoc") };
  return id;
}

/** Shows the nodes of `system`, the app's own preset, beside the user's. They are drawn like any other and never edited
 * or saved; only an edge joining one to a role of the user's is the user's. Its entry stays out: the user's is not the
 * one its roles come in by. */
export function showSystem(preset: Preset, system: Preset) {
  for (const [id, role] of Object.entries(system.roles)) {
    preset.roles[id] = { ...role, position: role.position ? [...role.position] : freePlace(preset) };
    for (const [section, item] of (role.stack ?? []).map((p) => p.split("."))) if (section === "skills" && item && system.skills[item]) preset.skills[item] = { ...system.skills[item] };
    for (const doc of role.commands ?? []) if (system.commands[doc]) preset.commands[doc] = { ...system.commands[doc] };
  }
}

/** `preset` with none of their nodes. The edges to them stay: the host keeps those beside the preset. */
export function withoutSystem(preset: Preset): Preset {
  const own = <T>(section: Section, nodes: Record<string, T>) =>
    Object.fromEntries(Object.entries(nodes).filter(([id]) => !isSystemNode(`${section}.${id}`)));
  return { ...preset, roles: own("roles", preset.roles), skills: own("skills", preset.skills), commands: own("commands", preset.commands) };
}

/** Where a new card goes: the first free place in rows from the top left. */
function freePlace(preset: Preset): Position {
  let x = 28, y = 20;
  const taken = roots(preset).map((p) => places(preset).get(p)!);
  while (taken.some((p) => Math.abs(p.x - x) < 185 && Math.abs(p.y - y) < 112)) {
    x += 240;
    if (x > 510) { x = 28; y += 150; }
  }
  return [x, y];
}

/** Adds a node of `kind`: a document named by its kind (`skill`, then `skill-2`) until the user renames it, or a role's own
 * list: every command document, or no model yet. On the one selected role that takes it, it stacks there. */
export function addNode(s: State, kind: Kind) {
  const { preset, session } = s;
  const position = freePlace(preset);
  const role = session.selected.length === 1 ? session.document : "";
  let path: string;
  if (isOwn(kind)) {
    const first: OwnList = { Command: Object.keys(preset.commands), Model: {} };
    const list = kind === "Command"
      ? { commands: first.Command, inlineCommands: defaultInlineCommands(first.Command) }
      : { modelPreferences: first.Model };
    const host = at(preset, role);
    if (host?.kind === "Role" && canDock(s.rules, preset, kind, role)) {
      Object.assign(host.node, list);
      host.node.stack = [...(host.node.stack ?? []), OWN[kind]];
      path = `${role}.${OWN[kind]}`;
    } else {
      preset.island = [...(preset.island ?? []), { position, ...list }];
      path = `island.${preset.island.length - 1}`;
    }
  } else {
    const section = sectionOf(kind);
    if (!section || kind === "Entry" || kind === "CommandDoc") return;
    const nodes = preset[section] as Record<string, Role | Doc>;
    const id = freeId(preset, section, kind.toLowerCase());
    nodes[id] = { position, blocks: defaultBlocksFor(kind) };
    path = `${section}.${id}`;
    if (role && canDock(s.rules, preset, kind, role)) dock(s, path, undefined, role, false, { x: position[0], y: position[1] });
  }
  transition(session, { type: "select", id: path });
  transition(session, { type: "edit" });
}

/** What the editor knows an edge by: its two ends. A role pair holds one edge, so its key is the way it is drawn. */
export const edgeKey = (e: Pick<Edge, "from" | "to">) => `${e.from}→${e.to}`;
export const edgeOf = (preset: Preset, key?: string) => key === undefined ? undefined : preset.edges?.find((e) => edgeKey(e) === key);

/** What an edge between these kinds means; undefined when none may be drawn. skill_bake reads the same rules. */
export function link(rules: GraphRules | undefined, from: Kind, to: Kind): "enter" | "talk" | "attach" | undefined {
  if (!rules) return undefined;
  if (rules.edges.enter.some(([a, b]) => a === from && b === to)) return "enter";
  if (rules.edges.talk.some(([a, b]) => (a === from && b === to) || (a === to && b === from))) return "talk";
  const only = (k: Kind) => !!rules.kinds[k]?.stackOnly;
  return rules.kinds[from]?.holds?.includes(to) && !only(to) && !only(from) ? "attach" : undefined;
}

/** Whether an edge lists its target to read (it enters a role or attaches a document); every other edge communicates. */
export function references(rules: GraphRules | undefined, preset: Preset, e: Pick<Edge, "from" | "to">) {
  const a = kindAt(preset, e.from), b = kindAt(preset, e.to);
  return !!a && !!b && link(rules, a, b) !== "talk";
}

/** Kinds that only stack on a role: they never take an edge. */
export const stackOnly = (rules: GraphRules | undefined, kind?: Kind) => kind !== undefined && !!rules?.kinds[kind]?.stackOnly;
/** Kinds that may stack on a host: carried onto it, never joined by an edge drawn to it. */
export const stackable = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined && Object.values(rules?.kinds ?? {}).some((k) => k.stack && k.holds?.includes(kind));

/** Whether a node of `kind` may stack on `host`. `moving` is the node itself when it is already placed. */
export function canDock(rules: GraphRules | undefined, preset: Preset, kind: Kind, host: string, moving?: string) {
  const h = at(preset, host);
  if (!h || isSystemNode(host) || !rules?.kinds[h.kind]?.stack || !rules.kinds[h.kind]?.holds?.includes(kind)) return false;
  // A role holds one list of each kind, its own.
  return h.kind !== "Role" || !isOwn(kind) || !h.node[OWN[kind]] || moving === `${host}.${OWN[kind]}`;
}

/** Whether an edge from → to may exist next to the other edges, leaving out the edge `except` (the one being moved). */
export function canConnect(rules: GraphRules | undefined, preset: Preset, from: string, to: string, except?: Pick<Edge, "from" | "to">) {
  const a = kindAt(preset, from), b = kindAt(preset, to);
  const meaning = a && b && link(rules, a, b);
  if (!meaning || from === to) return false;
  // A system role only talks, with a role of the user's.
  const system = [from, to].filter(isSystemNode).length;
  if (system === 2 || (system && meaning !== "talk")) return false;
  return !(preset.edges ?? []).some((e) => !(except && e.from === except.from && e.to === except.to) &&
    ((e.from === from && e.to === to) || (meaning === "talk" && e.from === to && e.to === from)));
}

export function choose(s: State, id: string) {
  const g = s.session.gesture;
  if (!at(s.preset, id)) return;
  if (g.type !== "connect") return transition(s.session, { type: "select", id });
  if (g.source === id) return transition(s.session, { type: "cancel" });
  const meaning = link(s.rules, kindAt(s.preset, g.source)!, kindAt(s.preset, id)!);
  const existing = s.preset.edges?.find((e) => (e.from === g.source && e.to === id) || (meaning === "talk" && e.from === id && e.to === g.source));
  if (!existing && !canConnect(s.rules, s.preset, g.source, id)) return transition(s.session, { type: "cancel" });
  const edge = existing ?? { from: g.source, to: id };
  if (!existing) s.preset.edges = [...(s.preset.edges ?? []), edge];
  transition(s.session, { type: "edge", id: edgeKey(edge), source: edge.from });
}

/** The entry is the pipeline's one starting point and the system nodes are the app's, so they are never deleted. */
export const deletable = (path: string) => path !== "entry" && !isSystemNode(path);

/** Takes a role's own list off it, or a loose one off the island, leaving no word for it in the stack. */
function dropList(preset: Preset, path: string) {
  const found = at(preset, path);
  if (!found || !("list" in found)) return;
  const field = OWN[found.kind];
  const holder = found.holder;
  if (isLoose(preset, holder)) preset.island = preset.island!.filter((l) => l !== holder);
  else {
    delete holder[field];
    if (field === "commands") delete holder.inlineCommands;
    holder.stack = holder.stack?.filter((w) => w !== field);
  }
}

/** Deletes `paths` and every place that names them. */
function removeNodes(preset: Preset, paths: string[]) {
  // Loose lists go by their node, before any index moves.
  for (const path of paths.filter((p) => isOwn(kindAt(preset, p)))) dropList(preset, path);
  const gone = (p: string) => paths.some((path) => p === path || p.startsWith(path + "."));
  for (const path of paths) {
    const [section, id] = path.split(".") as [Section, string];
    if (section in SECTIONS && id !== undefined && path.split(".").length === 2) delete (preset[section] as Record<string, unknown>)[id];
  }
  for (const host of [...Object.values(preset.roles), ...Object.values(preset.skills)]) if (host.stack?.some(gone)) host.stack = host.stack.filter((p) => !gone(p));
  preset.edges = preset.edges?.filter((e) => !gone(e.from) && !gone(e.to));
}

export function removeSelected(s: State) {
  const { preset, session } = s;
  if (session.edge) {
    preset.edges = preset.edges?.filter((e) => edgeKey(e) !== session.edge);
    return transition(session, { type: "select", id: session.document });
  }
  const paths = session.selected.filter((p) => deletable(p) && at(preset, p));
  if (!paths.length) return;
  removeNodes(preset, paths);
  transition(session, { type: "select", id: "entry" });
}

/** Deletes a user's own command document, and every list's reading of it. */
export function removeDoc(preset: Preset, id: string) {
  delete preset.commands[id];
  for (const list of [...Object.values(preset.roles), ...(preset.island ?? [])])
    for (const key of ["commands", "inlineCommands"] as const)
      if (list[key]?.includes(id)) list[key] = list[key].filter((d) => d !== id);
}

/** Carries the card at `path` from host `from` (none when it stands alone) onto host `to`, before `before`, or onto the canvas
 * at `point`. A document is one node wherever it is stacked: carrying moves it, a copy stacks it on one more host. A role's
 * own list belongs to it: a copy is a list of its own. Answers where the card ended up, or undefined. */
export function dock(s: State, path: string, from: string | undefined, to: string | undefined, copy: boolean, point: Point, before?: string) {
  const { preset, rules } = s;
  const found = at(preset, path);
  if (!found || found.kind === "PluginDoc" || !stackable(rules, found.kind) || isSystemNode(path)) return undefined;
  const position: Position = [Math.round(point.x), Math.round(point.y)];
  if ("list" in found) {
    if (to && !canDock(rules, preset, found.kind, to, copy ? undefined : path)) return undefined;
    if (to && path.startsWith(to + ".")) return reorder(preset, to, path, before);
    const field = OWN[found.kind];
    // A plain copy: the list may be a live store value, which structuredClone cannot read.
    const list = { [field]: Array.isArray(found.list) ? [...found.list] : Object.fromEntries(Object.entries(found.list).map(([key, w]) => [key, { ...w }])) };
    if (found.kind === "Command" && found.holder.inlineCommands?.length)
      Object.assign(list, { inlineCommands: [...found.holder.inlineCommands] });
    if (!copy) dropList(preset, path);
    if (!to) {
      preset.island = [...(preset.island ?? []), { position, ...list }];
      return `island.${preset.island.length - 1}`;
    }
    const role = preset.roles[idOf(to)]!;
    Object.assign(role, list);
    role.stack = insert(role.stack ?? [], field, before && children(preset, to).indexOf(before));
    return `${to}.${field}`;
  }
  if (to && !canDock(rules, preset, found.kind, to)) return undefined;
  if (to && from === to && !copy) return reorder(preset, to, path, before);
  const host = (p: string) => stackHolder(preset, p);
  if (to && host(to)?.stack?.includes(path)) return undefined;
  if (copy && !to) return undefined;
  const origin = from && !copy ? host(from) : undefined;
  if (origin) origin.stack = origin.stack?.filter((p) => p !== path);
  const node = found.node as Doc;
  if (to) {
    const target = host(to)!;
    target.stack = insert(target.stack ?? [], path, before ? children(preset, to).indexOf(before) : -1);
    // Stacked, it is read through its host: the edges it stood with go.
    delete node.position;
    preset.edges = preset.edges?.filter((e) => e.from !== path && e.to !== path);
  } else if (!stacked(preset).has(path)) node.position = position;
  return path;
}

function insert(list: string[], item: string, at: number | "" | undefined) {
  const next = list.filter((x) => x !== item);
  next.splice(typeof at === "number" && at >= 0 ? at : next.length, 0, item);
  return next;
}

/** Moves a card within its own host's stack, before `before`. */
function reorder(preset: Preset, host: string, path: string, before?: string) {
  const node = stackHolder(preset, host)!;
  const items = children(preset, host);
  const words = node.stack ?? [];
  const item = words[items.indexOf(path)]!;
  const without = words.filter((w) => w !== item);
  const target = before ? without.indexOf(words[items.indexOf(before)]!) : -1;
  without.splice(target < 0 ? without.length : target, 0, item);
  node.stack = without;
  return path;
}

/** Moves one end of an edge to another node. Returns false when the result is not a valid edge. */
export function rewire(s: State, id: string, end: "from" | "to", target: string, port?: number) {
  const { preset, rules } = s;
  const edge = edgeOf(preset, id);
  if (!edge || !at(preset, target)) return false;
  const from = end === "from" ? target : edge.from;
  const to = end === "to" ? target : edge.to;
  if (!canConnect(rules, preset, from, to, edge)) return false;
  const talk = link(rules, kindAt(preset, from)!, kindAt(preset, to)!) === "talk";
  edge.from = from;
  edge.to = to;
  const key = end === "to" ? "targetPort" : "sourcePort";
  if (talk) {
    delete edge.targetPort;
    delete edge.sourcePort;
  } else if (port === undefined) delete edge[key];
  else edge[key] = port;
  transition(s.session, { type: "edge", id: edgeKey(edge), source: from });
  return true;
}

export function detach(s: State, id: string) {
  const edge = edgeOf(s.preset, id);
  if (!edge) return;
  s.preset.edges = s.preset.edges?.filter((e) => edgeKey(e) !== id);
  transition(s.session, { type: "select", id: edge.from });
}

export { kindLabel } from "../../../shared/nodeKinds.ts";
