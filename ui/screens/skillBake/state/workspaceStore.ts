import { defaultBlocksFor, useTemplates } from "./blockTemplates";
import { isCommunication, properties, ROUND_TRIPS, type CommunicationKind, type PropertyKind } from "./blocks";
import { createSignal, createStore, snapshot } from "solid-js";
import {
  sample,
  addNode,
  choose,
  dock,
  detach,
  rewire,
  findPage,
  newDoc,
  idProblem,
  isNodeId,
  renameId,
  toNodeId,
  removeScript,
  removeSelected,
  reorder,
  edgeKey,
  edgeOf,
} from "./graph.ts";
import { transition, type Event, type Point } from "./session.ts";
import type {
  Block,
  TextBlock,
  DocumentNode,
  Edge,
  Item,
  Kind,
  Project,
  ScriptAction,
  Words,
} from "../../../services/bake";

import type { External } from "../../../services/external";
import { graphRules, isAuto, sameBlock, templates, type GraphRules } from "../../../services/bake";
import { defaultPreset, fixedDocs, loadPreset, savePreset, type FileData } from "../../../services/files";
import { rewrite, translate } from "./words";
const OPEN_PRESET = "skillBake.preset";
const DEFAULT_PRESET = "default";
/** The preset this editor has open (remembered per device); the shipped pipeline's key until another is opened. */
let presetKey = (() => { try { return localStorage.getItem(OPEN_PRESET) || DEFAULT_PRESET; } catch { return DEFAULT_PRESET; } })();
let shipped: Promise<FileData> | undefined;
/** The shipped pipeline, read once. */
function shippedPreset() {
  shipped ??= defaultPreset().then((data) => { setShippedProject(() => data.project); return data; },
    (failure) => { shipped = undefined; throw failure; });
  return shipped;
}
const [shippedProject, setShippedProject] = createSignal<Project | undefined>();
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
const [state, update] = createStore({
  project: { nodes: [], edges: [], scripts: [] } as Project,
  serial: 0,
  session: { document: "", selected: [], mode: "edit", gesture: { type: "idle" }, positions: {} } as import("./session").Session,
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
function set(fn: (s: ReturnType<typeof sample>) => void) {
  update((s) => {
    fn(s);
    s.revision++;
  });
}
type Patch = { description?: string };
function ensureBlocks(n: DocumentNode): Block[] {
  if (!n.blocks || !n.blocks.length) n.blocks = defaultBlocksFor(n.kind);
  return n.blocks;
}
function edit(fn: (n: DocumentNode) => void) {
  set((s) => {
    const n = s.project.nodes.find((n) => n.id === s.session.document);
    if (n) fn(n);
  });
}
/** The document the editor shows: the open command document while a command node is the document, else the
 * node itself. */
function pageOf(s: { project: Project; session: import("./session").Session }) {
  const n = s.project.nodes.find((n) => n.id === s.session.document);
  return (n?.kind === "Command" ? s.project.commands?.find((d) => d.id === s.session.page) : undefined) ?? n;
}
/** Edits the document the editor shows. */
function write(fn: (n: DocumentNode) => void) {
  set((s) => {
    const n = pageOf(s);
    if (n) fn(n);
  });
}

export const work = {
  state,
  opening(value: boolean) {
    update((s) => {
      s.opening = value;
    });
  },
  positions() { return snapshot(state.session.positions); },
  restorePositions(positions:FileData["positions"]) {
    update(s => { s.session.positions = positions; });
  },
  /** The document as a `.loom` file holds it. */
  capture(): FileData {
    return {
      project: snapshot(state.project),
      positions: snapshot(state.session.positions),
      serial: state.serial,
    };
  },
  load(data: FileData, selected = data.project.nodes[0]?.id ?? "") {
    update((s) => {
      delete s.project.messageDirectory;
      delete s.project.commands;
      Object.assign(s.project, data.project);
      s.serial = data.serial;
      s.session.positions = data.positions;
      transition(s.session, { type: "select", id: selected });
      transition(s.session, { type: "edit" });
      s.revision = 0;
      s.generation++;
    });
  },
  get node() {
    return state.project.nodes.find((n) => n.id === state.session.document);
  },
  /** The document the editor shows: a command node document, or the node itself. */
  get page() {
    return pageOf(state);
  },
  get edge() {
    return edgeOf(state.project, state.session.edge);
  },
  send(e: Event) {
    update((s) => {
      const gesture = s.session.gesture;
      if (e.type === "end" && gesture.type === "move" && Object.entries(gesture.origins).some(([id,p]) =>
        p.x !== s.session.positions[id]?.x || p.y !== s.session.positions[id]?.y)) s.layoutRevision++;
      transition(s.session, e);
    });
  },
  add(kind: Kind) {
    set((s) => {
      addNode(s, kind);
    });
  },
  pick(id: string, point?: Point, additive = false) {
    update((s) => {
      const edges = s.project.edges.length;
      if (additive) return transition(s.session, { type: "toggle", id });
      if (s.session.selected.length > 1 && s.session.selected.includes(id))
        s.session.document = id;
      else {
        choose(s,id);
        if (edges !== s.project.edges.length) s.revision++;
      }
      if (point)
        transition(s.session, { type: "start", id, point });
    });
  },
  area(ids: string[]) {
    update((s) => { transition(s.session, { type: "area", ids }); });
  },
  selectAll() {
    work.area(state.project.nodes.map((n) => n.id));
  },
  /** Ports are only kept for edges that are not role pairs; undefined leaves a port unchanged. */
  connect(source: string, target: string, targetPort?: number, sourcePort?: number) {
    update(s => {
      if (source === target || !s.project.nodes.some(n => n.id === source)) return;
      transition(s.session,{type:"select",id:source});
      transition(s.session,{type:"connect"});
      const before = s.project.edges.length;
      choose(s,target);
      const edge = edgeOf(s.project, s.session.edge);
      let changed = before !== s.project.edges.length;
      const roles = [source, target].every(id => s.project.nodes.some(n => n.id === id && n.kind === "Role"));
      if (edge && !roles && edge.from === source && edge.to === target) {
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
    set((s) => {
      removeSelected(s);
    });
  },
  async importDocuments(files: [string, string][]) {
    if (!files.length || state.opening) return;
    set((s) => {
      for (const [name, text] of files) {
        // A file named as an id names its skill; any other name leaves the kind's.
        const file = toNodeId((name.split(/[\\/]/).pop() ?? name).replace(/\.[^.]+$/, ""));
        addNode(s, "Skill", isNodeId(file) ? file.replace(/_[0-9]+$/, "") : "skill");
        const n = s.project.nodes.at(-1)!;
        const blocks = defaultBlocksFor("Skill");
        const first = blocks.find((b) => !isAuto(b)) as TextBlock | undefined;
        if (first) first.body = { text };
        n.blocks = blocks;
      }
    });
  },
  useRules(rules: GraphRules) {
    update((s) => { s.rules = rules; });
  },
  /** Adds a text block before the auto blocks; it starts untitled. */
  addBlock() {
    write((n) => {
      const blocks = ensureBlocks(n);
      const insertAt = blocks.findIndex(isAuto);
      const block: TextBlock = {};
      if (insertAt < 0) blocks.push(block);
      else blocks.splice(insertAt, 0, block);
    });
  },
  /** Edits the block at `index`, in the language the editor shows: its title, and a text block's body and note
   * or an auto block's lead-in. */
  updateBlock(index: number, patch: Partial<{ title: string; body: string; note: string; description: string }>) {
    write((n) => {
      const block = ensureBlocks(n)[index];
      if (!block) return;
      if (patch.title !== undefined) block.title = put(block.title, patch.title);
      if (isAuto(block)) {
        if (patch.description !== undefined) block.description = put(block.description, patch.description);
        return;
      }
      if (patch.body !== undefined) block.body = put(block.body, patch.body);
      if (patch.note !== undefined) block.note = patch.note;
    });
  },
  /** Puts an auto block's lead-in back as the shipped pipeline has it, its English included. */
  resetGuide(index: number) {
    write((n) => {
      const block = ensureBlocks(n)[index];
      if (!block || !isAuto(block)) return;
      const shipped = work.shippedBlock(n.id, block, n.kind);
      block.description = shipped && isAuto(shipped) ? shipped.description : undefined;
    });
  },
  /** Removes the text block at `index`; auto blocks stay. */
  removeBlock(index: number) {
    write((n) => {
      const blocks = ensureBlocks(n);
      const target = blocks[index];
      if (!target || isAuto(target)) return;
      n.blocks = blocks.filter((_, i) => i !== index);
    });
  },
  moveBlock(fromIndex: number, toIndex: number) {
    write((n) => {
      const blocks = ensureBlocks(n);
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= blocks.length || toIndex >= blocks.length || fromIndex === toIndex) return;
      const [moved] = blocks.splice(fromIndex, 1);
      blocks.splice(toIndex, 0, moved!);
    });
  },
  async loadUserPreset(accept:()=>boolean, version?:number) {
    if (publishing || (version !== undefined && version === presetRevision)) return false;
    const ticket = ++presetRead;
    const [revision,data] = await loadPreset(presetKey);
    if (ticket !== presetRead || publishing || revision === presetRevision) return false;
    if (!accept()) throw "STALE";
    presetRevision = revision;
    work.load(data);
    return true;
  },
  shippedPreset,
  /** `block` as the shipped pipeline has it (the one with the same slot or heading), else as the kind's default layout. */
  shippedBlock(nodeId: string, block: Block, kind: Kind): Block | undefined {
    void shippedPreset().catch(() => {});
    const shippedProj = shippedProject();
    const shipped = shippedProj && findPage(shippedProj, nodeId)?.blocks?.find((b) => sameBlock(b, block));
    return shipped ? structuredClone(shipped) : defaultBlocksFor(kind).find((b) => sameBlock(b, block));
  },
  presetKey: () => {
    // Opening a project commits its preset key with the new workspace generation.
    work.state.generation;
    return presetKey;
  },
  /** Opens `data` as a new preset under a fresh key; storing it is the caller's next step. */
  openNewPreset(data: FileData) {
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
      const data = work.capture();
      const [revision, served] = await savePreset(presetKey, data, presetRevision);
      presetRevision = revision;
      return served;
    }
    finally { publishing = false; }
  },
  patch({ description }: Patch) {
    write((n) => {
      if (description !== undefined) n.description = put(n.description, description);
    });
  },
  /** Why `text` cannot rename node or command document `id`, or `undefined` when it can. */
  idProblem(id: string, text: string) {
    return idProblem(state.project, id, text);
  },
  /** Renames node or command document `id`, and every place that names it; false when the name breaks the rule or is taken. */
  renameId(id: string, text: string) {
    let done = false;
    set((s) => { done = renameId(s, id, text); });
    return done;
  },
  /** Whether the editor shows and writes the English translation. */
  get english() {
    return english();
  },
  showEnglish(on: boolean) {
    setEnglish(on);
  },
  /** Opens one of the command documents in the editor. */
  openDoc(id: string) {
    update((s) => { transition(s.session, { type: "page", id }); });
  },
  /** Adds a command document, read by the command node that is the document, and opens it. */
  addDoc() {
    set((s) => {
      const doc = newDoc(s);
      s.project.commands = [...(s.project.commands ?? []), doc];
      const n = s.project.nodes.find((n) => n.id === s.session.document);
      if (n?.kind === "Command") n.picks = [...(n.picks ?? []), doc.id];
      transition(s.session, { type: "page", id: doc.id });
    });
  },
  /** Whether command document `id` ships with the app: those stay, so only a user's own can go. */
  fixed(id: string) {
    readFixed();
    return fixedIds().includes(id);
  },
  /** Deletes a user's own command document, and every command node's pick of it. */
  removeDoc(id: string) {
    set((s) => {
      if (work.fixed(id)) return;
      s.project.commands = (s.project.commands ?? []).filter((d) => d.id !== id);
      for (const n of s.project.nodes) if (n.picks?.includes(id)) n.picks = n.picks.filter((d) => d !== id);
    });
  },
  /** Whether the command node that is the document reads command document `id`. */
  read(id: string, read: boolean) {
    set((s) => {
      const n = s.project.nodes.find((n) => n.id === s.session.document);
      const picks = n?.picks ?? [];
      if (n?.kind !== "Command" || picks.includes(id) === read) return;
      // Picks follow the command documents' order, so every command node lists them the same way.
      n.picks = (s.project.commands ?? []).map((d) => d.id).filter((d) => d === id ? read : picks.includes(d));
    });
  },
  /** Checks or unchecks a model by its key; unchecking drops its note with it. */
  toggleModel(key: string) {
    edit((n) => {
      if (n.kind !== "Model") return;
      const list = n.models ?? [];
      n.models = list.some((m) => m.key === key) ? list.filter((m) => m.key !== key) : [...list, { key }];
    });
  },
  /** Writes a checked model's note. */
  modelWhen(key: string, text: string) {
    edit((n) => {
      const found = n.kind === "Model" ? n.models?.find((m) => m.key === key) : undefined;
      if (!found) return;
      const when = rewrite(found.when, text.trim());
      if (when.text) found.when = when;
      else delete found.when;
    });
  },
  dock(id: string, from: string | undefined, to: string | undefined, copy: boolean, point: Point, before?: string) {
    let done = false;
    update(s => {
      done = dock(s, id, from, to, copy, point, before);
      if (!done) return;
      if (!from && !to && !copy) s.layoutRevision++;
      else s.revision++;
    });
    return done;
  },
  registerFiles(files: External[]) {
    const ids: string[] = [];
    update((s) => {
      for (const file of files) {
        if (!file.exists) continue;
        if (file.reuse) {
          ids.push(file.reuse);
          continue;
        }
        const id = String(++s.serial);
        s.project.scripts.push({ id, path: file.path, reference: file.reference });
        ids.push(id);
        s.revision++;
      }
    });
    return ids;
  },
  attachFiles(ids: string[], target: string) {
    update((s) => {
      const node = s.project.nodes.find((n) => n.id === target);
      if (!node) return;
      transition(s.session, { type: "select", id: target });
      for (const value of ids) {
        if (!s.project.scripts.some((f) => f.id === value) ||
            node.stack.some((i) => i.kind === "Script" && i.value === value)) continue;
        node.stack.push({ kind: "Script", value });
        s.revision++;
      }
    });
  },
  addAction(scriptId: string) {
    set(s => {
      const script = s.project.scripts.find(x => x.id === scriptId);
      if (!script || script.reference) return;
      const id = String(++s.serial);
      script.actions = [...(script.actions ?? []), {id,name:"기능 " + id,flags:"",args:""}];
    });
  },
  updateAction(scriptId: string, id: string, patch?: Partial<Omit<ScriptAction,"id">>) {
    set(s => {
      const script = s.project.scripts.find(x => x.id === scriptId);
      const action = script?.actions?.find(x => x.id === id);
      if (!script || !action) return;
      if (patch) Object.assign(action, patch);
      else {
        script.actions = script.actions?.filter(x => x.id !== id);
        for (const node of s.project.nodes)
          node.stack = node.stack.filter(i => i.action !== id);
      }
    });
  },
  selectScript(scriptId: string, action: string | undefined, selected: boolean) {
    set(s => {
      const node = s.project.nodes.find(n => n.id === s.session.document);
      const script = s.project.scripts.find(f => f.id === scriptId);
      if (!node || !script || (action && !script.actions?.some(a => a.id === action))) return;
      const matches = (i:Item) => i.kind === "Script" && i.value === scriptId && i.action === action;
      if (!selected) {
        node.stack = node.stack.filter(i => !matches(i));
        return;
      }
      if (node.stack.some(matches)) return;
      if (action) node.stack = node.stack.filter(i => i.kind !== "Script" || i.value !== scriptId || i.action);
      node.stack.push({kind:"Script", value:scriptId, action});
    });
  },
  bindAction(scriptId: string, action: string) {
    work.selectScript(scriptId,action,true);
  },
  /** Picks the action the stack item at `index` runs; none runs the whole script. */
  chooseAction(index: number, action: string) {
    edit(n => {
      const item = n.stack[index];
      if (item) item.action = action || undefined;
    });
  },
  dropScript(id: string) {
    set((s) => removeScript(s.project, id));
  },
  /** Sets the turnarounds worker seats get on a role-to-role edge, or of one role among themselves. */
  roundTrips(target: { edge: string } | { node: string }, turns: number) {
    set(s => {
      const owner = "edge" in target ? edgeOf(s.project, target.edge) : s.project.nodes.find(n => n.id === target.node);
      if (!owner) return;
      const key = "edge" in target ? "roundTrips" : "peerRoundTrips";
      if (turns === ROUND_TRIPS) delete (owner as Record<string, unknown>)[key];
      else (owner as Record<string, unknown>)[key] = turns;
    });
  },
  /** Whether a role's seats notify the user when a turn ends; off is no key at all. */
  notifyDone(on: boolean) {
    edit(n => {
      if (n.kind !== "Role") return;
      if (on) n.notifyDone = true;
      else delete n.notifyDone;
    });
  },
  messageDirectory(path?:string) {
    set(s => {
      if (path) s.project.messageDirectory = path;
      else delete s.project.messageDirectory;
    });
  },
  setProperty(nodeId:string, kind:PropertyKind, value:string) {
    if (!value.trim()) return;
    set(s => {
      const node = s.project.nodes.find(n => n.id === nodeId);
      if (!node) return;
      const item = node.stack.find(i => i.kind === kind);
      if (item) item.value = value;
      else node.stack.push({kind,value});
    });
  },
  append(kind: Exclude<Item["kind"],CommunicationKind>) {
    set((s) => {
      const n = s.project.nodes.find((n) => n.id === s.session.document);
      if (!n || (kind !== "Script" && kind !== "Rule" && n.stack.some(i => i.kind === kind))) return;
      const value = kind === "Script" ? s.project.scripts[0]?.id
        : kind === "Rule" ? "" : properties[kind].options[0];
      if (n && value !== undefined)
        n.stack.push({ kind, value });
    });
  },
  /** Sets the value of the stack item at `index`; no value removes it. */
  change(index: number, value?: string) {
    edit((n) => {
      const item = n.stack[index];
      if (item && isCommunication(item.kind) && !value?.trim()) return;
      if (value === undefined) n.stack = n.stack.filter((_, i) => i !== index);
      else if (item) { item.value = value; delete item.action; }
    });
  },
  move(index: number, delta: number) {
    edit((n) => {
      reorder(n, index, delta);
    });
  },
};
