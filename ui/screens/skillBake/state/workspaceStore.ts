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
  freeId,
  idProblem,
  isNodeId,
  PLUGINS,
  type OwnKind,
  newDoc,
  places,
  removeDoc,
  removeSelected,
  renameId,
  rewire,
  showSystem,
  withoutSystem,
  roots,
  toNodeId,
  type At,
  type State,
} from "./graph.ts";
import { transition, type Event, type Point } from "./session.ts";
import type { Block, Doc, Edge, Entry, Kind, Preset, Role, TextBlock, Words } from "../../../services/bake";
import { graphRules, isAuto, isText, sameBlock, extensionBuilder, templates, type GraphRules } from "../../../services/bake";
import { createPreset, defaultPreset, finishPreset, fixedDocs, loadPreset, savePreset, type Positions } from "../../../services/files";
import { isSystemNode, keepSystemShown, systemShown } from "../../../shared/state/systemNodes.ts";
import { listPresets } from "../../../services/presets";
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
let fixedRead: Promise<void> | undefined;
const [fixedIds, setFixedIds] = createSignal<readonly string[]>([]);
/** The shipped command documents, read once. */
function readFixed() {
  fixedRead ??= fixedDocs().then((ids) => { setFixedIds(ids); }, () => { fixedRead = undefined; });
}
/** Whether the editor shows and writes the English translation instead of the text as written. */
const [english, setEnglish] = createSignal(false);
/** Node path currently hovered in the graph or an injected document block item (for cross-highlighting). */
const [hovered, setHovered] = createSignal<{ path: string; source: "graph" | "doc" } | null>(null);
/** Writes a field in the language the editor shows: the text (dropping a stale translation), or its English. */
const put = (w: Words | undefined, value: string) => english() ? translate(w, value) : rewrite(w, value);
let presetRevision:number|undefined;
let publishing = false;
let presetRead = 0;
/** The app's own preset, once asked for, and whether its nodes are shown, as last set. */
let system: Preset | undefined;
let showing = systemShown();
const emptyPreset = (): Preset => ({ entry: {}, roles: {}, skills: {}, commands: {}, docs: {} });
const [state, update] = createStore({
  preset: emptyPreset(),
  session: { document: "", selected: [], mode: "edit", gesture: { type: "idle" } } as import("./session").Session,
  /** Graph rules from skill_bake; until they arrive nothing docks or connects. */
  rules: undefined as GraphRules | undefined,
  revision: 0,
  generation: 0,
  layoutRevision: 0,
  opening: false,
  /** The preset has edits the user has not finished: no agent reads them. */
  edited: false,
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
function blocksOf(n: Page, kind: Kind): Block[] {
  if (!n.blocks || !n.blocks.length) n.blocks = defaultBlocksFor(kind);
  return n.blocks;
}
/** The section whose documents open from a node of this kind: a command list's, a role's plugins. */
const PAGES: Partial<Record<Kind, string>> = { Command: "commands", Role: PLUGINS };
/** The document the editor shows: the open one of those listed at the node, else the node. */
function pageOf(s: { preset: Preset; session: import("./session").Session }): (At & { path: string }) | undefined {
  const n = at(s.preset, s.session.document);
  const open = n && PAGES[n.kind] && s.session.page?.startsWith(PAGES[n.kind] + ".") ? s.session.page : undefined;
  const page = open ? at(s.preset, open) : n;
  return page && { ...page, path: open ?? s.session.document };
}
/** Edits the document the editor shows. */
function write(fn: (n: Page, kind: Kind) => void) {
  set((s) => {
    const page = pageOf(s);
    if (page && "node" in page && !isSystemNode(page.path)) fn(page.node, page.kind);
  });
}
/** Edits node `path`'s settings, leaving out what is unset. */
function setting(path: string, key: string, value: unknown) {
  set((s) => {
    const found = at(s.preset, path);
    if (!found || !("node" in found) || isSystemNode(path)) return;
    const settings: Record<string, unknown> = { ...(found.node as Page).settings };
    if (value === undefined || value === "" || value === false || (Array.isArray(value) && !value.length)) delete settings[key];
    else settings[key] = value;
    if (Object.keys(settings).length) (found.node as Page).settings = settings;
    else delete (found.node as Page).settings;
  });
}
/** The list of `kind` that is the document. */
function listOf<K extends OwnKind>(s: State, kind: K) {
  const n = at(s.preset, s.session.document);
  return n?.kind === kind ? (n as Extract<At, { kind: K }>) : undefined;
}

export const work = {
  state,
  /** Shows the app's own nodes in the graph, or hides them. They work either way. */
  async showSystem(on: boolean) {
    showing = on;
    keepSystemShown(on);
    if (on) system ??= await extensionBuilder();
    update((s) => {
      s.preset = withoutSystem(snapshot(s.preset));
      if (system && showing) showSystem(s.preset, system);
      if (!at(s.preset, s.session.document) || s.session.selected.some((p) => !at(s.preset, p))) transition(s.session, { type: "select", id: "entry" });
    });
  },
  opening(value: boolean) {
    update((s) => { s.opening = value; });
  },
  /** Where each standing card is, by path. */
  positions(): Positions {
    const preset = snapshot(state.preset);
    const at = places(preset);
    return Object.fromEntries(roots(preset).map((path) => { const p = at.get(path)!; return [path, [p.x, p.y]]; }));
  },
  restorePositions(positions: Positions) {
    update((s) => {
      const at = places(s.preset);
      for (const [path, [x, y]] of Object.entries(positions)) at.set(path, { x, y });
    });
  },
  /** The preset as its `.toml` file holds it. */
  capture(): Preset {
    return withoutSystem(snapshot(state.preset));
  },
  load(preset: Preset, selected = "entry") {
    update((s) => {
      s.preset = { ...emptyPreset(), ...preset };
      if (system && showing) showSystem(s.preset, system);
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
  /** The document the editor shows: the open command document while a command list is the document, else the node itself. */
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
        p.x !== at.get(id)?.x || p.y !== at.get(id)?.y)) s.layoutRevision++;
      transition(s.session, e, at);
    });
  },
  add(kind: Kind) {
    set((s) => { addNode(s, kind); });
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
      if (edge && !pair && edge.from === source && edge.to === target) {
        if (targetPort !== undefined && edge.targetPort !== targetPort) { edge.targetPort = targetPort; changed = true; }
        if (sourcePort !== undefined && edge.sourcePort !== sourcePort) { edge.sourcePort = sourcePort; changed = true; }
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
  async importDocuments(files: [string, string][]) {
    if (!files.length || state.opening) return;
    set((s) => {
      for (const [name, text] of files) {
        // A file named as an id names its skill; any other name leaves the kind's.
        const file = toNodeId((name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]+$/, ""));
        const id = freeId(s.preset, "skills", isNodeId(file) ? file : "skill");
        const blocks = defaultBlocksFor("Skill");
        const first = blocks.find(isText) as TextBlock | undefined;
        if (first) first.body = { text };
        s.preset.skills[id] = { position: [28, 20], blocks };
        transition(s.session, { type: "select", id: `skills.${id}` });
      }
    });
  },
  useRules(rules: GraphRules) {
    update((s) => { s.rules = rules; });
  },
  /** Adds a text block before the auto blocks; it starts untitled. */
  addBlock() {
    write((n, kind) => {
      const blocks = blocksOf(n, kind);
      const insertAt = blocks.findIndex(isAuto);
      blocks.splice(insertAt < 0 ? blocks.length : insertAt, 0, {});
    });
  },
  /** Edits the block at `index`, in the language the editor shows: its title, and a text block's body or an auto
   * block's lead-in. */
  updateBlock(index: number, patch: Partial<{ title: string; body: string; description: string }>) {
    write((n, kind) => {
      const block = blocksOf(n, kind)[index];
      if (!block || !(isAuto(block) || isText(block))) return;
      if (patch.title !== undefined) block.title = put(block.title, patch.title);
      if (isAuto(block)) {
        if (patch.description !== undefined) block.description = put(block.description, patch.description);
        return;
      }
      if (patch.body !== undefined) block.body = put(block.body, patch.body);
    });
  },
  /** Puts an auto block's lead-in back as the shipped pipeline has it, its English included. */
  resetGuide(index: number) {
    const page = pageOf(state);
    write((n, kind) => {
      const block = blocksOf(n, kind)[index];
      if (!block || !isAuto(block) || !page) return;
      const shipped = work.shippedBlock(page.path, block, kind);
      block.description = shipped && isAuto(shipped) ? shipped.description : undefined;
    });
  },
  /** Removes the block at `index`; auto blocks stay. */
  removeBlock(index: number) {
    write((n, kind) => {
      const blocks = blocksOf(n, kind);
      const target = blocks[index];
      if (!target || isAuto(target)) return;
      n.blocks = blocks.filter((_, i) => i !== index);
    });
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
    if (publishing || (version !== undefined && version === presetRevision)) return false;
    const ticket = ++presetRead;
    // The preset this device had open may be gone since: the one every workspace falls back to opens then.
    if (presetRevision === undefined) {
      const all = await listPresets();
      if (ticket !== presetRead || publishing) return false;
      if (!all.presets.some((l) => l.key === presetKey)) remember(all.default);
    }
    // Without the system preset the user's still opens.
    const [[revision, data, edited], own] = await Promise.all([loadPreset(presetKey), system ?? (showing ? extensionBuilder().catch(() => undefined) : undefined)]);
    system ??= own;
    if (ticket !== presetRead || publishing || revision === presetRevision) return false;
    if (!accept()) throw "STALE";
    presetRevision = revision;
    work.load(data);
    update((s) => { s.edited = edited; });
    return true;
  },
  shippedPreset,
  /** `block` as the shipped pipeline has it at `path` (the one with the same slot), else as the kind's default layout. */
  shippedBlock(path: string, block: Block, kind: Kind): Block | undefined {
    void shippedPreset().catch(() => {});
    const preset = shippedData();
    const page = preset && at(preset, path);
    const shipped = page && "node" in page ? page.node.blocks?.find((b) => sameBlock(b, block)) : undefined;
    return shipped ? structuredClone(shipped) : defaultBlocksFor(kind).find((b) => sameBlock(b, block));
  },
  presetKey: () => {
    // Opening a project commits its preset key with the new workspace generation.
    work.state.generation;
    return presetKey;
  },
  /** Keeps `data` as a new preset under a key of its own, and answers that. */
  async createPreset(data: Preset) {
    const key = newKey();
    await createPreset(key, data);
    return key;
  },
  /** Opens preset `key`, stored on the host, to look at or edit; no workspace follows it for that. The one open stays when
   * it cannot be read. */
  async openPreset(key: string) {
    const [revision, data, edited] = await loadPreset(key);
    presetRead++;
    presetRevision = revision;
    remember(key);
    work.load(data);
    update((s) => { s.edited = edited; });
  },
  /** Names the open preset. */
  rename(name: string) {
    const next = name.trim();
    if (next && next !== state.preset.name) set((s) => { s.preset.name = next; });
  },
  /** Finishes the edits kept so far, as this preset or as a new one called `name`, whose key it answers. */
  async finish(name?: string) {
    if (presetRevision === undefined || publishing) throw "BUSY";
    const as = name === undefined ? null : { key: newKey(), name };
    presetRevision = await finishPreset(presetKey, presetRevision, as);
    update((s) => { s.edited = false; });
    return as?.key;
  },
  /** Keeps the edits; resolves the nodes that would reach agents untranslated, or null when they cannot be finished. */
  async saveUserPreset() {
    if (presetRevision === undefined || publishing) throw "BUSY";
    publishing = true;
    presetRead++;
    try {
      const [revision, served, edited] = await savePreset(presetKey, work.capture(), presetRevision);
      presetRevision = revision;
      update((s) => { s.edited = edited; });
      return served;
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
  /** Opens one of the documents a list names in the editor, by its path. */
  openDoc(path: string) {
    update((s) => { transition(s.session, { type: "page", id: path }); });
  },
  /** Adds a command document, read by the command list that is the document, and opens it. */
  addDoc() {
    set((s) => {
      const id = newDoc(s.preset);
      const found = listOf(s, "Command");
      if (found) found.holder.commands = [...found.list, id];
      transition(s.session, { type: "page", id: `commands.${id}` });
    });
  },
  /** Whether command document `id` ships with the app: those stay, so only a user's own can go. */
  fixed(id: string) {
    readFixed();
    return fixedIds().includes(id);
  },
  /** Deletes a user's own command document, and every list's reading of it. */
  removeDoc(id: string) {
    set((s) => { if (!work.fixed(id)) removeDoc(s.preset, id); });
  },
  /** Checks or unchecks command document `id` on the list that is the document. It follows the documents' order, so
   * every list names them the same way. */
  check(id: string, on: boolean) {
    set((s) => {
      const found = listOf(s, "Command");
      if (!found || found.list.includes(id) === on) return;
      const picks = [...found.list];
      found.holder.commands = Object.keys(s.preset.commands).filter((d) => d === id ? on : picks.includes(d));
      if (!on && found.holder.inlineCommands) found.holder.inlineCommands = found.holder.inlineCommands.filter((d) => d !== id);
    });
  },
  inlineCommand(id: string, on: boolean) {
    set((s) => {
      const found = listOf(s, "Command");
      if (!found?.list.includes(id)) return;
      const selected = found.holder.inlineCommands ?? [];
      found.holder.inlineCommands = found.list.filter((d) => d === id ? on : selected.includes(d));
    });
  },
  /** Checks a model by its key, after those checked before it, or unchecks it. */
  toggleModel(key: string) {
    set((s) => {
      const prefs = listOf(s, "Model")?.list;
      if (!prefs) return;
      const at = prefs.indexOf(key);
      if (at < 0) prefs.push(key);
      else prefs.splice(at, 1);
    });
  },
  dock(path: string, from: string | undefined, to: string | undefined, copy: boolean, point: Point, before?: string) {
    let done: string | undefined;
    update((s) => {
      done = dock(s, path, from, to, copy, point, before);
      if (!done) return;
      transition(s.session, { type: "select", id: done });
      // A card standing alone that only moved changes the layout, not the preset's meaning.
      if (!from && !to && !copy && done === path) s.layoutRevision++;
      else s.revision++;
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
