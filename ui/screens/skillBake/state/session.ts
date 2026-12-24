export type Point = { x: number; y: number };
/** Where the cards a gesture moves stand: read and written in the preset itself. */
export type Places = { get(id: string): Point | undefined; set(id: string, point: Point): void };
export type Session = {
  /** The node open in the editor, by path. */
  document: string;
  /** The command document open in the editor (`commands.<id>`); it counts only while a command list is the document. */
  page?: string;
  selected: string[];
  edge?: string;
  mode: "edit" | "preview";
  gesture:
    | { type: "idle" }
    | { type: "connect"; source: string }
    | { type: "move"; start: Point; origins: Record<string, Point> };
};

export type Event =
  | { type: "select"; id: string }
  | { type: "page"; id: string }
  | { type: "edge"; id: string; source: string }
  | { type: "area"; ids: string[] }
  | { type: "toggle"; id: string }
  | { type: "edit" | "preview" | "connect" | "cancel" | "end" | "clear" }
  | { type: "start"; id: string; point: Point }
  | { type: "move"; point: Point };

export function transition(s: Session, e: Event, places?: Places) {
  const g = s.gesture;
  switch (e.type) {
    case "page":
      s.page = e.id;
      break;
    case "select":
    case "edge":
      s.document = e.type === "edge" ? e.source : e.id;
      s.selected = e.type === "edge" || !e.id ? [] : [e.id];
      s.edge = e.type === "edge" ? e.id : undefined;
      s.gesture = { type: "idle" };
      break;
    case "area":
      s.selected = [...e.ids];
      if (e.ids[0] && !e.ids.includes(s.document)) s.document = e.ids[0];
      s.edge = undefined;
      s.gesture = { type: "idle" };
      break;
    case "toggle":
      s.selected = s.selected.includes(e.id)
        ? s.selected.filter((id) => id !== e.id)
        : [...s.selected, e.id];
      if (s.selected.includes(e.id)) s.document = e.id;
      else if (s.selected[0]) s.document = s.selected[0];
      s.edge = undefined;
      break;
    case "clear":
      s.selected = [];
      s.edge = undefined;
      s.gesture = { type: "idle" };
      break;
    case "preview":
    case "edit":
      s.mode = e.type;
      s.gesture = { type: "idle" };
      break;
    case "connect":
      if (s.document && g.type === "idle")
        s.gesture = { type: "connect", source: s.document };
      break;
    case "start": {
      if (g.type !== "idle" || !places?.get(e.id)) break;
      // Pressing a member of a multi-selection drags the whole group.
      const ids = s.selected.includes(e.id) ? s.selected : [e.id];
      const origins: Record<string, Point> = {};
      for (const id of ids) {
        const p = places.get(id);
        if (p) origins[id] = { ...p };
      }
      s.gesture = { type: "move", start: e.point, origins };
      break;
    }
    case "move":
      if (g.type === "move")
        for (const [id, origin] of Object.entries(g.origins))
          places?.set(id, { x: origin.x + e.point.x - g.start.x, y: origin.y + e.point.y - g.start.y });
      break;
    case "cancel":
      if (g.type === "move")
        for (const [id, origin] of Object.entries(g.origins)) places?.set(id, origin);
      s.gesture = { type: "idle" };
      break;
    case "end":
      if (g.type === "move") s.gesture = { type: "idle" };
  }
}
