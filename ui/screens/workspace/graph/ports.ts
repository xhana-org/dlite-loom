import type { Point } from "../state/session.ts";

export const width = 164;
export const height = (items: number) => 68 + 22 * items;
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

function facing(a: Box, b: Box, middle: boolean) {
  const dx = b.x - a.x;
  const dy = b.y - a.y + (b.height - a.height)/2;
  const vertical = Math.abs(dy) - (a.height+b.height)/2 > Math.abs(dx) - width;
  const side = vertical ? (dy > 0 ? 6 : 0) : (dx > 0 ? 3 : 9);
  const offset = vertical ? dx/width : dy/a.height;
  return side + (middle || Math.abs(offset) < 0.18 ? 1 : offset > 0 ? 2 : 0);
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

// Two parallel straight lanes, each offset to its own side of the shared axis.
function straight(a:Point,b:Point) {
  const dx = b.x-a.x, dy = b.y-a.y, length = Math.max(1,Math.hypot(dx,dy));
  const x = dy/length*5, y = -dx/length*5;
  return "M "+(a.x+x)+" "+(a.y+y)+" L "+(b.x+x)+" "+(b.y+y);
}

/** The two card points an edge leaves from and arrives at. */
/** Closest port to a point, for presses on a card's connection ring. */
export function nearest(box: Box, point: Point) {
  let best = 0, distance = Infinity;
  ports(box).forEach((p,i) => {
    const d = Math.hypot(p.x-point.x, p.y-point.y);
    if (d < distance) { distance = d; best = i; }
  });
  return best;
}

// Role pairs always face each other; other edges honour manually chosen ports.
export function anchors(a:Box,b:Box,duplex:boolean,targetPort?:number,sourcePort?:number) {
  const start = ports(a)[(!duplex && sourcePort !== undefined) ? sourcePort : facing(a,b,duplex)]!;
  const end = ports(b)[(!duplex && targetPort !== undefined) ? targetPort : facing(b,a,duplex)]!;
  return { start, end };
}

export function routes(a:Box,b:Box,duplex:boolean,targetPort?:number,sourcePort?:number) {
  const { start, end } = anchors(a,b,duplex,targetPort,sourcePort);
  if (!duplex && targetPort !== undefined &&
      (start.x-end.x)*end.nx+(start.y-end.y)*end.ny < 0) {
    return [around(start,end,b)];
  }
  return duplex ? [straight(start,end),straight(end,start)] : [curve(start,end)];
}

export function looseCurve(a: Box, cursor:Point, sourcePort?:number) {
  const start = ports(a)[sourcePort ?? facing(a,{x:cursor.x-width/2,y:cursor.y,height:0},false)]!;
  return curve(start,{...cursor,nx:-start.nx,ny:-start.ny});
}
