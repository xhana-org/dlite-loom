import { activeHost } from "../../../services/host";
import { defaultBlocksFor, useTemplates } from "./blockTemplates";
import { ROUND_TRIPS } from "./blocks";
import { createSignal, createStore, snapshot } from "solid-js";
import {
  addNode,
  at,
  choose,
  dock,
  detach,
  edgeKey,
  edgeOf,
  free,
  idProblem,
  isNodeId,
  PLUGINS,
  type ListKind,
  places,
  removeSelected,
  renameId,
  rewire,
  roots,
  toNodeId,
  type At,
  type State,
} from "./graph.ts";
import { transition, type Event, type Point } from "./session.ts";
import type { Doc, Edge, Entry, Kind, Preset, Role, TextBlock, Words } from "../../../services/bake";
import { graphRules, templates, type GraphRules } from "../../../services/bake";
import { createPreset, defaultPreset, loadPreset, savePreset, shippedCommands } from "../../../services/files";
import { deletePreset as removePreset, listPresets } from "../../../services/presets";
import { originalOf, sameSaid, type Said } from "./originals.ts";
import { rewrite, translate } from "./words";
const OPEN_PRESET = "skillBake.preset." + activeHost.id;
const DEFAULT_PRESET = "default";
/** The preset this editor has open (remembered per device); the shipped pipeline's key until another is opened. */
let presetKey = (() => { try { return localStorage.getItem(OPEN_PRESET) || DEFAULT_PRESET; } catch { return DEFAULT_PRESET; } })();
const newKey = () => "p-" + Date.now().toString(36);
function remember(key: string) {
  presetKey = key;
  try { localStorage.setItem(OPEN_PRESET, key); } catch { /* not remembered: this device reopens the bundled key */ }
}
let shipped: Promise<Preset> | undefined;
/** The shipped pipeline, read once. */
function shippedPreset() {
  shipped ??= defaultPreset().then((data) => { setShippedData(() => data); return data; },
    (failure) => { shipped = undefined; throw failure; });
  return shipped;
}
const [shippedData, setShippedData] = createSignal<Preset | undefined>();
let commandsRead: Promise<void> | undefined;
const [appCommands, setAppCommands] = createSignal<Readonly<Record<string, Doc>>>({});
/** The commands the app comes with, read once. */
const readCommands = () => commandsRead ??= shippedCommands().then((all) => { setAppCommands(() => all); }, () => { commandsRead = undefined; });
/** Commands taken off a list in this editor, as they were written: put back, they come back so. */
const taken = new Map<string, Doc>();
const takenFrom = (list: string) => `${presetKey} ${list}.`;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** Whether the editor shows and writes the English translation instead of the text as written. */
const [english, setEnglish] = createSignal(false);
/** Node path currently hovered in the graph or an injected document block item (for cross-highlighting). */
const [hovered, setHovered] = createSignal<{ path: string; source: "graph" | "doc" } | null>(null);
/** Writes a field in the language the editor shows: the text (dropping a stale translation), or its English. */
const put = (w: Words | undefined, value: string) => english() ? translate(w, value) : rewrite(w, value);
let presetRevision:number|undefined;
let publishing = false;
let presetRead = 0;
const emptyPreset = (): Preset => ({ entry: {}, roles: {}, skills: {}, docs: {}, commands: {}, plugins: {}, models: {} });
const [state, update] = createStore({
  preset: emptyPreset(),
  session: { document: "", selected: [], mode: "edit", gesture: { type: "idle" } } as import("./session").Session,
  /** Graph rules from skill_bake; until they arrive nothing docks or connects. */
  rules: undefined as GraphRules | undefined,
  revision: 0,
  generation: 0,
  opening: false,
});
{
  void graphRules().then((rules) => work.useRules(rules), () => {});
  void templates().then(useTemplates, () => {});
}
function set(fn: (s: State) => void) {
  update((s) => {
    fn(s);
    s.revision++;
  });
}
/** A node that holds words and blocks: the entry, a role or a document. */
type Page = Entry | Role | Doc;
function blocksOf(n: Page, kind: Kind): TextBlock[] {
  if (!n.blocks || !n.blocks.length) n.blocks = defaultBlocksFor(kind);
  return n.blocks;
}
/** The document the editor shows: the open one of those the list at the node names, else the node. */
function pageOf(s: { preset: Preset; session: import("./session").Session }): (At & { path: string; inactive?: boolean }) | undefined {
  const { document, page: opened } = s.session;
  const n = at(s.preset, document);
  const under = n?.kind === "Command" ? document : n?.kind === "Plugin" ? PLUGINS : undefined;
  const open = under && opened?.startsWith(under + ".") ? at(s.preset, opened) : undefined;
  if (open) return { ...open, path: opened! };
  if (n?.kind === "Command" && opened?.startsWith(document + ".")) {
    void readCommands();
    const id = opened.slice(document.length + 1);
    const inactiveDoc = taken.get(takenFrom(document) + id) ?? appCommands()[id];
    if (inactiveDoc) return { kind: "CommandDoc", node: inactiveDoc, id, path: opened, inactive: true };
  }
  return n && { ...n, path: document };
}
/** Edits the document the editor shows. */
function write(fn: (n: Page, kind: Kind) => void) {
  set((s) => {
    const page = pageOf(s);
    if (page && "node" in page && !page.inactive) fn(page.node, page.kind);
  });
}
/** Edits node `path`'s settings, leaving out what is unset. */
function setting(path: string, key: string, value: unknown) {
  set((s) => {
    const found = at(s.preset, path);
    if (!found || !("node" in found)) return;
    const settings: Record<string, unknown> = { ...(found.node as Page).settings };
    if (value === undefined || value === "" || value === false || (Array.isArray(value) && !value.length)) delete settings[key];
    else settings[key] = value;
    if (Object.keys(settings).length) (found.node as Page).settings = settings;
    else delete (found.node as Page).settings;
  });
}
/** The list of `kind` that is the document, to edit. */
function listOf<K extends ListKind>(s: State, kind: K) {
  const n = at(s.preset, s.session.document);
  return n?.kind === kind && "list" in n ? (n.list as Extract<At, { kind: K; list: unknown }>["list"]) : undefined;
}

export const work = {
  state,
  opening(value: boolean) {
    update((s) => { s.opening = value; });
  },
  /** The preset as its files hold it. */
  capture(): Preset {
    return snapshot(state.preset);
  },
  load(preset: Preset, selected = "entry") {
    update((s) => {
      s.preset = { ...emptyPreset(), ...preset };
      transition(s.session, { type: "select", id: selected });
      transition(s.session, { type: "edit" });
      s.revision = 0;
      s.generation++;
    });
  },
  /** The node open in the editor, by its path. */
  get node() {
    const n = at(state.preset, state.session.document);
    return n && { ...n, path: state.session.document };
  },
  /** The document the editor shows: the open one of a list's, else the node itself. */
  get page() {
    return pageOf(state);
  },
  get edge() {
    return edgeOf(state.preset, state.session.edge);
  },
  send(e: Event) {
    update((s) => {
      const gesture = s.session.gesture;
      const at = places(s.preset);
      if (e.type === "end" && gesture.type === "move" && Object.entries(gesture.origins).some(([id, p]) =>
        p.x !== at.get(id)?.x || p.y !== at.get(id)?.y)) s.revision++;
      transition(s.session, e, at);
    });
  },
  /** Adds a node. A command list starts with every command the app comes with. */
  async add(kind: Kind, place?: { point?: Point; host?: string; before?: string }) {
    if (kind === "Command") await readCommands();
    set((s) => { addNode(s, kind, kind === "Command" ? { id: "", node: { commands: plain(appCommands()) } } : undefined, place); });
  },
  pick(id: string, point?: Point, additive = false) {
    update((s) => {
      const edges = s.preset.edges?.length;
      if (additive) return transition(s.session, { type: "toggle", id });
      if (s.session.selected.length > 1 && s.session.selected.includes(id)) s.session.document = id;
      else {
        choose(s, id);
        if (edges !== s.preset.edges?.length) s.revision++;
      }
      if (point) transition(s.session, { type: "start", id, point }, places(s.preset));
    });
  },
  area(ids: string[]) {
    update((s) => { transition(s.session, { type: "area", ids }); });
  },
  selectAll() {
    work.area(roots(state.preset));
  },
  /** Ports are only kept for edges that do not join a pair; undefined leaves a port unchanged. */
  connect(source: string, target: string, targetPort?: number, sourcePort?: number) {
    update((s) => {
      if (source === target || !at(s.preset, source)) return;
      transition(s.session, { type: "select", id: source });
      transition(s.session, { type: "connect" });
      const before = s.preset.edges?.length;
      choose(s, target);
      const edge = edgeOf(s.preset, s.session.edge);
      let changed = before !== s.preset.edges?.length;
      const pair = at(s.preset, source)?.kind === "Role" && at(s.preset, target)?.kind === "Role";
      if (edge && !pair) {
        const direct = edge.from === source && edge.to === target;
        const flipped = edge.from === target && edge.to === source;
        if (direct || flipped) {
          const sp = flipped ? targetPort : sourcePort;
          const tp = flipped ? sourcePort : targetPort;
          if (tp !== undefined && edge.targetPort !== tp) { edge.targetPort = tp; changed = true; }
          if (sp !== undefined && edge.sourcePort !== sp) { edge.sourcePort = sp; changed = true; }
        }
      }
      if (changed) s.revision++;
    });
  },
  rewire(id: string, end: "from" | "to", target: string, port?: number) {
    let done = false;
    update((s) => {
      done = rewire(s, id, end, target, port);
      if (done) s.revision++;
    });
    return done;
  },
  detach(id: string) {
    set((s) => { detach(s, id); });
  },
  selectEdge(e: Edge) {
    work.send({ type: "edge", id: edgeKey(e), source: e.from });
  },
  remove() {
    set((s) => { removeSelected(s); });
  },
  /** Adds dropped external document files as `Docs` nodes storing only their project-relative or absolute paths. */
  addDocs(paths: string[], root?: string | null) {
    if (!paths.length || state.opening) return;
    const norm = (p: string) => p.replace(/\\/g, "/");
    const base = root ? norm(root).replace(/\/+$/, "") : "";
    const toStored = (raw: string) => {
      const p = norm(raw);
      if (base && p.length > base.length && p.slice(0, base.length).toLowerCase() === base.toLowerCase() && p[base.length] === "/") {
        return p.slice(base.length + 1);
      }
      return raw;
    };
    set((s) => {
      for (const raw of paths) {
        const stored = toStored(raw);
        const file = toNodeId((stored.split(/[\\/]/).pop() ?? stored).replace(/\.[^.]+$/, ""));
        const id = free(s.preset.docs, isNodeId(file) ? file : "docs");
        s.preset.docs[id] = { position: [28, 20], path: stored };
        transition(s.session, { type: "select", id: `docs.${id}` });
      }
    });
  },
  /** Sets the external file path of the open `Docs` node. */
  setDocPath(path: string) {
    write((n, kind) => {
      if (kind !== "Docs") return;
      const trimmed = path.trim();
      if (trimmed) (n as Doc).path = trimmed;
      else delete (n as Doc).path;
    });
  },
  useRules(rules: GraphRules) {
    update((s) => { s.rules = rules; });
  },
  /** Adds a block; it starts untitled. */
  addBlock() {
    write((n, kind) => { blocksOf(n, kind).push({}); });
  },
  /** Edits the block at `index`, in the language the editor shows. */
  updateBlock(index: number, patch: Partial<{ title: string; body: string }>) {
    write((n, kind) => {
      const block = blocksOf(n, kind)[index];
      if (!block) return;
      if (patch.title !== undefined) block.title = put(block.title, patch.title);
      if (patch.body !== undefined) block.body = put(block.body, patch.body);
    });
  },
  /** What the document shown says in the shipped pipeline, when it is there and the document differs from it. */
  original(): Said | undefined {
    void shippedPreset().catch(() => {});
    void readCommands();
    const [page, shipped] = [pageOf(state), shippedData()];
    if (!page || !("node" in page) || !shipped) return undefined;
    const said = originalOf(shipped, appCommands(), page.path);
    return said && !sameSaid(page.node as Said, said) ? said : undefined;
  },
  /** Puts the words of the document shown back as the shipped pipeline has them. How it is set, stacked and joined stays. */
  resetPage() {
    const said = work.original();
    if (!said) return;
    const { description, blocks } = plain({ description: said.description, blocks: said.blocks });
    write((n, kind) => {
      n.blocks = blocks ?? [];
      if (kind === "Entry") return;
      if (description) (n as Role | Doc).description = description;
      else delete (n as Role | Doc).description;
    });
  },
  /** Removes the block at `index`. */
  removeBlock(index: number) {
    write((n, kind) => { n.blocks = blocksOf(n, kind).filter((_, i) => i !== index); });
  },
  moveBlock(fromIndex: number, toIndex: number) {
    write((n, kind) => {
      const blocks = blocksOf(n, kind);
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= blocks.length || toIndex >= blocks.length || fromIndex === toIndex) return;
      const [moved] = blocks.splice(fromIndex, 1);
      blocks.splice(toIndex, 0, moved!);
    });
  },
  async loadUserPreset(accept:()=>boolean, version?:number) {
    if (publishing || state.opening || (version !== undefined && version === presetRevision)) return false;
    const ticket = ++presetRead;
    const generation = state.generation;
    // The preset this device had open may be gone since: the one every workspace falls back to opens then.
    if (presetRevision === undefined) {
      const all = await listPresets();
      if (ticket !== presetRead || publishing || state.opening || generation !== state.generation) return false;
      if (!all.presets.some((l) => l.key === presetKey)) remember(all.default);
    }
    const [revision, data] = await loadPreset(presetKey);
    if (ticket !== presetRead || publishing || state.opening || generation !== state.generation || revision === presetRevision) return false;
    if (!accept()) throw "STALE";
    presetRevision = revision;
    work.load(data);
    return true;
  },
  shippedPreset,
  presetKey: () => {
    // Opening a project commits its preset key with the new workspace generation.
    work.state.generation;
    return presetKey;
  },
  /** Keeps `data` as a new preset under a key of its own, and answers that. */
  async createPreset(data: Preset) {
    const key = newKey();
    publishing = true;
    presetRead++;
    try {
      presetRevision = await createPreset(key, data);
      return key;
    } finally {
      publishing = false;
    }
  },
  /** Deletes a user-created preset on the host and tracks the resulting revision. */
  async deletePreset(key: string) {
    publishing = true;
    presetRead++;
    try {
      presetRevision = await removePreset(key);
    } finally {
      publishing = false;
    }
  },
  /** Opens preset `key`, stored on the host, to look at or edit; no workspace follows it for that. The one open stays when
   * it cannot be read. */
  async openPreset(key: string) {
    const [revision, data] = await loadPreset(key);
    presetRead++;
    presetRevision = revision;
    remember(key);
    work.load(data);
  },
  /** Names the open preset. */
  rename(name: string) {
    const next = name.trim();
    if (next && next !== state.preset.name) set((s) => { s.preset.name = next; });
  },
  /** Sets the short description of the open preset, stored in `.loom`. */
  describePreset(description: string) {
    const next = description;
    if (next === (state.preset.description ?? "")) return;
    set((s) => {
      if (next.trim()) s.preset.description = next;
      else delete s.preset.description;
    });
  },
  /** Stores the preset; resolves the nodes that reach agents untranslated. */
  async saveUserPreset() {
    if (presetRevision === undefined || publishing) throw "BUSY";
    publishing = true;
    presetRead++;
    try {
      const [revision, untranslated] = await savePreset(presetKey, work.capture(), presetRevision);
      presetRevision = revision;
      return untranslated;
    }
    finally { publishing = false; }
  },
  /** Writes the description of the document shown; the entry has none, as nothing above it reads it. */
  describe(description: string) {
    write((n, kind) => {
      if (kind !== "Entry") (n as Role | Doc).description = put((n as Role | Doc).description, description);
    });
  },
  /** Why `text` cannot rename node `path`, or `undefined` when it can. */
  idProblem(path: string, text: string) {
    return idProblem(state.preset, path, text);
  },
  /** Renames node `path`, and every place that names it; false when the name breaks the rule or is taken. */
  renameId(path: string, text: string) {
    let done = false;
    set((s) => { done = renameId(s, path, text); });
    return done;
  },
  /** Whether the editor shows and writes the English translation. */
  get english() {
    return english();
  },
  showEnglish(on: boolean) {
    setEnglish(on);
  },
  /** Opens one of the documents a list holds in the editor, by its path. */
  openDoc(path: string) {
    update((s) => { transition(s.session, { type: "page", id: path }); });
  },
  /** Adds a command to the list that is the document, and opens it. */
  addDoc() {
    set((s) => {
      const list = listOf(s, "Command");
      if (!list) return;
      const id = free(list.commands, "command-doc");
      list.commands[id] = { blocks: defaultBlocksFor("CommandDoc") };
      transition(s.session, { type: "page", id: `${s.session.document}.${id}` });
    });
  },
  /** The commands the list that is the document may hold: those the app comes with, then its own. */
  commandIds(): string[] {
    void readCommands();
    const own = Object.keys(listOf(state, "Command")?.commands ?? {});
    const list = takenFrom(state.session.document);
    const off = [...taken.keys()].filter((key) => key.startsWith(list)).map((key) => key.slice(list.length));
    return [...new Set([...Object.keys(appCommands()), ...own, ...off])];
  },
  /** Whether the app comes with command `id`. */
  shippedCommand: (id: string) => Object.hasOwn(appCommands(), id),
  /** Puts command `id` on the list that is the document, as it was there last or as the app words it, or takes it off. */
  check(id: string, on: boolean) {
    const ids = work.commandIds();
    set((s) => {
      const list = listOf(s, "Command");
      if (!list || Object.hasOwn(list.commands, id) === on) return;
      if (!on && list.all && work.shippedCommand(id)) return;
      const key = takenFrom(s.session.document) + id;
      if (!on) {
        taken.set(key, plain(list.commands[id]!));
        delete list.commands[id];
        return;
      }
      const doc = taken.get(key) ?? appCommands()[id];
      if (!doc) return;
      const entries = Object.entries(list.commands);
      const after = entries.findIndex(([held]) => ids.indexOf(held) > ids.indexOf(id));
      entries.splice(after < 0 ? entries.length : after, 0, [id, plain(doc)]);
      list.commands = Object.fromEntries(entries);
    });
  },
  /** Includes every shipped command permanently on the list, or returns to per-command selection. */
  allCommands(on: boolean) {
    const shipped = appCommands();
    set((s) => {
      const list = listOf(s, "Command");
      if (!list || !!list.all === on) return;
      if (!on) {
        delete list.all;
        return;
      }
      list.all = true;
      const merged: Record<string, Doc> = {};
      for (const [id, doc] of Object.entries(shipped)) {
        const existing = list.commands[id];
        if (existing) {
          merged[id] = existing;
        } else {
          const copy = plain(doc);
          delete copy.inline;
          merged[id] = copy;
        }
      }
      for (const [id, doc] of Object.entries(list.commands)) {
        if (!Object.hasOwn(merged, id)) merged[id] = doc;
      }
      list.commands = merged;
    });
  },
  /** Deletes a command of the user's own from the list that is the document. */
  removeDoc(id: string) {
    work.check(id, false);
    taken.delete(takenFrom(state.session.document) + id);
  },
  /** Whether a command's document comes with the role's own, on the list that is the document. */
  inlineCommand(id: string, on: boolean) {
    set((s) => {
      const doc = listOf(s, "Command")?.commands[id];
      if (!doc) return;
      if (on) doc.inline = true;
      else delete doc.inline;
    });
  },
  /** Puts a plugin on the list that is the document, or takes it off. */
  togglePlugin(name: string, on: boolean) {
    set((s) => {
      const list = listOf(s, "Plugin");
      if (!list || list.plugins.includes(name) === on) return;
      list.plugins = on ? [...list.plugins, name] : list.plugins.filter((held) => held !== name);
    });
  },
  /** Checks a model by its key, after those checked before it, or unchecks it. */
  toggleModel(key: string) {
    set((s) => {
      const prefs = listOf(s, "Model")?.modelPref;
      if (!prefs) return;
      const at = prefs.findIndex((item) => item.key === key);
      if (at < 0) prefs.push({ key });
      else prefs.splice(at, 1);
    });
  },
  /** Sets the usage note for model `key` on the open model node. */
  noteModel(key: string, note: string) {
    set((s) => {
      const item = listOf(s, "Model")?.modelPref.find((pref) => pref.key === key);
      if (!item) return;
      if (note.trim()) item.note = note;
      else delete item.note;
    });
  },
  dock(path: string, from: string | undefined, to: string | undefined, copy: boolean, point: Point, before?: string) {
    let done: string | undefined;
    update((s) => {
      done = dock(s, path, from, to, copy, point, before);
      if (!done) return;
      transition(s.session, { type: "select", id: done });
      s.revision++;
    });
    return done !== undefined;
  },
  /** Sets the turnarounds worker seats get on a role-to-role edge, or of one role among themselves. */
  roundTrips(target: { edge: string } | { node: string }, turns: number) {
    if ("node" in target) return setting(target.node, "peerRoundTrips", turns === ROUND_TRIPS ? undefined : turns);
    set((s) => {
      const edge = edgeOf(s.preset, target.edge);
      if (!edge) return;
      if (turns === ROUND_TRIPS) delete edge.roundTrips;
      else edge.roundTrips = turns;
    });
  },
  /** Sets one of node `path`'s settings; an empty value unsets it. */
  setting,
  /** The setting `key` of node `path`, when it is set. */
  settingOf(path: string, key: string): unknown {
    const found = at(state.preset, path);
    return found && "node" in found ? (found.node.settings as Record<string, unknown> | undefined)?.[key] : undefined;
  },
  get hovered() { return hovered(); },
  hover(path: string | null, source: "graph" | "doc" = "graph") {
    setHovered(() => (path ? { path, source } : null));
  },
};
