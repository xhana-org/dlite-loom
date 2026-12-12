import { createStore, snapshot } from "solid-js";
import {
  sample,
  addNode,
  choose,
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
} from "../../../services/bake";

import type { External } from "../../../services/external";
import type { FileData } from "../../../services/files";
const [state, update] = createStore({
  ...sample(),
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
  pick(id: string, point?: Point) {
    update((s) => {
      const previous = s.serial;
      const linking = s.session.gesture.type === "connect";
      choose(s, id);
      if (previous !== s.serial) s.revision++;
      if (point && !linking)
        transition(s.session, { type: "start", id, point });
    });
  },
  selectEdge(e: Edge) {
    work.send({ type: "edge", id: e.id, source: e.from });
  },
  remove() {
    set((s) => {
      removeSelected(s);
    });
  },
  patch(p: Patch) {
    edit((n) => {
      Object.assign(n, p);
    });
  },
  addMessage(direction: Message["direction"]) {
    set((s) => {
      const e = s.project.edges.find((edge) => edge.id === s.session.edge);
      if (e)
        e.messages.push({
          id: String(++s.serial),
          direction,
          kind: "",
          tag: "",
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
      s.project.scripts.push({ id, path: "" });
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
      else if (item) item.value = value;
    });
  },
  move(index: number, delta: number) {
    edit((n) => {
      reorder(n, index, delta);
    });
  },
};
