import type { Point } from "../state/session.ts";

export const width = 164;
export const height = 68;
export type Box = Point & { height: number };
type Port = Point & { nx: number; ny: number };

export function ports(box: Box): Port[] {
  const { x, y, height: h } = box;
  const ratios = [0.25, 0.5, 0.75];
  return [
    ...ratios.map(t => ({ x:x+width*t, y, nx:0, ny:-1 })),
    ...ratios.map(t => ({ x:x+width, y:y+h*t, nx:1, ny:0 })),
    ...ratios.map(t => ({ x:x+width*t, y:y+h, nx:0, ny:1 })),
    ...ratios.map(t => ({ x, y:y+h*t, nx:-1, ny:0 })),
  ];
}

export function snap(box: Box, point: Point) {
  let distance = 12;
  let index: number | undefined;
  ports(box).forEach((p,i) => {
    const d = Math.hypot(p.x-point.x, p.y-point.y);
    if (d < distance) { distance = d; index = i; }
  });
  return index;
}

function facing(a: Box, b: Box) {
  const dx = b.x - a.x;
  const dy = b.y - a.y + (b.height - a.height)/2;
  const vertical = Math.abs(dy) - (a.height+b.height)/2 > Math.abs(dx) - width;
  const side = vertical ? (dy > 0 ? 6 : 0) : (dx > 0 ? 3 : 9);
  const offset = vertical ? dx/width : dy/a.height;
  return side + (Math.abs(offset) < 0.18 ? 1 : offset > 0 ? 2 : 0);
}

function curve(a:Port,b:Port) {
  const dx = b.x-a.x, dy = b.y-a.y;
  const distance = Math.hypot(dx,dy);
  const bend = Math.min(160,Math.max(8,distance*0.45));
  const normal = Math.abs(a.nx) ? {x:0,y:1} : {x:1,y:0};
  const bow = Math.min(12,distance/6) * (Math.abs(dx*a.ny+dy*a.nx)<12 ? 1 : 0);
  const cp = (p: Port) => [p.x+p.nx*bend+normal.x*bow, p.y+p.ny*bend+normal.y*bow].join(" ");
  return "M "+a.x+" "+a.y+" C "+cp(a)+" "+cp(b)+" "+b.x+" "+b.y;
}

// Approach a manually selected far-side port from outside its card.
function around(start: Port, end: Port, b: Box) {
  const horizontal = end.nx !== 0;
  const near = horizontal
    ? start.y <= b.y + b.height/2
    : start.x <= b.x + width/2;
  const margin = 26;
  const cross = horizontal
    ? b.y + (near ? -margin : b.height + margin)
    : b.x + (near ? -margin : width + margin);
  const outside = horizontal
    ? {x:end.x + end.nx*margin, y:cross}
    : {x:cross, y:end.y + end.ny*margin};
  const before = horizontal
    ? {x:end.x - end.nx*(width + margin), y:cross}
    : {x:cross, y:end.y - end.ny*(b.height + margin)};
  const lead = {x:start.x+start.nx*margin,y:start.y+start.ny*margin};
  const tail = {x:end.x+end.nx*margin,y:end.y+end.ny*margin};
  const incoming = (start.x-end.x)*end.nx + (start.y-end.y)*end.ny;
  const points = [start,lead];
  if (incoming < -(horizontal ? width : b.height)) points.push(before);
  points.push(outside,tail,end);
  let path = "M "+start.x+" "+start.y;
  for (let i=1; i<points.length-1; i++) {
    const p=points[i]!;
    const toward = (q:Point) => {
      const dx=q.x-p.x,dy=q.y-p.y;
      const t=Math.min(0.5,22/Math.max(1,Math.hypot(dx,dy)));
      return (p.x+t*dx)+" "+(p.y+t*dy);
    };
    path+=" L "+toward(points[i-1]!)+" Q "+p.x+" "+p.y+" "+toward(points[i+1]!);
  }
  return path+" L "+end.x+" "+end.y;
}

const LANE = 2.5;

function center(box: Box): Point {
  return { x: box.x + width / 2, y: box.y + box.height / 2 };
}

/** Point where the ray from `origin` (inside `box`) in unit direction `(ux, uy)` exits `box`. */
function exitBox(box: Box, origin: Point, ux: number, uy: number): Point {
  const tx = ux > 0 ? (box.x + width - origin.x) / ux : ux < 0 ? (box.x - origin.x) / ux : Infinity;
  const ty = uy > 0 ? (box.y + box.height - origin.y) / uy : uy < 0 ? (box.y - origin.y) / uy : Infinity;
  const t = Math.max(0, Math.min(tx, ty));
  return { x: origin.x + ux * t, y: origin.y + uy * t };
}

// One lane of a center-to-center duplex pair, offset perpendicularly and clipped flush to each card's border.
function lane(from: Box, to: Box) {
  const cf = center(from), ct = center(to);
  const dx = ct.x - cf.x, dy = ct.y - cf.y, length = Math.hypot(dx, dy);
  if (length < 1e-6) return "M " + cf.x + " " + cf.y + " L " + ct.x + " " + ct.y;
  const ux = dx / length, uy = dy / length;
  const ox = uy * LANE, oy = -ux * LANE;
  const p1 = exitBox(from, { x: cf.x + ox, y: cf.y + oy }, ux, uy);
  const p2 = exitBox(to, { x: ct.x + ox, y: ct.y + oy }, -ux, -uy);
  return "M " + p1.x + " " + p1.y + " L " + p2.x + " " + p2.y;
}

/** Closest port to a point, for presses on a card's connection ring. */
export function nearest(box: Box, point: Point) {
  let best = 0, distance = Infinity;
  ports(box).forEach((p,i) => {
    const d = Math.hypot(p.x-point.x, p.y-point.y);
    if (d < distance) { distance = d; best = i; }
  });
  return best;
}

// Role pairs aim center-to-center (clipped at card borders); other edges use ports.
export function anchors(a:Box,b:Box,duplex:boolean,targetPort?:number,sourcePort?:number) {
  if (duplex) {
    const ca = center(a), cb = center(b);
    const dx = cb.x - ca.x, dy = cb.y - ca.y, length = Math.hypot(dx, dy);
    if (length < 1e-6) return { start: { ...ca, nx: 0, ny: 0 }, end: { ...cb, nx: 0, ny: 0 } };
    const ux = dx / length, uy = dy / length;
    return {
      start: { ...exitBox(a, ca, ux, uy), nx: ux, ny: uy },
      end: { ...exitBox(b, cb, -ux, -uy), nx: -ux, ny: -uy },
    };
  }
  const start = ports(a)[sourcePort !== undefined ? sourcePort : facing(a,b)]!;
  const end = ports(b)[targetPort !== undefined ? targetPort : facing(b,a)]!;
  return { start, end };
}

export function routes(a:Box,b:Box,duplex:boolean,targetPort?:number,sourcePort?:number) {
  if (duplex) return [lane(a,b), lane(b,a)];
  const { start, end } = anchors(a,b,false,targetPort,sourcePort);
  if (targetPort !== undefined &&
      (start.x-end.x)*end.nx+(start.y-end.y)*end.ny < 0) {
    return [around(start,end,b)];
  }
  return [curve(start,end)];
}

export function looseCurve(a: Box, cursor:Point, sourcePort?:number) {
  const start = ports(a)[sourcePort ?? facing(a,{x:cursor.x-width/2,y:cursor.y,height:0})]!
  return curve(start,{...cursor,nx:-start.nx,ny:-start.ny});
}
