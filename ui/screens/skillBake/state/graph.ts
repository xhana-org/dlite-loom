import type {
  CommandList,
  Doc,
  Edge,
  Entry,
  GraphRules,
  Kind,
  ModelList,
  PluginList,
  Preset,
  Position,
  Role,
} from "../../../services/bake";
import {
  transition,
  type Places,
  type Point,
  type Session,
} from "./session.ts";
import { defaultBlocksFor } from "./blockTemplates.ts";

export type State = { preset: Preset; session: Session; rules?: GraphRules };

/** Each section of the preset and the kind of the nodes it holds: a node's path is `<section>.<id>`. */
export const SECTIONS = {
  roles: "Role",
  skills: "Skill",
  docs: "Docs",
} as const;
export type Section = keyof typeof SECTIONS;
type DocSection = Exclude<Section, "roles">;
/** The kinds that hold a list: the section they are in, each by its path, and the word they are named by, after the role it
 * was made for (`roles.worker.commands`) or alone. Whose it is, only the role's stack says. */
export const LISTS = {
  Command: { section: "commands", word: "commands" },
  Plugin: { section: "plugins", word: "plugins" },
  Model: { section: "models", word: "modelPref" },
} as const;
export type ListKind = keyof typeof LISTS;
const LIST_KINDS = Object.keys(LISTS) as ListKind[];
export const isList = (kind?: Kind): kind is ListKind =>
  kind !== undefined && Object.hasOwn(LISTS, kind);
type ListNode = { Command: CommandList; Plugin: PluginList; Model: ModelList };
/** What a plugin's document is read under: its words are its folder's, so the preset holds none. */
export const PLUGINS = "plugins";

export const sectionOf = (kind: Kind) =>
  (Object.keys(SECTIONS) as Section[]).find((s) => SECTIONS[s] === kind);

/** A node by its path: the entry, a role, a document, a list, or a command a list holds (`<list>.<id>`). */
export type At =
  | { kind: "Entry"; node: Entry }
  | { kind: "Role"; node: Role; id: string }
  | { kind: "Skill" | "Docs" | "CommandDoc"; node: Doc; id: string }
  | { kind: "PluginDoc"; id: string }
  | { [K in ListKind]: { kind: K; list: ListNode[K] } }[ListKind];

const listsOf = (preset: Preset, kind: ListKind) =>
  preset[LISTS[kind].section] as Record<
    string,
    CommandList | PluginList | ModelList
  >;
/** How many things a list holds. */
export const held = (found: Extract<At, { kind: ListKind }>) =>
  found.kind === "Command"
    ? Object.keys(found.list.commands).length
    : found.kind === "Plugin"
      ? found.list.plugins.length
      : found.list.modelPref.length;

export function at(preset: Preset, path: string): At | undefined {
  if (path === "entry") return { kind: "Entry", node: preset.entry };
  for (const kind of LIST_KINDS) {
    const lists = listsOf(preset, kind);
    if (Object.hasOwn(lists, path))
      return { kind, list: lists[path] } as Extract<At, { kind: ListKind }>;
  }
  const cut = path.lastIndexOf(".");
  if (cut < 0) return undefined;
  const [host, id] = [path.slice(0, cut), path.slice(cut + 1)];
  if (Object.hasOwn(preset.commands, host)) {
    const commands = preset.commands[host]!.commands;
    return Object.hasOwn(commands, id)
      ? { kind: "CommandDoc", node: commands[id]!, id }
      : undefined;
  }
  if (host === PLUGINS) return { kind: "PluginDoc", id };
  if (
    !Object.hasOwn(SECTIONS, host) ||
    !Object.hasOwn(preset[host as Section], id)
  )
    return undefined;
  if (host === "roles") return { kind: "Role", node: preset.roles[id]!, id };
  return {
    kind: SECTIONS[host as DocSection],
    node: preset[host as DocSection][id]!,
    id,
  };
}

export const kindAt = (preset: Preset, path: string) => at(preset, path)?.kind;
/** The id a path ends in: what a card shows. */
export const idOf = (path: string) => path.slice(path.lastIndexOf(".") + 1);

/** The paths stacked on `path`, in order. */
export const children = (preset: Preset, path: string): string[] => [
  ...(stackHolder(preset, path)?.stack ?? []),
];

/** Every path a stack names. */
const stacked = (preset: Preset) =>
  new Set(
    [
      ...(preset.entry.stack ?? []),
      ...Object.values(preset.roles),
      ...Object.values(preset.skills),
    ].flatMap((host) =>
      typeof host === "string" ? [host] : (host.stack ?? []),
    ),
  );

/** The role list `path` is stacked on. */
export const hostOf = (preset: Preset, path: string) =>
  Object.keys(preset.roles)
    .map((id) => `roles.${id}`)
    .find((role) => stackHolder(preset, role)?.stack?.includes(path));

/** The cards that stand on their own: the entry, the roles, and what no stack holds. */
export function roots(preset: Preset): string[] {
  const on = stacked(preset);
  const free = (["skills", "docs"] as const).flatMap((s) =>
    Object.keys(preset[s]).map((id) => `${s}.${id}`),
  );
  const lists = LIST_KINDS.flatMap((kind) =>
    Object.keys(listsOf(preset, kind)),
  );
  return [
    "entry",
    ...Object.keys(preset.roles).map((id) => `roles.${id}`),
    ...[...free, ...lists].filter((p) => !on.has(p)),
  ];
}

/** Where a standing card is, read from and written to the preset in whole units. */
export function places(preset: Preset): Places {
  return {
    get(path) {
      const found = at(preset, path);
      const p = found && standing(preset, path, found)?.position;
      return found && { x: p?.[0] ?? 0, y: p?.[1] ?? 0 };
    },
    set(path, point) {
      const found = at(preset, path);
      const node = found && standing(preset, path, found);
      if (!node) return;
      const [x, y] = [Math.round(point.x), Math.round(point.y)];
      // Written in place, so only the coordinate that moved tells its readers.
      if (node.position) {
        node.position[0] = x;
        node.position[1] = y;
      } else node.position = [x, y];
    },
  };
}

/** What holds the `position` of the card at `found`: the node itself. A stacked list has none, sitting under its role, and
 * neither do a command and a plugin, which are no cards. */
function standing(
  preset: Preset,
  path: string,
  found: At,
): { position?: Position } | undefined {
  if ("list" in found)
    return stacked(preset).has(path) ? undefined : found.list;
  return found.kind === "CommandDoc" || found.kind === "PluginDoc"
    ? undefined
    : found.node;
}

/** The entry, role or skill at `path` — the kinds that hold a stack. */
function stackHolder(
  preset: Preset,
  path: string,
): Entry | Role | Doc | undefined {
  const found = at(preset, path);
  return found?.kind === "Entry" ||
    found?.kind === "Role" ||
    found?.kind === "Skill"
    ? found.node
    : undefined;
}

/** Whether `id` may name a node in its section: lowercase letters, digits and `-`, starting with a letter, up to 64.
 * skill_bake checks the same rule (tests/graph-cases.json). */
export const isNodeId = (id: string) => /^[a-z][a-z0-9-]{0,63}$/.test(id);

/** What a typed name is as an id: lowercase, with spaces as `-`. */
export const toNodeId = (text: string) =>
  text.trim().toLowerCase().replace(/\s+/g, "-");

/** `base` when it is free among `taken`, else the first free `base-<n>`. */
export function free(taken: object, base: string) {
  if (!Object.hasOwn(taken, base)) return base;
  let n = 2;
  while (Object.hasOwn(taken, `${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** The nodes `path` is named among, and its own name there. */
function named(
  preset: Preset,
  path: string,
): [Record<string, unknown>, string] | undefined {
  const cut = path.lastIndexOf(".");
  const [host, id] = [path.slice(0, cut), path.slice(cut + 1)];
  if (Object.hasOwn(preset.commands, host))
    return [preset.commands[host]!.commands, id];
  return Object.hasOwn(SECTIONS, host)
    ? [preset[host as Section], id]
    : undefined;
}

/** Why `text` cannot rename node `path`, or `undefined` when it can. */
export function idProblem(preset: Preset, path: string, text: string) {
  const [among, id] = named(preset, path) ?? [];
  const next = toNodeId(text);
  if (!among || next === id) return undefined;
  if (!isNodeId(next))
    return "이름은 영문 소문자로 시작하고 소문자·숫자·-만 씁니다.";
  const lists =
    path.startsWith("roles.") &&
    LIST_KINDS.some((kind) =>
      Object.keys(listsOf(preset, kind)).some((list) =>
        list.startsWith(`roles.${next}.`),
      ),
    );
  if (Object.hasOwn(among, next) || (among === preset.roles && lists))
    return `${next}은(는) 이미 쓰는 이름입니다.`;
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
  const [among, id] = named(preset, path) ?? [];
  const next = toNodeId(text);
  if (next === id) return true;
  if (
    !among ||
    id === undefined ||
    !Object.hasOwn(among, id) ||
    idProblem(preset, path, text)
  )
    return false;
  const selected = edgeOf(preset, session.edge);
  renameKey(among, id, next);
  const to = path.slice(0, -id.length) + next;
  // A path names the node itself, or what is named after it: a role's lists and the commands they hold.
  const swap = (p: string) =>
    p === path ? to : p.startsWith(path + ".") ? to + p.slice(path.length) : p;
  for (const kind of LIST_KINDS) {
    const lists = listsOf(preset, kind);
    for (const list of Object.keys(lists))
      if (swap(list) !== list) renameKey(lists, list, swap(list));
  }
  for (const host of [
    preset.entry,
    ...Object.values(preset.roles),
    ...Object.values(preset.skills),
  ]) {
    const stack = host.stack;
    if (!stack) continue;
    stack.forEach((held, i) => {
      const renamed = swap(held);
      if (renamed !== held) stack[i] = renamed;
    });
  }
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

/** Where a new card goes: the first free place in rows from the top left. */
function freePlace(preset: Preset): Position {
  let x = 28,
    y = 20;
  const taken = roots(preset).map((p) => places(preset).get(p)!);
  while (
    taken.some((p) => Math.abs(p.x - x) < 185 && Math.abs(p.y - y) < 112)
  ) {
    x += 240;
    if (x > 510) {
      x = 28;
      y += 150;
    }
  }
  return [x, y];
}

/** Adds a node of `kind`, named by its kind (`skill`, then `skill-2`) until the user renames it: `made` when it comes from
 * elsewhere, with a name of its own. When `place` is given (drag-and-drop), places it there (or stacks on `place.host`);
 * otherwise on the one selected role that takes it, or a free spot on the canvas. */
export function addNode(
  s: State,
  kind: Kind,
  made?: { id: string; node: object },
  place?: { point?: Point; host?: string; before?: string },
) {
  const { preset, session } = s;
  const position: Position = place?.point
    ? [Math.round(place.point.x), Math.round(place.point.y)]
    : freePlace(preset);
  const role = place
    ? (place.host ?? "")
    : session.selected.length === 1
      ? session.document
      : "";
  let path: string;
  if (isList(kind)) {
    const { word } = LISTS[kind];
    const first: ListNode = {
      Command: { commands: {} },
      Plugin: { plugins: [] },
      Model: { modelPref: [] },
    };
    path = free(listsOf(preset, kind), word);
    listsOf(preset, kind)[path] = {
      ...((made?.node as ListNode[ListKind] | undefined) ?? first[kind]),
      position,
    };
  } else {
    const section = sectionOf(kind);
    if (!section) return;
    const nodes = preset[section] as Record<string, Role | Doc>;
    const id = free(nodes, made?.id ?? kind.toLowerCase());
    nodes[id] = {
      ...(made?.node ?? { blocks: defaultBlocksFor(kind) }),
      position,
    };
    path = `${section}.${id}`;
  }
  if (role && canDock(s.rules, preset, kind, role)) {
    path =
      dock(
        s,
        path,
        undefined,
        role,
        false,
        { x: position[0], y: position[1] },
        place?.before,
      ) ?? path;
  }
  transition(session, { type: "select", id: path });
  transition(session, { type: "edit" });
}

/** What the editor knows an edge by: its two ends. A role pair holds one edge, so its key is the way it is drawn. */
export const edgeKey = (e: Pick<Edge, "from" | "to">) => `${e.from}→${e.to}`;
export const edgeOf = (preset: Preset, key?: string) =>
  key === undefined ? undefined : preset.edges?.find((e) => edgeKey(e) === key);

/** Canonical directional meaning of `from → to`, used to orient stored edges. */
function directedLink(
  rules: GraphRules | undefined,
  from: Kind,
  to: Kind,
): "enter" | "talk" | "attach" | undefined {
  if (!rules) return undefined;
  if (rules.edges.enter.some(([a, b]) => a === from && b === to))
    return "enter";
  if (
    rules.edges.talk.some(
      ([a, b]) => (a === from && b === to) || (a === to && b === from),
    )
  )
    return "talk";
  const only = (k: Kind) => !!rules.kinds[k]?.stackOnly;
  return rules.kinds[from]?.holds?.includes(to) && !only(to) && !only(from)
    ? "attach"
    : undefined;
}

/** What an undirected edge between these kinds means; undefined when none may be drawn. skill_bake reads the same rules. */
export function link(
  rules: GraphRules | undefined,
  from: Kind,
  to: Kind,
): "enter" | "talk" | "attach" | undefined {
  return directedLink(rules, from, to) ?? directedLink(rules, to, from);
}

/** Orients `(from, to)` into the canonical direction (`host → held` / `entry → role`) when only the reverse matches. */
function orient(
  rules: GraphRules | undefined,
  preset: Preset,
  from: string,
  to: string,
): [string, string, boolean] {
  const a = kindAt(preset, from),
    b = kindAt(preset, to);
  if (a && b && !directedLink(rules, a, b) && directedLink(rules, b, a))
    return [to, from, true];
  return [from, to, false];
}

/** Whether an edge lists its target to read (it enters a role or attaches a document); every other edge communicates. */
export function references(
  rules: GraphRules | undefined,
  preset: Preset,
  e: Pick<Edge, "from" | "to">,
) {
  const a = kindAt(preset, e.from),
    b = kindAt(preset, e.to);
  return !!a && !!b && link(rules, a, b) !== "talk";
}

/** Kinds that only stack on a role: they never take an edge. */
export const stackOnly = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined && !!rules?.kinds[kind]?.stackOnly;
/** Kinds that may stack on a host: carried onto it, never joined by an edge drawn to it. */
export const stackable = (rules: GraphRules | undefined, kind?: Kind) =>
  kind !== undefined &&
  Object.values(rules?.kinds ?? {}).some(
    (k) => k.stack && k.holds?.includes(kind),
  );

/** Whether a node of `kind` may stack on `host`. `moving` is the node itself when it is already placed. */
export function canDock(
  rules: GraphRules | undefined,
  preset: Preset,
  kind: Kind,
  host: string,
  moving?: string,
) {
  const h = at(preset, host);
  if (
    !h ||
    !rules?.kinds[h.kind]?.stack ||
    !rules.kinds[h.kind]?.holds?.includes(kind)
  )
    return false;
  // A role holds one list of each kind.
  return (
    h.kind !== "Role" ||
    !isList(kind) ||
    (h.node.stack ?? []).every(
      (path) => path === moving || kindAt(preset, path) !== kind,
    )
  );
}

/** Whether an undirected edge between `from` and `to` may exist next to the other edges, leaving out `except` (the one being moved). */
export function canConnect(
  rules: GraphRules | undefined,
  preset: Preset,
  from: string,
  to: string,
  except?: Pick<Edge, "from" | "to">,
) {
  const a = kindAt(preset, from),
    b = kindAt(preset, to);
  const meaning = a && b && link(rules, a, b);
  if (!meaning || from === to) return false;
  return !(preset.edges ?? []).some(
    (e) =>
      !(except && e.from === except.from && e.to === except.to) &&
      ((e.from === from && e.to === to) || (e.from === to && e.to === from)),
  );
}

export function choose(s: State, id: string) {
  const g = s.session.gesture;
  if (!at(s.preset, id)) return;
  if (g.type !== "connect")
    return transition(s.session, { type: "select", id });
  if (g.source === id) return transition(s.session, { type: "cancel" });
  const existing = s.preset.edges?.find(
    (e) =>
      (e.from === g.source && e.to === id) ||
      (e.from === id && e.to === g.source),
  );
  if (!existing && !canConnect(s.rules, s.preset, g.source, id))
    return transition(s.session, { type: "cancel" });
  const [from, to] = orient(s.rules, s.preset, g.source, id);
  const edge = existing ?? { from, to };
  if (!existing) s.preset.edges = [...(s.preset.edges ?? []), edge];
  transition(s.session, { type: "edge", id: edgeKey(edge), source: edge.from });
}

/** The entry is the pipeline's one starting point. */
export const deletable = (path: string) => path !== "entry";

/** Deletes `paths` and every place that names them. A role's lists go with it. */
function removeNodes(preset: Preset, paths: string[]) {
  const lists = paths.flatMap((path) =>
    kindAt(preset, path) === "Role"
      ? children(preset, path).filter((p) => isList(kindAt(preset, p)))
      : [],
  );
  const gone = new Set([...paths, ...lists]);
  for (const path of gone) {
    const kind = kindAt(preset, path);
    if (isList(kind)) {
      delete listsOf(preset, kind)[path];
      continue;
    }
    const [among, id] = named(preset, path) ?? [];
    if (among && id !== undefined) delete among[id];
  }
  for (const host of [
    preset.entry,
    ...Object.values(preset.roles),
    ...Object.values(preset.skills),
  ])
    removeWhere(host.stack, (path) => gone.has(path));
  preset.edges = preset.edges?.filter(
    (e) => !gone.has(e.from) && !gone.has(e.to),
  );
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

/** Carries the card at `path` from host `from` (none when it stands alone) onto host `to`, before `before`, or onto the canvas
 * at `point`. Carrying moves the node; copying (`copy`) duplicates its data into a brand-new independent node (no sync with the
 * original), stacked on `to` when dropped on a host or placed standalone on the canvas otherwise. Answers where the card ended up,
 * or undefined. */
export function dock(
  s: State,
  path: string,
  from: string | undefined,
  to: string | undefined,
  copy: boolean,
  point: Point,
  before?: string,
) {
  const { preset, rules } = s;
  const found = at(preset, path);
  if (!found || !deletable(path)) return undefined;
  if (!copy && !stackable(rules, found.kind)) return undefined;
  const position: Position = [Math.round(point.x), Math.round(point.y)];
  if (to && !canDock(rules, preset, found.kind, to, copy ? undefined : path))
    return undefined;
  if (to && from === to && !copy) return reorder(preset, to, path, before);
  const host = (p: string) => stackHolder(preset, p);
  const place = (item: string) =>
    insertStack(
      host(to!)!,
      item,
      before ? children(preset, to!).indexOf(before) : -1,
    );
  if ("list" in found) {
    const lists = listsOf(preset, found.kind);
    if (!copy && !from && !to) {
      found.list.position = position;
      return path;
    }
    // A plain copy: the list may be a live store value, which structuredClone cannot read.
    const list = JSON.parse(JSON.stringify(found.list)) as
      | CommandList
      | PluginList
      | ModelList;
    if (!copy) {
      delete lists[path];
      if (from) removeWhere(host(from)?.stack, (item) => item === path);
    }
    const { word } = LISTS[found.kind];
    const next = free(lists, to ? `${to}.${word}` : word);
    if (to) delete list.position;
    else list.position = position;
    lists[next] = list;
    if (to) place(next);
    return next;
  }
  if (copy) {
    const section = sectionOf(found.kind);
    if (!section || !("node" in found) || !("id" in found)) return undefined;
    const nodes = preset[section] as Record<string, Role | Doc>;
    const id = free(nodes, found.id);
    const clone = JSON.parse(JSON.stringify(found.node)) as Role | Doc;
    delete clone.stack;
    if (to) delete clone.position;
    else clone.position = position;
    nodes[id] = clone;
    const next = `${section}.${id}`;
    if (to) place(next);
    return next;
  }
  if (to && host(to)?.stack?.includes(path)) return undefined;
  const origin = from ? host(from) : undefined;
  removeWhere(origin?.stack, (item) => item === path);
  if (!("node" in found)) return undefined;
  const node = found.node as Doc;
  if (to) {
    place(path);
    // Stacked, it is read through its host: the edges it stood with go.
    delete node.position;
    removeWhere(preset.edges, (e) => e.from === path || e.to === path);
  } else if (!stacked(preset).has(path)) node.position = position;
  return path;
}

function removeWhere<T>(items: T[] | undefined, remove: (item: T) => boolean) {
  if (!items) return;
  for (let i = items.length - 1; i >= 0; i--) {
    if (remove(items[i]!)) items.splice(i, 1);
  }
}

function insertStack(host: Entry | Role | Doc, word: string, index = -1) {
  const stack = host.stack;
  if (!stack) host.stack = [word];
  else stack.splice(index < 0 ? stack.length : index, 0, word);
}

/** Moves a card within its own host's stack, before `before`. */
function reorder(preset: Preset, host: string, path: string, before?: string) {
  const node = stackHolder(preset, host)!;
  const items = children(preset, host);
  const words = node.stack;
  const from = items.indexOf(path);
  if (!words || from < 0) return undefined;
  const anchor = before ? items.indexOf(before) : -1;
  const target =
    anchor < 0 ? words.length - 1 : anchor > from ? anchor - 1 : anchor;
  if (target !== from) {
    const word = words[from]!;
    words.splice(from, 1);
    words.splice(target, 0, word);
  }
  return path;
}

/** Moves one end of an edge to another node. Returns false when the result is not a valid edge. */
export function rewire(
  s: State,
  id: string,
  end: "from" | "to",
  target: string,
  port?: number,
) {
  const { preset, rules } = s;
  const edge = edgeOf(preset, id);
  if (!edge || !at(preset, target)) return false;
  const rawFrom = end === "from" ? target : edge.from;
  const rawTo = end === "to" ? target : edge.to;
  if (!canConnect(rules, preset, rawFrom, rawTo, edge)) return false;
  const [from, to, flipped] = orient(rules, preset, rawFrom, rawTo);
  const talk =
    link(rules, kindAt(preset, from)!, kindAt(preset, to)!) === "talk";
  const nextSourcePort = end === "from" ? port : edge.sourcePort;
  const nextTargetPort = end === "to" ? port : edge.targetPort;
  edge.from = from;
  edge.to = to;
  if (talk) {
    delete edge.targetPort;
    delete edge.sourcePort;
  } else {
    const sp = flipped ? nextTargetPort : nextSourcePort;
    const tp = flipped ? nextSourcePort : nextTargetPort;
    if (sp === undefined) delete edge.sourcePort;
    else edge.sourcePort = sp;
    if (tp === undefined) delete edge.targetPort;
    else edge.targetPort = tp;
  }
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
