import { defaultBlocksFor, isHeadingKey, useTemplates } from "./blockTemplates";
import { isCommunication, uniquePath, properties, ROUND_TRIPS, type CommunicationKind, type PropertyKind } from "./blocks";
import { createSignal, createStore, snapshot } from "solid-js";
import {
  sample,
  addNode,
  choose,
  dock,
  detach,
  rewire,
  setFormat,
  type Format,
  removeScript,
  removeSelected,
  reorder,
} from "./graph.ts";
import { transition, type Event, type Point } from "./session.ts";
import type {
  AutoSlot,
  Block,
  DocumentNode,
  Edge,
  Item,
  Kind,
  Project,
  ScriptAction,
} from "../../../services/bake";

import type { External } from "../../../services/external";
import { graphRules, templates, type GraphRules } from "../../../services/bake";
import type { ModelChoice, Provider } from "../../../services/bake";
import { choiceKey } from "./models.ts";
import { defaultPreset, loadPreset, savePreset, type FileData } from "../../../services/files";
import { flatten, unflatten } from "./words";
import type { WireProject } from "../../../services/bake";
const OPEN_PRESET = "skillBake.preset";
const DEFAULT_PRESET = "default";
/** The preset this editor has open (remembered per device); the shipped pipeline's key until another is opened. */
let presetKey = (() => { try { return localStorage.getItem(OPEN_PRESET) || DEFAULT_PRESET; } catch { return DEFAULT_PRESET; } })();
/** The project as last loaded or stored: what a save compares words against. */
let stored: WireProject | undefined;
let shipped: Promise<FileData> | undefined;
/** The shipped pipeline, read once. */
function shippedPreset() {
  shipped ??= defaultPreset().then((data) => { setShippedProject(() => flatten(data.lang, data.project)); return data; },
    (failure) => { shipped = undefined; throw failure; });
  return shipped;
}
const [shippedProject, setShippedProject] = createSignal<Project | undefined>();
let presetRevision:number|undefined;
let publishing = false;
let presetRead = 0;
function pickChoice(c: Pick<ModelChoice, "provider" | "model" | "effort">): ModelChoice {
  return { provider: c.provider, model: c.model, ...(c.effort ? { effort: c.effort } : {}) };
}
const [state, update] = createStore({
  /** The user's language: the one the editor shows and `user_lang` words are written in. */
  lang: "en",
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
type Patch = Partial<
  Pick<
    DocumentNode,
    "name" | "path" | "model" | "blocks" | "key" | "description" | "yaml"
  >
>;
const AUTO_SLOTS = new Set<AutoSlot>(["roles", "references", "communication", "models", "instructions"]);
function ensureBlocks(n: DocumentNode): Block[] {
  if (!n.blocks || !n.blocks.length) n.blocks = defaultBlocksFor(n.kind, !!n.yaml);
  return n.blocks;
}
function edit(fn: (n: DocumentNode) => void) {
  set((s) => {
    const n = s.project.nodes.find((n) => n.id === s.session.document);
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
      lang: state.lang,
      project: unflatten(state.lang, snapshot(state.project), stored),
      positions: snapshot(state.session.positions),
      serial: state.serial,
    };
  },
  load(data: FileData, selected = data.project.nodes[0]?.id ?? "") {
    stored = structuredClone(data.project);
    update((s) => {
      delete s.project.messageDirectory;
      delete s.project.catalog;
      Object.assign(s.project, flatten(data.lang, data.project));
      s.lang = data.lang;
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
  get edge() {
    return state.project.edges.find((e) => e.id === state.session.edge);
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
      const previous = s.serial;
      if (additive) return transition(s.session, { type: "toggle", id });
      if (s.session.selected.length > 1 && s.session.selected.includes(id))
        s.session.document = id;
      else {
        const stacked = choose(s,id);
        if (stacked || previous !== s.serial) s.revision++;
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
      const serial = s.serial;
      transition(s.session,{type:"select",id:source});
      transition(s.session,{type:"connect"});
      const stacked = choose(s,target);
      const edge = s.project.edges.find(e => e.id === s.session.edge);
      let changed = serial !== s.serial || !!stacked;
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
    work.send({ type: "edge", id: e.id, source: e.from });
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
        const path = uniquePath(name, s.project.nodes.map(n => n.path));
        addNode(s, "Skill");
        const n = s.project.nodes.at(-1)!;
        const blocks = defaultBlocksFor("Skill", false);
        const first = blocks.find((b) => b.kind === "text");
        if (first && first.kind === "text") first.body = text;
        Object.assign(n, { name: path.replace(/\.[^.]+$/, ""), path, blocks });
      }
    });
  },
  useRules(rules: GraphRules) {
    update((s) => { s.rules = rules; });
  },
  addBlock() {
    edit((n) => {
      const blocks = ensureBlocks(n);
      let idx = blocks.length + 1;
      while (blocks.some((b) => b.id === "b" + idx)) idx++;
      const insertAt = blocks.findIndex((b) => b.kind === "auto");
      const block: Block = { id: "b" + idx, kind: "text", heading: "", body: "", note: "", custom: true };
      if (insertAt < 0) blocks.push(block);
      else blocks.splice(insertAt, 0, block);
    });
  },
  updateBlock(blockId: string, patch: Partial<{ heading: string; body: string; note: string; description: string }>) {
    edit((n) => {
      const block = ensureBlocks(n).find((b) => b.id === blockId);
      if (!block) return;
      if (patch.heading !== undefined) block.heading = patch.heading;
      if (block.kind === "text" && patch.body !== undefined) block.body = patch.body;
      if (block.kind === "text" && patch.note !== undefined) block.note = patch.note;
      if (block.kind === "auto" && patch.description !== undefined) block.description = patch.description;
    });
  },
  removeBlock(blockId: string) {
    edit((n) => {
      const blocks = ensureBlocks(n);
      const target = blocks.find((b) => b.id === blockId);
      if (!target || target.kind !== "text") return;
      n.blocks = blocks.filter((b) => b.id !== blockId);
    });
  },
  moveBlock(fromIndex: number, toIndex: number) {
    edit((n) => {
      const blocks = ensureBlocks(n);
      if (fromIndex < 0 || toIndex < 0 || fromIndex >= blocks.length || toIndex >= blocks.length || fromIndex === toIndex) return;
      const [moved] = blocks.splice(fromIndex, 1);
      blocks.splice(toIndex, 0, moved!);
    });
  },
  applyNodeJson(raw: string): string | null {
    let parsed: unknown;
    try {
      const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      parsed = JSON.parse(cleaned);
    } catch {
      return "유효한 JSON 형식이 아닙니다.";
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return "JSON 객체여야 합니다.";
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.blocks)) return "blocks 배열이 필요합니다.";
    const seen = new Set<string>();
    const nextBlocks: Block[] = [];
    for (let i = 0; i < obj.blocks.length; i++) {
      const item = obj.blocks[i] as Record<string, unknown> | null;
      if (!item || typeof item !== "object") return `${i + 1}번째 블록 형식이 올바르지 않습니다.`;
      let id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `b${i + 1}`;
      while (seen.has(id)) id += "_";
      seen.add(id);
      const heading = typeof item.heading === "string" ? item.heading : "";
      if (!(item.kind === "text" && item.custom === true) && !isHeadingKey(heading))
        return `${i + 1}번째 블록의 heading "${heading}"은 시스템 키가 아닙니다. 직접 쓴 제목은 custom: true 블록에만 쓸 수 있습니다.`;
      if (item.kind === "text") {
        nextBlocks.push({
          id,
          kind: "text",
          heading,
          body: typeof item.body === "string" ? item.body : "",
          ...(typeof item.note === "string" && item.note ? { note: item.note } : {}),
          ...(item.custom === true ? { custom: true } : {}),
        });
      } else if (item.kind === "auto" && typeof item.slot === "string" && AUTO_SLOTS.has(item.slot as AutoSlot)) {
        nextBlocks.push({
          id,
          kind: "auto",
          slot: item.slot as AutoSlot,
          heading,
          description: typeof item.description === "string" ? item.description : "",
        });
      } else {
        return `${i + 1}번째 블록의 kind 또는 slot이 올바르지 않습니다.`;
      }
    }
    edit((n) => {
      if (typeof obj.name === "string" && obj.name.trim()) n.name = obj.name.trim();
      if (typeof obj.description === "string") n.description = obj.description;
      // Preserve any required auto slots missing from AI response
      const defaults = defaultBlocksFor(n.kind, !!n.yaml);
      for (const def of defaults) {
        if (def.kind === "auto" && !nextBlocks.some((b) => b.kind === "auto" && b.slot === def.slot)) {
          let id = def.id;
          while (seen.has(id)) id += "_";
          seen.add(id);
          nextBlocks.push({ ...def, id });
        }
      }
      n.blocks = nextBlocks;
    });
    return null;
  },
  async loadUserPreset(accept:()=>boolean, version?:number) {
    if (publishing || (version !== undefined && version === presetRevision)) return false;
    const ticket = ++presetRead;
    const [revision,saved] = await loadPreset(presetKey);
    if (ticket !== presetRead || publishing || revision === presetRevision) return false;
    const data = saved ?? await shippedPreset();
    if (ticket !== presetRead || publishing) return false;
    if (!accept()) throw "STALE";
    presetRevision = revision;
    work.load(data);
    return true;
  },
  shippedPreset,
  /** A block as the shipped pipeline has it, else the kind's default layout. */
  shippedBlock(nodeId: string, blockId: string, kind: Kind, yaml = false): Block | undefined {
    void shippedPreset().catch(() => {});
    const block = shippedProject()?.nodes.find((n) => n.id === nodeId)?.blocks?.find((b) => b.id === blockId);
    return block ? structuredClone(block) : defaultBlocksFor(kind, yaml).find((b) => b.id === blockId);
  },
  presetKey: () => presetKey,
  /** Opens `data` as a new preset under a fresh key; storing it is the caller's next step. */
  openNewPreset(data: FileData) {
    presetKey = "p-" + Date.now().toString(36);
    try { localStorage.setItem(OPEN_PRESET, presetKey); } catch { /* not remembered: this device reopens the bundled key */ }
    work.load(data);
  },
  /** Stores the preset; resolves whether its skills were published. */
  async saveUserPreset() {
    if (presetRevision === undefined || publishing) throw "BUSY";
    publishing = true;
    presetRead++;
    try {
      const data = work.capture();
      const [revision, published] = await savePreset(presetKey, data, presetRevision);
      presetRevision = revision;
      stored = data.project;
      return published;
    }
    finally { publishing = false; }
  },
  patch(p: Patch) {
    edit((n) => {
      Object.assign(n, p);
    });
  },
  format(format: Format) {
    edit((n) => { if (n.kind !== "Model" && n.kind !== "Script" && n.kind !== "Docs") setFormat(n, format); });
  },
  rename(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    edit((n) => {
      n.name = trimmed;
    });
  },
  catalog(catalog: Provider[]) {
    set((s) => { s.project.catalog = catalog; });
  },
  /** Checks or unchecks a model; an unchecked model keeps its written note. */
  toggleChoice(choice: Pick<ModelChoice, "provider" | "model" | "effort">) {
    edit((n) => {
      if (n.kind !== "Model") return;
      const key = choiceKey(choice);
      const list = n.choices ?? [];
      const found = list.find((c) => choiceKey(c) === key);
      if (!found) n.choices = [...list, pickChoice(choice)];
      else if (found.off) delete found.off;
      else if (found.when) found.off = true;
      else n.choices = list.filter((c) => c !== found);
    });
  },
  choiceWhen(choice: Pick<ModelChoice, "provider" | "model" | "effort">, when: string) {
    edit((n) => {
      if (n.kind !== "Model") return;
      const found = n.choices?.find((c) => choiceKey(c) === choiceKey(choice));
      if (found) found.when = when || undefined;
      else if (when) n.choices = [...(n.choices ?? []), { ...pickChoice(choice), when, off: true }];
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
        node.stack.push({ id: String(++s.serial), kind: "Script", value });
        s.revision++;
      }
    });
  },
  register() {
    set((s) => {
      const id = String(++s.serial);
      s.project.scripts.push({ id, path: "scripts/tool-" + id + ".ps1", body: "", actions: [] });
      const library = s.project.nodes.find(n => n.id === s.session.document && n.kind === "Script");
      if (library) library.stack.push({id:String(++s.serial),kind:"Script",value:id});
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
      node.stack.push({id:String(++s.serial), kind:"Script", value:scriptId, action});
    });
  },
  bindAction(scriptId: string, action: string) {
    work.selectScript(scriptId,action,true);
  },
  chooseAction(itemId: string, action: string) {
    edit(n => {
      const item = n.stack.find(i => i.id === itemId);
      if (item) item.action = action || undefined;
    });
  },
  embedScript(id:string, source:string, name:string, body:string) {
    set(s => {
      const script = s.project.scripts.find(f => f.id === id && f.path === source && !f.reference);
      if (!script || script.body !== undefined) return;
      const used = [...s.project.nodes.map(n => n.path),...s.project.scripts.map(f => f.path)];
      script.path = uniquePath("scripts/"+name,used);
      script.body = body;
    });
  },
  scriptBody(id: string, body?: string) {
    set((s) => {
      const script = s.project.scripts.find((script) => script.id === id);
      if (script) script.body = body;
    });
  },
  script(id: string, path?: string) {
    set((s) => {
      if (path === undefined) return removeScript(s.project, id);
      const item = s.project.scripts.find((x) => x.id === id);
      if (item) item.path = path;
    });
  },
  /** Sets the turnarounds worker seats get on a role-to-role edge, or of one role among themselves. */
  roundTrips(target: { edge: string } | { node: string }, turns: number) {
    set(s => {
      const owner = "edge" in target ? s.project.edges.find(e => e.id === target.edge) : s.project.nodes.find(n => n.id === target.node);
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
      else node.stack.push({id:String(++s.serial),kind,value});
    });
  },
  append(kind: Exclude<Item["kind"],CommunicationKind>) {
    set((s) => {
      const n = s.project.nodes.find((n) => n.id === s.session.document);
      if (!n || (kind !== "Script" && kind !== "Rule" && n.stack.some(i => i.kind === kind))) return;
      const value = kind === "Script" ? s.project.scripts[0]?.id
        : kind === "Rule" ? "" : properties[kind].options[0];
      if (n && value !== undefined)
        n.stack.push({ id: String(++s.serial), kind, value });
    });
  },
  change(id: string, value?: string) {
    edit((n) => {
      const item = n.stack.find((i) => i.id === id);
      if (item && isCommunication(item.kind) && !value?.trim()) return;
      if (value === undefined) n.stack = n.stack.filter((i) => i.id !== id);
      else if (item) { item.value = value; delete item.action; }
    });
  },
  move(index: number, delta: number) {
    edit((n) => {
      reorder(n, index, delta);
    });
  },
};
