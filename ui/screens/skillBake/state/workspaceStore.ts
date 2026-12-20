import { defaultBlocksFor, useTemplates } from "./blockTemplates";
import { ROUND_TRIPS } from "./blocks";
import { createSignal, createStore, snapshot } from "solid-js";
import {
  addNode,
  at,
  canDock,
  choose,
  COMMANDS,
  dock,
  detach,
  edgeKey,
  edgeOf,
  freeId,
  idProblem,
  isNodeId,
  MODELS,
  newDoc,
  places,
  removeDoc,
  removeSelected,
  renameId,
  rewire,
  roots,
  toNodeId,
  type At,
  type State,
} from "./graph.ts";
import { transition, type Event, type Point } from "./session.ts";
import type { ActionBlock, Block, Doc, Edge, Entry, Kind, Loom, PathBlock, Role, TextBlock, Words } from "../../../services/bake";
import type { External } from "../../../services/external";
import { graphRules, isAuto, isText, sameBlock, templates, type GraphRules } from "../../../services/bake";
import { defaultPreset, fixedDocs, loadPreset, savePreset, type Positions } from "../../../services/files";
import { rewrite, translate } from "./words";
const OPEN_PRESET = "skillBake.preset";
const DEFAULT_PRESET = "default";
/** The preset this editor has open (remembered per device); the shipped pipeline's key until another is opened. */
let presetKey = (() => { try { return localStorage.getItem(OPEN_PRESET) || DEFAULT_PRESET; } catch { return DEFAULT_PRESET; } })();
let shipped: Promise<Loom> | undefined;
/** The shipped pipeline, read once. */
function shippedPreset() {
  shipped ??= defaultPreset().then((data) => { setShippedLoom(() => data); return data; },
    (failure) => { shipped = undefined; throw failure; });
  return shipped;
}
const [shippedLoom, setShippedLoom] = createSignal<Loom | undefined>();
let fixedRead: Promise<void> | undefined;
const [fixedIds, setFixedIds] = createSignal<readonly string[]>([]);
/** The shipped command documents, read once. */
function readFixed() {
  fixedRead ??= fixedDocs().then((ids) => { setFixedIds(ids); }, () => { fixedRead = undefined; });
}
/** Whether the editor shows and writes the English translation instead of the text as written. */
const [english, setEnglish] = createSignal(false);
/** Writes a field in the language the editor shows: the text (dropping a stale translation), or its English. */
const put = (w: Words | undefined, value: string) => english() ? translate(w, value) : rewrite(w, value);
let presetRevision:number|undefined;
let publishing = false;
let presetRead = 0;
const emptyLoom = (): Loom => ({ entry: {}, roles: {}, skills: {}, commands: {}, docs: {}, scripts: {} });
const [state, update] = createStore({
  loom: emptyLoom(),
  session: { document: "", selected: [], mode: "edit", gesture: { type: "idle" } } as import("./session").Session,
  /** Graph rules from skill_bake; until they arrive nothing docks or connects. */
  rules: undefined as GraphRules | undefined,
  revision: 0,
  generation: 0,
  layoutRevision: 0,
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
function blocksOf(n: Page, kind: Kind): Block[] {
  if (!n.blocks || !n.blocks.length) n.blocks = defaultBlocksFor(kind);
  return n.blocks;
}
/** The document the editor shows: the open command document while a command list is the document, else the node. */
function pageOf(s: { loom: Loom; session: import("./session").Session }): (At & { path: string }) | undefined {
  const n = at(s.loom, s.session.document);
  const page = n?.kind === "Command" && s.session.page ? at(s.loom, s.session.page) : n;
  const path = page === n ? s.session.document : s.session.page!;
  return page && { ...page, path };
}
/** Edits the document the editor shows. */
function write(fn: (n: Page, kind: Kind) => void) {
  set((s) => {
    const page = pageOf(s);
    if (page && page.kind !== "Command" && page.kind !== "Model") fn(page.node, page.kind);
  });
}
/** Edits node `path`'s settings, leaving out what is unset. */
function setting(path: string, key: string, value: unknown) {
  set((s) => {
    const found = at(s.loom, path);
    if (!found || found.kind === "Command" || found.kind === "Model") return;
    const settings: Record<string, unknown> = { ...(found.node as Page).settings };
    if (value === undefined || value === "" || value === false || (Array.isArray(value) && !value.length)) delete settings[key];
    else settings[key] = value;
    if (Object.keys(settings).length) (found.node as Page).settings = settings;
    else delete (found.node as Page).settings;
  });
}
/** The command list or model preferences that is the document. */
function listOf(s: State, kind: "Command" | "Model") {
  const n = at(s.loom, s.session.document);
  return n?.kind === kind ? (n.node as Role) : undefined;
}

export const work = {
  state,
  opening(value: boolean) {
    update((s) => { s.opening = value; });
  },
  /** Where each standing card is, by path. */
  positions(): Positions {
    const loom = snapshot(state.loom);
    const at = places(loom);
    return Object.fromEntries(roots(loom).map((path) => { const p = at.get(path)!; return [path, [p.x, p.y]]; }));
  },
  restorePositions(positions: Positions) {
    update((s) => {
      const at = places(s.loom);
      for (const [path, [x, y]] of Object.entries(positions)) at.set(path, { x, y });
    });
  },
  /** The loom as its `.loom` file holds it. */
  capture(): Loom {
    return snapshot(state.loom);
  },
  load(loom: Loom, selected = "entry") {
    update((s) => {
      s.loom = { ...emptyLoom(), ...loom };
      transition(s.session, { type: "select", id: selected });
      transition(s.session, { type: "edit" });
      s.revision = 0;
      s.generation++;
    });
  },
  /** The node open in the editor, by its path. */
  get node() {
    const n = at(state.loom, state.session.document);
    return n && { ...n, path: state.session.document };
  },
  /** The document the editor shows: the open command document while a command list is the document, else the node itself. */
  get page() {
    return pageOf(state);
  },
  get edge() {
    return edgeOf(state.loom, state.session.edge);
  },
  send(e: Event) {
    update((s) => {
      const gesture = s.session.gesture;
      const at = places(s.loom);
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
      const edges = s.loom.edges?.length;
      if (additive) return transition(s.session, { type: "toggle", id });
      if (s.session.selected.length > 1 && s.session.selected.includes(id)) s.session.document = id;
      else {
        choose(s, id);
        if (edges !== s.loom.edges?.length) s.revision++;
      }
      if (point) transition(s.session, { type: "start", id, point }, places(s.loom));
    });
  },
  area(ids: string[]) {
    update((s) => { transition(s.session, { type: "area", ids }); });
  },
  selectAll() {
    work.area(roots(state.loom));
  },
  /** Ports are only kept for edges that do not join a pair; undefined leaves a port unchanged. */
  connect(source: string, target: string, targetPort?: number, sourcePort?: number) {
    update((s) => {
      if (source === target || !at(s.loom, source)) return;
      transition(s.session, { type: "select", id: source });
      transition(s.session, { type: "connect" });
      const before = s.loom.edges?.length;
      choose(s, target);
      const edge = edgeOf(s.loom, s.session.edge);
      let changed = before !== s.loom.edges?.length;
      const pair = at(s.loom, source)?.kind === "Role" && at(s.loom, target)?.kind === "Role";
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
        const id = freeId(s.loom, "skills", isNodeId(file) ? file : "skill");
        const blocks = defaultBlocksFor("Skill");
        const first = blocks.find(isText) as TextBlock | undefined;
        if (first) first.body = { text };
        s.loom.skills[id] = { position: [28, 20], blocks };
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
  /** Edits the block at `index`, in the language the editor shows: its title, and a text block's body and note
   * or an auto block's lead-in. */
  updateBlock(index: number, patch: Partial<{ title: string; body: string; note: string; description: string }>) {
    write((n, kind) => {
      const block = blocksOf(n, kind)[index];
      if (!block || !(isAuto(block) || isText(block))) return;
      if (patch.title !== undefined) block.title = put(block.title, patch.title);
      if (isAuto(block)) {
        if (patch.description !== undefined) block.description = put(block.description, patch.description);
        return;
      }
      if (patch.body !== undefined) block.body = put(block.body, patch.body);
      if (patch.note !== undefined) block.note = patch.note;
    });
  },
  /** Writes a script's file block or one of its action blocks at `index`. */
  updateScriptBlock(index: number, patch: Partial<PathBlock> | Partial<ActionBlock>) {
    write((n) => {
      const block = n.blocks?.[index];
      if (!block) return;
      for (const [key, value] of Object.entries(patch)) {
        if (value === "" || value === false) delete (block as Record<string, unknown>)[key];
        else (block as Record<string, unknown>)[key] = value;
      }
    });
  },
  /** Adds an action to the script that is the document. */
  addAction() {
    write((n, kind) => {
      const blocks = blocksOf(n, kind);
      blocks.push({ action: "기능 " + (blocks.filter((b) => "action" in b).length + 1) });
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
    const [revision, data] = await loadPreset(presetKey);
    if (ticket !== presetRead || publishing || revision === presetRevision) return false;
    if (!accept()) throw "STALE";
    presetRevision = revision;
    work.load(data);
    return true;
  },
  shippedPreset,
  /** `block` as the shipped pipeline has it at `path` (the one with the same slot), else as the kind's default layout. */
  shippedBlock(path: string, block: Block, kind: Kind): Block | undefined {
    void shippedPreset().catch(() => {});
    const loom = shippedLoom();
    const page = loom && at(loom, path);
    const shipped = page && "blocks" in page.node ? page.node.blocks?.find((b) => sameBlock(b, block)) : undefined;
    return shipped ? structuredClone(shipped) : defaultBlocksFor(kind).find((b) => sameBlock(b, block));
  },
  presetKey: () => {
    // Opening a project commits its preset key with the new workspace generation.
    work.state.generation;
    return presetKey;
  },
  /** Opens `data` as a new preset under a fresh key; storing it is the caller's next step. */
  openNewPreset(data: Loom) {
    presetKey = "p-" + Date.now().toString(36);
    try { localStorage.setItem(OPEN_PRESET, presetKey); } catch { /* not remembered: this device reopens the bundled key */ }
    work.load(data);
  },
  /** Stores the preset; resolves the nodes that reach agents untranslated, or null when agents go on reading the save before. */
  async saveUserPreset() {
    if (presetRevision === undefined || publishing) throw "BUSY";
    publishing = true;
    presetRead++;
    try {
      const [revision, served] = await savePreset(presetKey, work.capture(), presetRevision);
      presetRevision = revision;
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
    return idProblem(state.loom, path, text);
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
  /** Opens one of the command documents in the editor, by its path. */
  openDoc(path: string) {
    update((s) => { transition(s.session, { type: "page", id: path }); });
  },
  /** Adds a command document, read by the command list that is the document, and opens it. */
  addDoc() {
    set((s) => {
      const id = newDoc(s.loom);
      const list = listOf(s, "Command");
      if (list) list.commands = [...(list.commands ?? []), id];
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
    set((s) => { if (!work.fixed(id)) removeDoc(s.loom, id); });
  },
  /** Whether the command list that is the document reads command document `id`. */
  read(id: string, read: boolean) {
    set((s) => {
      const list = listOf(s, "Command");
      const picks = list?.commands ?? [];
      if (!list || picks.includes(id) === read) return;
      // A list follows the command documents' order, so every list names them the same way.
      list.commands = Object.keys(s.loom.commands).filter((d) => d === id ? read : picks.includes(d));
    });
  },
  /** Checks or unchecks a model by its key; unchecking drops its note with it. */
  toggleModel(key: string) {
    set((s) => {
      const list = listOf(s, "Model");
      if (!list?.modelPreferences) return;
      if (Object.hasOwn(list.modelPreferences, key)) delete list.modelPreferences[key];
      else list.modelPreferences[key] = { text: "" };
    });
  },
  /** Writes a checked model's note. */
  modelWhen(key: string, text: string) {
    set((s) => {
      const prefs = listOf(s, "Model")?.modelPreferences;
      if (prefs && Object.hasOwn(prefs, key)) prefs[key] = rewrite(prefs[key], text.trim());
    });
  },
  dock(path: string, from: string | undefined, to: string | undefined, copy: boolean, point: Point, before?: string) {
    let done: string | undefined;
    update((s) => {
      done = dock(s, path, from, to, copy, point, before);
      if (!done) return;
      transition(s.session, { type: "select", id: done });
      // A card standing alone that only moved changes the layout, not the loom's meaning.
      if (!from && !to && !copy && done === path) s.layoutRevision++;
      else s.revision++;
    });
    return done !== undefined;
  },
  /** Adds a script node for each file that exists, or takes the one already pointing at it, and stacks them on `target`
   * when it takes scripts; the others stand where they were dropped. */
  addScripts(files: External[], target?: string, point: Point = { x: 28, y: 20 }) {
    update((s) => {
      for (const file of files.filter((f) => f.exists)) {
        let path = file.reuse ?? undefined;
        if (!path) {
          const base = toNodeId((file.path.split(/[\\/]/).pop() ?? "").replace(/\.[^.]+$/, ""));
          const id = freeId(s.loom, "scripts", isNodeId(base) ? base : "script");
          const blocks: Block[] = [...defaultBlocksFor("Script"), { path: file.path, ...(file.reference ? { reference: true } : {}) }];
          s.loom.scripts[id] = { position: [Math.round(point.x), Math.round(point.y)], blocks };
          path = `scripts.${id}`;
        }
        if (target && canDock(s.rules, s.loom, "Script", target)) dock(s, path, undefined, target, true, point);
        s.revision++;
      }
    });
  },
  /** Sets the turnarounds worker seats get on a role-to-role edge, or of one role among themselves. */
  roundTrips(target: { edge: string } | { node: string }, turns: number) {
    if ("node" in target) return setting(target.node, "peerRoundTrips", turns === ROUND_TRIPS ? undefined : turns);
    set((s) => {
      const edge = edgeOf(s.loom, target.edge);
      if (!edge) return;
      if (turns === ROUND_TRIPS) delete edge.roundTrips;
      else edge.roundTrips = turns;
    });
  },
  /** Sets one of node `path`'s settings; an empty value unsets it. */
  setting,
  /** The setting `key` of node `path`, when it is set. */
  settingOf(path: string, key: string): unknown {
    const found = at(state.loom, path);
    return found && "settings" in found.node ? (found.node.settings as Record<string, unknown> | undefined)?.[key] : undefined;
  },
};

export { COMMANDS, MODELS };
