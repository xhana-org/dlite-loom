export type Point = { x: number; y: number };
export type Session = {
  positions: Record<string, Point>;
  document: string;
  edge?: string;
  mode: "edit" | "preview";
  gesture:
    | { type: "idle" }
    | { type: "connect"; source: string }
    | { type: "move"; id: string; start: Point; origin: Point };
};

export type Event =
  | { type: "select"; id: string }
  | { type: "edge"; id: string; source: string }
  | { type: "edit" | "preview" | "connect" | "cancel" | "end" }
  | { type: "start"; id: string; point: Point }
  | { type: "move"; point: Point };

export function transition(s: Session, e: Event) {
  const g = s.gesture;
  switch (e.type) {
    case "select":
    case "edge":
      s.document = e.type === "edge" ? e.source : e.id;
      s.edge = e.type === "edge" ? e.id : undefined;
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
      const origin = s.positions[e.id];
      if (origin && g.type === "idle")
        s.gesture = {
          type: "move",
          id: e.id,
          start: e.point,
          origin: { ...origin },
        };
      break;
    }
    case "move":
      if (g.type === "move")
        s.positions[g.id] = {
          x: Math.max(0, g.origin.x + e.point.x - g.start.x),
          y: Math.max(0, g.origin.y + e.point.y - g.start.y),
        };
      break;
    case "cancel":
      if (g.type === "move") s.positions[g.id] = { ...g.origin };
      s.gesture = { type: "idle" };
      break;
    case "end":
      if (g.type === "move") s.gesture = { type: "idle" };
  }
}
