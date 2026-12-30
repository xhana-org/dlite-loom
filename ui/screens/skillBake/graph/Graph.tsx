import { anchors, height, looseCurve, nearest, ports, routes, snap, width } from "./ports";
import { isList, at, canDock, children, deletable, edgeKey, edgeOf, kindAt, kindLabel, places, references, roots, stackable, stackOnly } from "../state/graph";
import { activeHost, can, localDesktop } from "../../../services/host";
import { fileSession } from "../state/fileSession";
import { Card, dockHeight, dockIndent, type Placement } from "./Card";
import { createSignal, createEffect, onSettled, createMemo, For, Show } from "solid-js";
import { bind, register } from "../../../shared/interactions/shortcuts";
import { openMenu } from "../../../shared/interactions/contextMenu";
import { dragSource, dropArea } from "../../../shared/interactions/drag";
import { press } from "../../../shared/interactions/press";
import { GRAPH_KEYS, buildGraphCanvasMenu, buildGraphEdgeMenu, buildGraphNodeMenu, type GraphMenuHandlers } from "../../../shared/interactions/menus";
import { work as w } from "../state/workspaceStore";
import type { Point } from "../state/session";
import type { Edge, Kind } from "../../../services/bake";
import { NODE_KINDS } from "../../../shared/nodeKinds";
import { AddNodeDialog } from "./AddNodeDialog";
import { PresetMenu, SaveState } from "./PresetTools";
import Crosshair from "@lucide/solid/icons/crosshair";
import Plus from "@lucide/solid/icons/plus";
import * as css from "./Graph.css";

const session = w.state.session;

const pos = (id: string): Point => places(w.state.preset).get(id) ?? { x: 0, y: 0 };
const kind = (id: string) => kindAt(w.state.preset, id);
function rolePair(from: string, to: string) {
  return kind(from) === "Role" && kind(to) === "Role";
}
/** 툴바 '노드 추가' 창과 빈 곳 메뉴의 '노드 추가'가 같은 목록을 쓴다. 진입점은 하나뿐이라 더하지 않는다. */
const addable = () => (Object.keys(NODE_KINDS) as Kind[]).filter((kind) => !["Entry", "CommandDoc", "PluginDoc"].includes(kind));

/** Those drawn: an end that is no node here is a system role, hidden or not in this app. */
const edges = () => (w.state.preset.edges ?? []).filter(e => at(w.state.preset, e.from) && at(w.state.preset, e.to));

export function Graph(props: { edit: (id: string) => void }) {
  let svg!: SVGSVGElement;
  const [camera, setCamera] = createSignal({x:0,y:0,width:710,height:380});
  const [draft, setDraft] = createSignal<{source:string;target?:string;port?:number;from?:number;paths:string[]} | null>(null);
  const [area, setArea] = createSignal<{x:number;y:number;width:number;height:number} | null>(null);
  type Carrying =
    | { source: "existing"; card: Placement; id: string; host?: string; copy: boolean; liftedKey?: string; point: Point }
    | { source: "new"; kind: Kind; point: Point };
  type DropSlot = { host: string; before?: string; parentKey: string; root?: string; gapY: number; x: number; y: number; width: number };
  const [carrying, setCarrying] = createSignal<Carrying | null>(null);
  function box(id: string) {
    const c = carrying();
    if (c?.source === "existing" && !c.copy && c.id === id && c.host === undefined) return { ...c.point, height };
    return { ...pos(id), height };
  }
  function ends(edge: Edge) {
    return anchors(box(edge.from), box(edge.to), rolePair(edge.from, edge.to), edge.targetPort, edge.sourcePort);
  }
  function paths(edge: Edge) {
    return routes(box(edge.from), box(edge.to), rolePair(edge.from, edge.to), edge.targetPort, edge.sourcePort);
  }
  const [hovered, setHovered] = createSignal<string | null>(null);
  const [adding, setAdding] = createSignal(false);
  let addAnchor: HTMLButtonElement | undefined;
  const [notice, setNotice] = createSignal("");
  let drag: {mode:"move"|"connect"|"pan"|"wait"|"area"|"carry"|"rewire"; pointer:number; port?:number; edge?:string; end?:"from"|"to"; id?:string; host?:string; cardKey?:string; copy?:boolean; offset?:Point; additive?:boolean; clear?:boolean; tap?:string; button?:number; start:Point; client:Point; view:ReturnType<typeof camera>} | undefined;
  const [slot, setSlot] = createSignal<DropSlot>();
  const liftedKey = createMemo(() => {
    const c = carrying();
    return c?.source === "existing" ? c.liftedKey : undefined;
  });
  // Card offsets are relative to their root. Moving it only changes SVG transforms and attached wires.
  const cards = createMemo(() => {
    const lifted = liftedKey();
    const list:Placement[] = [];
    for (const root of roots(w.state.preset)) {
      let y = 0;
      function place(id:string,depth:number,host?:string,parentKey?:string) {
        if (!at(w.state.preset, id) || depth > 2) return;
        const key = parentKey ? parentKey+"/"+id : id;
        if (key === lifted) return;
        const h = depth ? dockHeight : height;
        list.push({key,id,host,parentKey,root,depth,x:depth*dockIndent,y,height:h});
        y += h+4;
        for (const child of children(w.state.preset, id)) place(child,depth+1,id,key);
      }
      place(root,0);
    }
    return list;
  }, {name:"Graph.cards"});
  function absolute(c: Placement) {
    const p = pos(c.root ?? c.id);
    return { x: p.x + c.x, y: p.y + c.y };
  }
  function bounds() {
    const list = cards().map(c => ({ ...c, ...absolute(c) }));
    return { list, byKey: new Map(list.map(c => [c.key, c])) };
  }
  const carriedCard = createMemo(() => {
    const c = carrying();
    return c?.source === "existing" ? c.card : undefined;
  }, { name: "Graph.carriedCard" });
  const carriedKind = createMemo(() => {
    const c = carrying();
    return c ? (c.source === "new" ? c.kind : kind(c.id)) : undefined;
  }, { name: "Graph.carriedKind" });
  const isCarrying = createMemo(() => carrying() !== null, { name: "Graph.isCarrying" });
  const dropBounds = createMemo(() => isCarrying() ? bounds() : null, { name: "Graph.dropBounds" });
  const touches = new Map<number, Point>();
  let pinch: { distance: number } | undefined;
  function insertion(p: Point, carried: Kind | undefined, movingId?: string, copy = false): DropSlot | undefined {
    if (!carried || !stackable(w.state.rules, carried)) return undefined;
    let best = 52 / (svg.getScreenCTM()?.a || 1);
    let parent: Placement | undefined;
    const { list, byKey } = dropBounds() ?? bounds();
    const takes = (c?: Placement) =>
      c && canDock(w.state.rules, w.state.preset, carried, c.id, copy || !movingId ? undefined : movingId) ? c : undefined;
    for (const c of list) {
      const distance = Math.hypot(Math.max(c.x-p.x,0,p.x-c.x-width+dockIndent*(c.depth ?? 0)),
        Math.max(c.y-p.y,0,p.y-c.y-c.height));
      if (distance >= best) continue;
      const withinRow = p.y > c.y + 4 && p.y < c.y + c.height - 4;
      const target = (withinRow && takes(c)) || takes(c.parentKey ? byKey.get(c.parentKey) : undefined) || takes(c);
      if (!target) continue;
      parent = target;
      best = distance;
    }
    if (!parent) return undefined;
    const before = list.find(c => c.parentKey === parent.key && c.id !== movingId && p.y < c.y+dockHeight/2);
    const next = before ?? list.find(c => c.root === parent.root && c.y > parent.y && !c.key.startsWith(parent.key+"/"));
    const last = next ? undefined : [...list].reverse().find(c => c.key === parent.key || c.key.startsWith(parent.key + "/"));
    const depth = (parent.depth ?? 0) + 1;
    const y = next ? next.y : (last ? last.y + last.height + 4 : parent.y + parent.height + 4);
    return {
      host: parent.id,
      before: before?.id,
      parentKey: parent.key,
      root: parent.root,
      gapY: next?.y ?? Infinity,
      x: parent.x + dockIndent,
      y,
      width: width - dockIndent * depth,
    };
  }
  function updateSlot(gap: DropSlot | undefined) {
    setSlot(old => old?.parentKey === gap?.parentKey && old?.before === gap?.before && old?.gapY === gap?.gapY ? old : gap);
  }
  function clearCarry() {
    setSlot(undefined);
    setCarrying(() => null);
  }
  /** 통합 노드 착지 처리 — 화면에 열린 slot() 그대로 착지시키므로 미리보기와 실제 착지가 어긋나지 않는다. */
  function commitCarry() {
    const current = carrying();
    const target = slot();
    clearCarry();
    if (!current) return;
    if (current.source === "new") {
      void w.add(current.kind, { point: current.point, host: target?.host, before: target?.before });
      return;
    }
    const done = w.dock(current.id, current.host, target?.host, current.copy, current.point, target?.before);
    const carried = kind(current.id);
    if (!done) setNotice(() => isList(carried)
      ? `${kindLabel(carried)} 노드는 역할에 하나만 붙일 수 있습니다.`
      : "이 위치에는 놓을 수 없습니다.");
  }
  function placed(c: Placement) {
    const p = absolute(c);
    const gap = slot();
    if (gap && c.root === gap.root && p.y >= gap.gapY) p.y += dockHeight + 4;
    return p;
  }
  function fit() {
    if (!svg) return;
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for (const c of bounds().list) {
      left=Math.min(left,c.x);
      top=Math.min(top,c.y);
      right=Math.max(right,c.x+width);
      bottom=Math.max(bottom,c.y+c.height);
    }
    if (!cards().length) return;
    setCamera(() => ({x:left-8,y:top-8,width:right-left+16,height:bottom-top+16}));
  }
  // Scale the view about a fixed point so the content under it stays put.
  function zoom(factor:number, at?:Point) {
    setCamera(c => {
      const width=Math.min(100000,Math.max(160,c.width*factor));
      const f=width/c.width, p=at ?? {x:c.x+c.width/2,y:c.y+c.height/2};
      return {x:p.x-(p.x-c.x)*f,y:p.y-(p.y-c.y)*f,width,height:c.height*f};
    });
  }
  const toSvg = (client: Point) => {
    const p = new DOMPoint(client.x,client.y).matrixTransform(svg.getScreenCTM()!.inverse());
    return {x:p.x,y:p.y};
  };
  const point = (e: PointerEvent | WheelEvent) => toSvg({x:e.clientX,y:e.clientY});
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    zoom(Math.exp(delta * (e.ctrlKey ? 0.01 : 0.0015)), point(e));
  }
  function spread() {
    const [a,b] = [...touches.values()];
    return a && b ? {distance:Math.hypot(a.x-b.x,a.y-b.y), center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}} : undefined;
  }
  function begin(e: PointerEvent, id?: string, host?: string, link = false) {
    viewport?.focus({ preventScroll: true });
    if (e.pointerType === "touch") {
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const two = spread();
      if (two) {
        cancelMotion();
        if (drag) w.send({ type: "cancel" });
        drag = undefined;
        setArea(() => null);
        setDraft(() => null);
        clearCarry();
        pinch = { distance: two.distance };
        return;
      }
    }
    if (drag || pinch) return;
    const start = point(e);
    const menuAt = (x: number, y: number) => {
      abort();
      if (id) w.send({ type: "select", id });
      showMenu(x, y, id);
    };
    // 터치로 빈 배경을 누르면 탭은 선택 해제, 길게 눌러 진동이 온 뒤 움직이면 화면 이동, 움직이지 않고 떼면 메뉴.
    if (e.pointerType === "touch" && !id) {
      const target = e.currentTarget as Element;
      target.setPointerCapture(e.pointerId);
      const wait = { mode: "wait" as const, pointer: e.pointerId, clear: true, start, client: { x: e.clientX, y: e.clientY }, view: camera() };
      drag = wait;
      press(e, {
        start: () => {
          if (drag !== wait || pinch) return false;
          drag = { mode: "pan", pointer: wait.pointer, start, client: wait.client, view: camera() };
        },
        end: commit => { if (!commit) abort(); },
        hold: menuAt,
      });
      return;
    }
    // 터치로 카드를 누르면 처음엔 화면 이동이다. 길게 눌러 진동이 오면 카드가 잡히고, 잡은 채 그냥 떼면 메뉴.
    if (e.pointerType === "touch" && id && !link) {
      svg.setPointerCapture(e.pointerId);
      const pan = { mode: "pan" as const, pointer: e.pointerId, tap: id, start, client: { x: e.clientX, y: e.clientY }, view: camera() };
      drag = pan;
      press(e, {
        start: () => {
          if (drag !== pan) return false;
          setCamera(() => pan.view);
          drag = undefined;
          takeCard(pan.pointer, pan.client, start, id, host, 0, false, false);
        },
        end: commit => { if (!commit) abort(); },
        hold: menuAt,
      });
      return;
    }
    // 터치 길게 누르기 = 우클릭(빈 곳). 마우스는 오른쪽 버튼이 end에서 연다.
    press(e, { hold: menuAt });
    const mod = e.ctrlKey || e.metaKey;
    // Empty canvas: plain drag pans, Ctrl/Cmd+drag selects an area (Shift adds to it).
    // On a card, Ctrl never starts an area: plain nodes move, stackable cards copy.
    const additive = e.shiftKey;
    const mode = !id ? (e.button === 0 && mod ? "area" : "pan") : e.button === 2 || link ? "connect" : "move";
    if (id && e.button !== 0 && e.button !== 2) return;
    if (id && mode === "move") {
      takeCard(e.pointerId, { x: e.clientX, y: e.clientY }, start, id, host, e.button, mod, additive);
      return;
    }
    if (id && mode === "connect") {
      e.preventDefault();
      w.send({ type: "select", id });
    }
    if (e.button === 1) e.preventDefault();
    svg.setPointerCapture(e.pointerId);
    // A press on the connection ring starts from the port nearest to it.
    const port = link && id ? nearest(box(id), start) : undefined;
    drag = { mode, pointer: e.pointerId, id, port, additive, clear: !id && e.button === 0 && mode === "pan",
      button: e.button, start, client: { x: e.clientX, y: e.clientY }, view: camera() };
  }
  /** 카드를 잡는다 — 마우스는 누르자마자, 터치는 길게 누른 뒤. Ctrl+드래그는 복제(진입·시스템 제외), 쌓이는 카드는 들어 옮기고, 나머지는 제자리에서 끈다. */
  function takeCard(pointer: number, client: Point, start: Point, id: string, host: string | undefined,
    button: number, copy: boolean, additive: boolean) {
    const card = cards().find(c => c.id === id && c.host === host);
    const canCopy = copy && deletable(id);
    if (card && !additive && (canCopy || stackable(w.state.rules, kind(id))) &&
        !(session.selected.length > 1 && session.selected.includes(id))) {
      if (!canCopy) w.pick(id);
      svg.setPointerCapture(pointer);
      const origin = absolute(card);
      drag = { mode: "carry", pointer, id, host, cardKey: card.key, copy: canCopy, offset: { x: start.x - origin.x, y: start.y - origin.y },
        button, start, client, view: camera() };
      return;
    }
    if (additive) { w.pick(id, undefined, true); return; }
    w.pick(id, start);
    svg.setPointerCapture(pointer);
    drag = { mode: "move", pointer, id, button, start, client, view: camera() };
  }
  // Grabbing an arrow end lifts it: drop on a node to reconnect, on empty canvas to detach.
  function grab(e: PointerEvent, edge: Edge, end: "from" | "to") {
    if (drag || pinch || e.button !== 0) return;
    e.stopPropagation();
    viewport?.focus({ preventScroll: true });
    w.selectEdge(edge);
    svg.setPointerCapture(e.pointerId);
    drag = { mode: "rewire", pointer: e.pointerId, edge: edgeKey(edge), end, id: end === "to" ? edge.from : edge.to,
      start: point(e), client: { x: e.clientX, y: e.clientY }, view: camera() };
  }
  function rewireDraft(e: PointerEvent, edge: Edge, end: "from" | "to", fixed: string) {
    const { target, port } = destination(e, fixed);
    const p = point(e);
    if (!target) {
      const anchor = end === "to" ? ends(edge).start : ends(edge).end;
      return { source: fixed, paths: [end === "to" ? looseCurve(box(fixed), p) : "M " + p.x + " " + p.y + " L " + anchor.x + " " + anchor.y] };
    }
    const [from, to] = end === "to" ? [fixed, target] : [target, fixed];
    const duplex = rolePair(from, to);
    const [targetPort, sourcePort] = end === "to" ? [port, edge.sourcePort] : [edge.targetPort, port];
    return { source: fixed, target, port, paths: routes(box(from), box(to), duplex, targetPort, sourcePort) };
  }
  function destination(e: PointerEvent, source: string) {
    const hit = document.elementFromPoint(e.clientX,e.clientY);
    const target = hit?.closest("[data-node]")?.getAttribute("data-node");
    if (!target || target === source || !svg.contains(hit)) return {};
    // A list never joins by a connection, and an edge meets a card that stands on its own.
    if (stackOnly(w.state.rules, kind(target)) || stackOnly(w.state.rules, kind(source))) return {};
    if (!roots(w.state.preset).includes(target)) return {};
    const port = rolePair(source,target) ? undefined : snap(box(target),point(e));
    return {target,port};
  }
  let motionFrame: number | undefined;
  let pendingMotion: PointerEvent | undefined;
  function cancelMotion() {
    if (motionFrame !== undefined) cancelAnimationFrame(motionFrame);
    motionFrame = undefined;
    pendingMotion = undefined;
  }
  onSettled(() => cancelMotion);
  function motion(e: PointerEvent) {
    if (touches.has(e.pointerId)) {
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const two = spread();
      if (pinch && two) {
        zoom(pinch.distance / Math.max(1,two.distance), toSvg(two.center));
        pinch.distance = two.distance;
        return;
      }
    }
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.mode === "move" || drag.mode === "carry") {
      pendingMotion = e;
      if (motionFrame === undefined) motionFrame = requestAnimationFrame(() => {
        motionFrame = undefined;
        const latest = pendingMotion;
        pendingMotion = undefined;
        if (latest) updateMotion(latest);
      });
    } else updateMotion(e);
  }
  function updateMotion(e: PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const dx = e.clientX - drag.client.x, dy = e.clientY - drag.client.y;
    if (drag.mode === "pan") {
      if (drag.tap && Math.hypot(dx, dy) > 4) drag.tap = undefined;
      const v = drag.view, scale = svg.getScreenCTM()!.a;
      setCamera({ ...v, x: v.x - dx / scale, y: v.y - dy / scale });
    } else if (drag.mode === "area") {
      const p = point(e), s = drag.start;
      setArea(() => ({x:Math.min(p.x,s.x),y:Math.min(p.y,s.y),width:Math.abs(p.x-s.x),height:Math.abs(p.y-s.y)}));
    } else if (drag.mode === "move") {
      w.send({ type: "move", point: point(e) });
    } else if (drag.mode === "rewire" && drag.id && drag.end && Math.hypot(dx, dy) > 4) {
      const edge = edgeOf(w.state.preset, drag.edge);
      if (edge) setDraft(rewireDraft(e, edge, drag.end, drag.id));
    } else if (drag.mode === "carry" && drag.id && drag.offset && Math.hypot(dx, dy) > 4) {
      const { id, host, cardKey, copy, offset } = drag;
      const p = point(e);
      setCarrying(old => ({
        source: "existing",
        card: old?.source === "existing" ? old.card : { key: "carry", id, x: 0, y: 0, height: host === undefined ? height : dockHeight },
        id,
        host,
        copy: !!copy,
        liftedKey: copy ? undefined : cardKey,
        point: { x: p.x - offset.x, y: p.y - offset.y },
      }));
      updateSlot(insertion(p, kind(id), id, !!copy));
    } else if (drag.id && Math.hypot(dx, dy) > 4) {
      const source = drag.id;
      const { target,port } = destination(e,source);
      const paths = target
        ? routes(box(source),box(target),rolePair(source,target),port,drag.port)
        : [looseCurve(box(source),point(e),drag.port)];
      setDraft({source,target,port,from:drag.port,paths});
    }
  }
  function end(e: PointerEvent, cancel = false) {
    touches.delete(e.pointerId);
    if (pinch) {
      if (touches.size < 2) pinch = undefined;
      return;
    }
    if (!drag || drag.pointer !== e.pointerId) return;
    if (!cancel && drag.mode === "move" && pendingMotion) updateMotion(e);
    cancelMotion();
    const moved = Math.hypot(e.clientX - drag.client.x, e.clientY - drag.client.y) > 4;
    if (!cancel && drag.mode === "connect" && drag.id && moved) {
      const { target,port } = destination(e,drag.id);
      if (target) w.connect(drag.id,target,port,drag.port);
    }
    if (drag.mode === "carry" && drag.id && !cancel) {
      if (!moved && drag.copy) w.pick(drag.id, undefined, true);
      else if (moved) commitCarry();
    }
    if (drag.clear && !moved && !cancel) w.send({ type: "clear" });
    if (drag.tap && !moved && !cancel) w.pick(drag.tap);
    if (drag.mode === "rewire" && drag.edge && drag.end && drag.id && moved && !cancel) {
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-node]");
      const { target, port } = destination(e, drag.id);
      if (!hit || !svg.contains(hit)) w.detach(drag.edge);
      else if (!target || !w.rewire(drag.edge, drag.end, target, port))
        setNotice(() => "이 노드에는 연결할 수 없습니다.");
    }
    if (drag.mode === "area" && !cancel) {
      const r = area();
      const hits = !moved || !r ? [] : [...new Set(bounds().list.filter(b =>
        b.x < r.x + r.width && b.x + width > r.x && b.y < r.y + r.height && b.y + b.height > r.y,
      ).map(b => b.id))];
      if (drag.additive) w.area([...new Set([...session.selected, ...hits])]);
      else if (moved) w.area(hits);
      else w.send({ type: "clear" });
    }
    // 오른쪽 버튼을 움직이지 않고 떼면 메뉴 — 끌면 연결(노드)·화면 이동(빈 곳)이다. 그래서
    // contextmenu 이벤트(OS마다 누를 때/뗄 때로 갈린다)가 아니라 여기서 연다.
    const menu = !cancel && !moved && drag.button === 2;
    const id = drag.id;
    const mode = drag.mode;
    drag = undefined;
    clearCarry();
    setArea(() => null);
    setDraft(() => null);
    if (mode !== "area" && mode !== "carry" && mode !== "rewire") w.send({ type: cancel ? "cancel" : "end" });
    if (menu) showMenu(e.clientX, e.clientY, id);
  }
  /** 진행 중인 누르기를 아무 효과 없이 거둔다 — 길게 누르기가 메뉴로 넘어갈 때. */
  function abort() {
    if (!drag) return;
    cancelMotion();
    const mode = drag.mode;
    drag = undefined;
    clearCarry();
    setArea(() => null);
    setDraft(() => null);
    if (mode !== "area" && mode !== "carry" && mode !== "rewire") w.send({ type: "cancel" });
  }
  function add(kind: Kind) {
    void w.add(kind).then(() => requestAnimationFrame(fit));
  }
  let cancelAddDrag: (() => void) | undefined;
  onSettled(() => () => cancelAddDrag?.());
  function beginAddDrag(kind: Kind, down: PointerEvent) {
    cancelAddDrag?.();
    const pointerId = down.pointerId;
    const startX = down.clientX, startY = down.clientY;
    let active = false;
    const inCanvas = (x: number, y: number) => {
      const r = svg.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onCancel, true);
      window.removeEventListener("keydown", onKey, true);
      cancelAddDrag = undefined;
    };
    const reset = () => {
      cleanup();
      clearCarry();
    };
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!active) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) <= 5) return;
        active = true;
        setAdding(() => false);
      }
      ev.preventDefault();
      if (!inCanvas(ev.clientX, ev.clientY)) {
        clearCarry();
        return;
      }
      const p = toSvg({ x: ev.clientX, y: ev.clientY });
      setCarrying(() => ({ source: "new", kind, point: { x: p.x - width / 2, y: p.y - height / 2 } }));
      updateSlot(insertion(p, kind));
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dropped = active;
      cleanup();
      if (!dropped || !inCanvas(ev.clientX, ev.clientY)) { clearCarry(); return; }
      commitCarry();
    };
    const onCancel = (ev: PointerEvent) => { if (ev.pointerId === pointerId) reset(); };
    const onKey = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); reset(); } };
    cancelAddDrag = reset;
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onCancel, true);
    window.addEventListener("keydown", onKey, true);
  }
  const menuHandlers: GraphMenuHandlers = {
    edit: (id) => props.edit(id),
    remove: () => w.remove(),
    exportNode: (id) => void fileSession.exportNode(id),
    add,
    selectAll: () => w.selectAll(),
    fit: () => fit(),
    zoomIn: () => zoom(0.8),
    zoomOut: () => zoom(1.25),
  };
  function showMenu(x: number, y: number, id?: string) {
    openMenu(x, y, id
      ? buildGraphNodeMenu({ id, fixed: !deletable(id), native: localDesktop, handlers: menuHandlers })
      : buildGraphCanvasMenu({ kinds: addable(), handlers: menuHandlers }));
  }
  function edgeMenu(x: number, y: number, edge: Edge) {
    w.selectEdge(edge);
    openMenu(x, y, buildGraphEdgeMenu({ handlers: menuHandlers }));
  }
  const [focused, setFocused] = createSignal(false);
  createEffect(() => focused(), (inScope) => {
    if (!inScope) return;
    // 키 목록은 메뉴 단축키 안내와 같은 표(GRAPH_KEYS)를 읽고, 동작은 메뉴와 같은 핸들러다.
    return register({
      ...bind(GRAPH_KEYS.remove, menuHandlers.remove),
      ...bind(GRAPH_KEYS.cancel, () => w.send({ type: "clear" })),
      ...bind(GRAPH_KEYS.selectAll, menuHandlers.selectAll),
      ...bind(GRAPH_KEYS.zoomIn, menuHandlers.zoomIn),
      ...bind(GRAPH_KEYS.zoomOut, menuHandlers.zoomOut),
      ...bind(GRAPH_KEYS.fit, menuHandlers.fit),
    });
  });
  onSettled(() => {
    viewport?.addEventListener("wheel", wheel, { passive: false });
    return () => viewport?.removeEventListener("wheel", wheel);
  });
  onSettled(() => { fit(); });
  let viewport: HTMLDivElement | undefined;
  const presetName = () => w.state.preset.name || w.presetKey();
  return (
    <>
      <div class={css.canvas} ref={el => {
        viewport = el;
        dropArea(el, "graphCanvas", {
          over: (item, pt) => {
            if (item.kind === "preset") return item.id === w.presetKey() ? null : el.getBoundingClientRect();
            if (!item.id.startsWith("new:")) return null;
            const k = item.id.slice(4) as Kind;
            const p = toSvg(pt);
            setCarrying(() => ({ source: "new", kind: k, point: { x: p.x - width / 2, y: p.y - height / 2 } }));
            updateSlot(insertion(p, k));
            return new DOMRect(0, 0, 0, 0);
          },
          drop: (item) => {
            if (item.kind === "preset") { void fileSession.openPreset(item.id); return; }
            commitCarry();
          },
        });
      }} tabindex={-1}
        onFocusIn={() => setFocused(true)}
        onFocusOut={e => { if (!viewport?.contains(e.relatedTarget as Node | null)) setFocused(false); }}>
        <div class={css.toolbar}>
          <span
            class={css.presetTitle}
            data-draggable={can("manage") ? "" : undefined}
            data-tip={can("manage") ? "워크스페이스로 끌어 적용" : undefined}
            onPointerDown={e => {
              if (!activeHost.canNow("manage") || !e.isPrimary) return;
              const el = e.currentTarget as HTMLElement;
              dragSource(e, { kind: "preset", id: w.presetKey() }, { copy: () => el });
            }}
          >
            {presetName()}
          </span>
          <span class={css.grow} />
          <div class={css.actions}>
            <div class={css.addWrap}>
              <button ref={addAnchor} class={css.tool} aria-label="노드 추가" aria-haspopup="menu" aria-expanded={adding() ? "true" : "false"}
                onClick={() => setAdding(open => !open)}>
                <Plus /><span class={css.toolLabel}>노드 추가</span>
              </button>
              <Show when={adding()}>
                <AddNodeDialog kinds={addable()} anchor={addAnchor} add={menuHandlers.add}
                  onDragStart={beginAddDrag} close={() => setAdding(() => false)} />
              </Show>
            </div>
            <PresetMenu tool={css.tool} />
          </div>
        </div>
        <svg
          ref={svg} width="100%" height="100%"
          viewBox={[camera().x,camera().y,camera().width,camera().height].join(" ")}
          class={css.svg}
          onContextMenu={e => e.preventDefault()}
          onLostPointerCapture={e => end(e,true)}
          onPointerMove={motion}
          onPointerUp={e => end(e)}
          onPointerCancel={e => end(e,true)}
          onTouchMove={e => { if (drag && drag.mode !== "wait") e.stopPropagation(); }}
          onPointerDown={e => { if (e.target === e.currentTarget) begin(e); }}
        >
          <defs>
            <marker
              id="tip"
              markerWidth="6"
              markerHeight="6"
              refX="6"
              refY="3"
              orient="auto-start-reverse"
            >
              <path d="M0 0 L6 3 L0 6Z" fill="context-stroke" />
            </marker>
          </defs>
          <For each={edges()} keyed={edgeKey}>
            {(edge) => (
              <g
                class={css.wire}
                data-active={session.edge === edgeKey(edge()) ? "true" : "false"}
                onPointerEnter={() => setHovered(() => edgeKey(edge()))}
                onPointerLeave={() => setHovered(h => h === edgeKey(edge()) ? null : h)}
                onClick={() => w.selectEdge(edge())}
                onContextMenu={e => { e.preventDefault(); edgeMenu(e.clientX, e.clientY, edge()); }}
                onPointerDown={e => press(e, { hold: (x, y) => edgeMenu(x, y, edge()) })}
              >
                <For each={paths(edge())} keyed={false}>
                  {line => {
                    const dashed = () => references(w.state.rules, w.state.preset, edge());
                    return <>
                      <path d={line()} stroke="transparent" stroke-width={rolePair(edge().from,edge().to) ? 36 : 18}/>
                      <path d={line()} stroke="currentColor" stroke-width="1.1"
                        stroke-dasharray={dashed() ? "6 4" : "none"}
                        marker-start={dashed() ? "url(#tip)" : undefined}
                        marker-end="url(#tip)"/>
                    </>;
                  }}
                </For>
              </g>
            )}
          </For>
          <For each={cards()} keyed={(c) => c.key}>
            {(card) => (
              <Card card={card()} position={placed(card())} shifting={isCarrying()} connecting={!!draft()} onPointerDown={e => begin(e, card().id, card().host)}
                onConnect={card().host || stackOnly(w.state.rules, kind(card().id)) ? undefined : e => begin(e, card().id, card().host, true)}
                activePort={draft()?.source === card().id && !card().host ? draft()?.from : undefined}
                onDblClick={() => props.edit(card().id)}/>
            )}
          </For>
          <Show when={slot()}>{s =>
            <rect class={css.slot({ tone: NODE_KINDS[carriedKind() ?? "Skill"].tone })}
              x={s().x} y={s().y} width={s().width} height={dockHeight} rx="8" />
          }</Show>
          {/* Arrow-end handles sit above the cards so a card never hides them. */}
          <For each={edges()} keyed={edgeKey}>
            {(edge) => (
              <g class={css.handles}
                data-active={session.edge === edgeKey(edge()) || hovered() === edgeKey(edge()) ? "true" : "false"}
                onPointerEnter={() => setHovered(() => edgeKey(edge()))}
                onPointerLeave={() => setHovered(h => h === edgeKey(edge()) ? null : h)}>
                <For each={[["from", ends(edge()).start], ["to", ends(edge()).end]] as const} keyed={false}>
                  {handle => <g onPointerDown={e => grab(e, edge(), handle()[0])}>
                    <circle class={css.handleHit} cx={handle()[1].x} cy={handle()[1].y} r="11"/>
                    <circle class={css.handle} cx={handle()[1].x} cy={handle()[1].y} r="2.5"/>
                  </g>}
                </For>
              </g>
            )}
          </For>
          <Show when={carriedCard()} keyed>{card => <Card card={card} position={carrying()?.point ?? card} ghost/>}</Show>
          <Show when={carrying()?.source === "new" ? (carrying() as Extract<Carrying, { source: "new" }>).kind : undefined} keyed>{k => {
            const { icon: Icon, label, tone } = NODE_KINDS[k];
            return (
              <g class={css.placing({ tone })} transform={`translate(${carrying()?.point.x ?? 0} ${carrying()?.point.y ?? 0})`}>
                <rect data-frame="" width={width} height={height} rx="10" />
                <rect data-bar="" x={3} y={12} width={3} height={height - 24} rx={1.5} />
                <Icon x={14} y={13} size={13} aria-hidden="true" />
                <text x={32} y={24}>{label}</text>
              </g>
            );
          }}</Show>
          <Show when={area()}>{r =>
            <rect class={css.area} x={r().x} y={r().y} width={r().width} height={r().height}/>}
          </Show>
          <Show when={draft()}>{active => <>
            <Show when={active().target}>{target =>
              <Show when={active().port !== undefined}>
                <g class={css.ports}>
                  <circle cx={ports(box(target()))[active().port!]?.x}
                    cy={ports(box(target()))[active().port!]?.y} r="2.5" data-snap="true"/>
                </g>
              </Show>}
            </Show>
            <For each={active().paths} keyed={false}>{line =>
              <path class={css.draft} d={line()} fill="none"
                marker-start={active().target && !rolePair(active().source, active().target!) ? "url(#tip)" : undefined}
                marker-end="url(#tip)"/>
            }</For>
          </>}</Show>
        </svg>
        <SaveState />
        <button class={css.fit} aria-label="전체 노드를 중앙에 맞추기" data-tip="전체 노드를 중앙에 맞추기" onClick={fit}><Crosshair /></button>
      </div>
      <div class={[css.status, css.muted]}>
        <span role="status">{notice()}</span>
        <span class={css.tips}>Ctrl+드래그로 복사 · Ctrl+드래그 다중 선택 · 노드 가장자리를 끌어 연결</span>
      </div>
    </>
  );
}
