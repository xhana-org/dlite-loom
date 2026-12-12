import { routingSample } from "./routingSample";
import { documentBody, uniquePath } from "./blocks";
import { createStore, snapshot } from "solid-js";
import {
  sample,
  addNode,
  choose,
  dock,
  dockReferences,
  detach,
  rewire,
  setFormat,
  type Format,
  firstLine,
  stackable,
  removeScript,
  removeSelected,
  reorder,
} from "./graph.ts";
import { transition, type Event, type Point } from "./session.ts";
import type {
  DocumentNode,
  Edge,
  Item,
  Kind,
  Message,
  ScriptAction,
} from "../../../services/bake";

import type { External } from "../../../services/external";
import type { ModelChoice, Provider } from "../../../services/bake";
import { choiceKey } from "./models.ts";
import type { FileData } from "../../../services/files";
const initial = routingSample();
function pickChoice(c: Pick<ModelChoice, "provider" | "model" | "effort">): ModelChoice {
  return { provider: c.provider, model: c.model, ...(c.effort ? { effort: c.effort } : {}) };
}
const [state, update] = createStore({
  project: initial.project,
  serial: initial.serial,
  session: { document: "entry", selected: ["entry"], mode: "edit", gesture: { type: "idle" }, positions: initial.positions } as import("./session").Session,
  revision: 0,
  generation: 0,
  opening: false,
});
function set(fn: (s: ReturnType<typeof sample>) => void) {
  update((s) => {
    fn(s);
    s.revision++;
  });
}
type Patch = Partial<
  Pick<
    DocumentNode,
    "name" | "path" | "model" | "body" | "key" | "description" | "yaml"
  >
>;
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
  capture(): FileData {
    return {
      project: snapshot(state.project),
      positions: snapshot(state.session.positions),
      serial: state.serial,
    };
  },
  load(data: FileData, selected = data.project.nodes[0]?.id ?? "") {
    update((s) => {
      Object.assign(s.project, data.project);
      dockReferences(s.project);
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
      if (e.type === "move" && s.session.gesture.type === "move") s.revision++;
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
      const linking = s.session.gesture.type === "connect";
      if (!linking && additive) return transition(s.session, { type: "toggle", id });
      if (!linking && s.session.selected.length > 1 && s.session.selected.includes(id))
        s.session.document = id;
      else choose(s, id);
      if (previous !== s.serial) s.revision++;
      if (point && !linking)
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
      choose(s,target);
      const edge = s.project.edges.find(e => e.id === s.session.edge);
      let changed = serial !== s.serial;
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
  importDocuments(files: [string, string][]) {
    if (!files.length || state.opening) return;
    set((s) => {
      for (const [name, text] of files) {
        const path = uniquePath(name, s.project.nodes.map(n => n.path));
        addNode(s, "Skill");
        const n = s.project.nodes.at(-1)!;
        Object.assign(n, { name: firstLine(text) ?? path, path, body: documentBody(text, path, false) });
      }
    });
  },
  patch(p: Patch) {
    edit((n) => {
      Object.assign(n, p);
      if (p.body !== undefined && stackable(n.kind) && !n.named)
        n.name = firstLine(p.body) ?? n.name;
    });
  },
  format(format: Format) {
    edit((n) => { if (n.kind !== "Model") setFormat(n, format); });
  },
  /** An empty name returns the node to following its document's first line. */
  rename(name: string) {
    edit((n) => {
      n.named = !!name.trim();
      n.name = n.named ? name : firstLine(n.body) || n.name;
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
    set((s) => { done = dock(s, id, from, to, copy, point, before); });
    return done;
  },
  addMessage(direction: Message["direction"]) {
    set((s) => {
      const e = s.project.edges.find((edge) => edge.id === s.session.edge);
      if (e)
        e.messages.push({
          id: String(++s.serial),
          direction,
          kind: direction === "request" ? "Delegation" : "Report",
          tag: direction === "request" ? "[TASK]" : "[DONE]",
        });
    });
  },
  message(id: string, patch?: Partial<Omit<Message, "id">>) {
    set((s) => {
      const e = s.project.edges.find((edge) => edge.id === s.session.edge);
      if (!e) return;
      const m = e.messages.find((m) => m.id === id);
      if (!patch) e.messages = e.messages.filter((m) => m.id !== id);
      else if (m) Object.assign(m, patch);
    });
  },
  connection(
    patch: Partial<
      Pick<Edge, "request" | "response" | "reference" | "communicate">
    >,
  ) {
    set((s) => {
      const e = s.project.edges.find((e) => e.id === s.session.edge);
      if (e) Object.assign(e, patch);
    });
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
  bindAction(scriptId: string, action: string) {
    set(s => {
      const node = s.project.nodes.find(n => n.id === s.session.document);
      if (!node || node.stack.some(i => i.action === action)) return;
      node.stack.push({id:String(++s.serial), kind:"Script", value:scriptId, action});
    });
  },
  chooseAction(itemId: string, action: string) {
    edit(n => {
      const item = n.stack.find(i => i.id === itemId);
      if (item) item.action = action || undefined;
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
  append(kind: Item["kind"]) {
    set((s) => {
      const n = s.project.nodes.find((n) => n.id === s.session.document);
      const value =
        kind === "Script"
          ? s.project.scripts[0]?.id
          : kind === "Thinking"
            ? "English"
            : "";
      if (n && value !== undefined)
        n.stack.push({ id: String(++s.serial), kind, value });
    });
  },
  change(id: string, value?: string) {
    edit((n) => {
      const item = n.stack.find((i) => i.id === id);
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
