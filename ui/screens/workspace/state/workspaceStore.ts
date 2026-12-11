import { createStore } from "solid-js";
import {
  sample,
  addNode,
  choose,
  removeScript,
  removeSelected,
  reorder,
} from "./graph.ts";
import { transition, type Event, type Point } from "./session.ts";
import type { DocumentNode, Edge, Item, Kind } from "../../../services/bake";

const [state, set] = createStore(sample());
type Patch = Partial<Pick<DocumentNode, "name" | "path" | "model" | "body">>;
function edit(fn: (n: DocumentNode) => void) {
  set((s) => {
    const n = s.project.nodes.find((n) => n.id === s.session.document);
    if (n) fn(n);
  });
}

export const work = {
  state,
  get node() {
    return state.project.nodes.find((n) => n.id === state.session.document);
  },
  get edge() {
    return state.project.edges.find((e) => e.id === state.session.edge);
  },
  send(e: Event) {
    set((s) => {
      transition(s.session, e);
    });
  },
  add(kind: Kind) {
    set((s) => {
      addNode(s, kind);
    });
  },
  pick(id: string, point?: Point) {
    set((s) => {
      const linking = s.session.gesture.type === "connect";
      choose(s, id);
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
  language(key: "request" | "response", value: string) {
    set((s) => {
      const e = s.project.edges.find((e) => e.id === s.session.edge);
      if (e) e[key] = value;
    });
  },
  register() {
    set((s) => {
      const id = String(++s.serial);
      s.project.scripts.push({ id, path: "script-" + id });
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
