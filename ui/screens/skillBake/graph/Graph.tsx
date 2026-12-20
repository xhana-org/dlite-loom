import { anchors, height, looseCurve, nearest, ports, routes, snap, width } from "./ports";
import { cardItems, canDock, deletable, edgeKey, edgeOf, kindLabel, references, stackable } from "../state/graph";
import { Card, dockHeight, dockIndent, type Placement } from "./Card";
import { inspectFiles, watchDrop } from "../../../services/external";
import { createSignal, createEffect, onSettled, createMemo, For, Show } from "solid-js";
import { bind, register } from "../../../shared/interactions/shortcuts";
import { openMenu } from "../../../shared/interactions/contextMenu";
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

const session = w.state.session,
  project = w.state.project;

const pos = (id: string): Point => session.positions[id] ?? { x: 0, y: 0 };
function node(id: string) {
  return project.nodes.find(n => n.id === id);
}
function box(id: string) {
  return { ...pos(id), height: height(cardItems(node(id)).length) };
}
function rolePair(from: string, to: string) {
  return node(from)?.kind === "Role" && node(to)?.kind === "Role";
}
function ends(edge: Edge) {
  return anchors(box(edge.from), box(edge.to), rolePair(edge.from,edge.to), edge.targetPort, edge.sourcePort);
}
/** 툴바 '노드 추가' 창과 빈 곳 메뉴의 '노드 추가'가 같은 목록을 쓴다. 진입점은 하나뿐이라 더하지 않는다. */
const addable = () => (Object.keys(NODE_KINDS) as Kind[]).filter((kind) => kind !== "Entry");
function paths(edge: Edge) {
  return routes(box(edge.from), box(edge.to), rolePair(edge.from,edge.to), edge.targetPort, edge.sourcePort);
}

export function Graph(props: { edit: (id: string) => void }) {
  let svg!: SVGSVGElement;
  const [camera, setCamera] = createSignal({x:0,y:0,width:710,height:380});
  const [draft, setDraft] = createSignal<{source:string;target?:string;port?:number;from?:number;paths:string[]} | null>(null);
  const [area, setArea] = createSignal<{x:number;y:number;width:number;height:number} | null>(null);
  const [carry, setCarry] = createSignal<Placement | null>(null);
  const [hovered, setHovered] = createSignal<string | null>(null);
  const [adding, setAdding] = createSignal(false);
  let drag: {mode:"move"|"connect"|"pan"|"area"|"carry"|"rewire"; pointer:number; port?:number; edge?:string; end?:"from"|"to"; id?:string; host?:string; copy?:boolean; offset?:Point; additive?:boolean; clear?:boolean; tap?:string; button?:number; start:Point; client:Point; view:ReturnType<typeof camera>} | undefined;
  const [slot, setSlot] = createSignal<{host:string; before?:string; parentKey:string; root?:string; gapY:number}>();
  const cards = createMemo(() => {
    const list:Placement[] = [];
    const byId = new Map(project.nodes.map(n => [n.id,n] as const));
    const docked = new Set(project.nodes.flatMap(n => n.docked ?? []));
    for (const root of project.nodes) {
      if (docked.has(root.id)) continue;
      const p = pos(root.id);
      let y = p.y;
      function place(id:string,depth:number,host?:string,parentKey?:string) {
        const n = byId.get(id);
        if (!n || depth > 2) return;
        const key = parentKey ? parentKey+"/"+id : id;
        const h = depth ? dockHeight : height(cardItems(n).length);
        list.push({key,id,host,parentKey,root:root.id,depth,x:p.x+depth*dockIndent,y,height:h});
        y += h+4;
        for (const child of n.docked ?? []) place(child,depth+1,id,key);
      }
      place(root.id,0);
    }
    return list;
  }, {name:"Graph.cards"});
  const touches = new Map<number, Point>();
  let pinch: { distance: number } | undefined;
  function insertion(p: Point, id: string) {
    const kind = node(id)?.kind;
    if (!kind) return;
    let best = 52 / (svg.getScreenCTM()?.a || 1);
    let key: string | undefined;
    const list = cards();
    for (const c of list) {
      const withinRow = p.y > c.y + 4 && p.y < c.y + c.height - 4;
      const parentRow = c.host && (!withinRow || node(c.id)?.kind === "Script");
      const candidate = kind === "Script" ? (parentRow ? c.host : c.id) : c.root;
      if (!candidate || !canDock(w.state.rules,project,kind,candidate,drag?.copy ? undefined : id)) continue;
      const distance = Math.hypot(Math.max(c.x-p.x,0,p.x-c.x-width+dockIndent*(c.depth ?? 0)),
        Math.max(c.y-p.y,0,p.y-c.y-c.height));
      if (distance < best) {
        key = kind !== "Script" ? c.root : parentRow ? c.parentKey : c.key;
        best = distance;
      }
    }
    const parent = list.find(c => c.key === key);
    if (!parent) return;
    const before = list.find(c => c.parentKey === parent.key && c.id !== id && p.y < c.y+dockHeight/2);
    const next = before ?? list.find(c => c.root === parent.root && c.y > parent.y && !c.key.startsWith(parent.key+"/"));
    return {host:parent.id,before:before?.id,parentKey:parent.key,root:parent.root,gapY:next?.y ?? Infinity};
  }
  function placed(c: Placement) {
    const gap = slot();
    return gap && c.root === gap.root && c.y >= gap.gapY ? {...c,y:c.y+dockHeight+4} : c;
  }
  function fit() {
    if (!svg) return;
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for (const c of cards()) {
      left=Math.min(left,c.x);
      top=Math.min(top,c.y);
      right=Math.max(right,c.x+width);
      bottom=Math.max(bottom,c.y+c.height);
    }
    if (!project.nodes.length) return;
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
        if (drag) w.send({ type: "cancel" });
        drag = undefined;
        setArea(() => null);
        setDraft(() => null);
        setSlot(undefined); setCarry(() => null);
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
    // 터치로 카드를 누르면 처음엔 화면 이동이다. 길게 눌러 진동이 오면 카드가 잡히고, 잡은 채 그냥 떼면 메뉴.
    if (e.pointerType === "touch" && id && !link) {
      const target = e.currentTarget as Element;
      target.setPointerCapture(e.pointerId);
      const pan = { mode: "pan" as const, pointer: e.pointerId, tap: id, start, client: { x: e.clientX, y: e.clientY }, view: camera() };
      drag = pan;
      press(e, {
        start: () => {
          if (drag !== pan) return false;
          setCamera(() => pan.view);
          drag = undefined;
          takeCard(target, pan.pointer, pan.client, start, id, host, 0, false, false);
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
      takeCard(e.currentTarget as Element, e.pointerId, { x: e.clientX, y: e.clientY }, start, id, host, e.button, mod, additive);
      return;
    }
    if (id && mode === "connect") {
      e.preventDefault();
      w.send({ type: "select", id });
    }
    if (e.button === 1) e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    // A press on the connection ring starts from the port nearest to it.
    const port = link && id ? nearest(box(id), start) : undefined;
    drag = { mode, pointer: e.pointerId, id, port, additive, clear: !id && e.button === 0 && mode === "pan",
      button: e.button, start, client: { x: e.clientX, y: e.clientY }, view: camera() };
  }
  /** 카드를 잡는다 — 마우스는 누르자마자, 터치는 길게 누른 뒤. 쌓이는 카드는 들어 옮기고(Ctrl이면 복사), 나머지는 제자리에서 끈다. */
  function takeCard(target: Element, pointer: number, client: Point, start: Point, id: string, host: string | undefined,
    button: number, copy: boolean, additive: boolean) {
    const card = cards().find(c => c.id === id && c.host === host);
    if (card && !additive && stackable(w.state.rules, node(id)?.kind) &&
        !(session.selected.length > 1 && session.selected.includes(id))) {
      if (!copy) w.pick(id);
      target.setPointerCapture(pointer);
      drag = { mode: "carry", pointer, id, host, copy, offset: { x: start.x - card.x, y: start.y - card.y },
        button, start, client, view: camera() };
      return;
    }
    if (additive) { w.pick(id, undefined, true); return; }
    w.pick(id, start);
    target.setPointerCapture(pointer);
    drag = { mode: "move", pointer, id, button, start, client, view: camera() };
  }
  // Grabbing an arrow end lifts it: drop on a node to reconnect, on empty canvas to detach.
  function grab(e: PointerEvent, edge: Edge, end: "from" | "to") {
    if (drag || pinch || e.button !== 0) return;
    e.stopPropagation();
    viewport?.focus({ preventScroll: true });
    w.selectEdge(edge);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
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
    // A stacking kind never joins by a connection: it is carried onto its host.
    if (stackable(w.state.rules, node(target)?.kind) || stackable(w.state.rules, node(source)?.kind)) return {};
    if (node(target)?.kind === "Entry" && node(source)?.kind !== "Script" && drag?.end !== "from") return {};
    const port = rolePair(source,target) ? undefined : snap(box(target),point(e));
    return {target,port};
  }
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
      const edge = edgeOf(project, drag.edge);
      if (edge) setDraft(rewireDraft(e, edge, drag.end, drag.id));
    } else if (drag.mode === "carry" && drag.id && drag.offset && Math.hypot(dx, dy) > 4) {
      const p = point(e), host = drag.host;
      setSlot(insertion(p, drag.id));
      setCarry(() => ({ key: "carry", id: drag!.id!, x: p.x - drag!.offset!.x, y: p.y - drag!.offset!.y,
        height: host === undefined ? height(cardItems(node(drag!.id!)).length) : dockHeight }));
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
    const moved = Math.hypot(e.clientX - drag.client.x, e.clientY - drag.client.y) > 4;
    if (!cancel && drag.mode === "connect" && drag.id && moved) {
      const { target,port } = destination(e,drag.id);
      if (target) w.connect(drag.id,target,port,drag.port);
    }
    if (drag.mode === "carry" && drag.id && !cancel) {
      if (!moved && drag.copy) w.pick(drag.id, undefined, true);
      else if (moved) drop(e, drag.id, drag.host, !!drag.copy, drag.offset ?? { x: 0, y: 0 });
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
      const hits = !moved || !r ? [] : [...new Set(cards().filter(b =>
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
    setSlot(undefined); setCarry(() => null);
    setArea(() => null);
    setDraft(() => null);
    if (mode !== "area" && mode !== "carry" && mode !== "rewire") w.send({ type: cancel ? "cancel" : "end" });
    if (menu) showMenu(e.clientX, e.clientY, id);
  }
  /** 진행 중인 누르기를 아무 효과 없이 거둔다 — 길게 누르기가 메뉴로 넘어갈 때. */
  function abort() {
    if (!drag) return;
    const mode = drag.mode;
    drag = undefined;
    setSlot(undefined); setCarry(() => null);
    setArea(() => null);
    setDraft(() => null);
    if (mode !== "area" && mode !== "carry" && mode !== "rewire") w.send({ type: "cancel" });
  }
  const menuHandlers: GraphMenuHandlers = {
    edit: (id) => props.edit(id),
    remove: () => w.remove(),
    add: (kind) => {
      w.add(kind);
      requestAnimationFrame(fit);
    },
    selectAll: () => w.selectAll(),
    fit: () => fit(),
    zoomIn: () => zoom(0.8),
    zoomOut: () => zoom(1.25),
  };
  function showMenu(x: number, y: number, id?: string) {
    openMenu(x, y, id
      ? buildGraphNodeMenu({ id, fixed: w.state.project.nodes.some((n) => n.id === id && !deletable(n)), handlers: menuHandlers })
      : buildGraphCanvasMenu({ kinds: addable(), handlers: menuHandlers }));
  }
  function edgeMenu(x: number, y: number, edge: Edge) {
    w.selectEdge(edge);
    openMenu(x, y, buildGraphEdgeMenu({ handlers: menuHandlers }));
  }
  function drop(e: PointerEvent, id: string, from: string | undefined, copy: boolean, offset: Point) {
    const p = point(e), gap = insertion(p,id);
    const done = w.dock(id, from, gap?.host, copy, { x: p.x - offset.x, y: p.y - offset.y }, gap?.before);
    const kind = node(id)?.kind;
    if (!done) setNotice(() => kind && w.state.rules?.kinds[kind]?.perHost
      ? `${kindLabel(kind)} 노드는 역할에 하나만 붙일 수 있습니다.`
      : copy ? "복사본은 붙일 노드 위에 놓아야 합니다." : "이 위치에는 놓을 수 없습니다.");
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
  const [pending, setPending] = createSignal<string[]>([]);
  const [notice, setNotice] = createSignal("");
  let checking = false;
  const failed = () => setNotice(() => "파일을 확인할 수 없습니다.");
  onSettled(() => {
    let active = true;
    const stop = watchDrop(async (paths, point) => {
      if (!active || w.state.opening || !viewport) return;
      paths = paths.filter(path => !/\.(md|ya?ml)$/i.test(path));
      if (!paths.length) return;
      const scale = window.devicePixelRatio;
      const hit = document.elementFromPoint(point.x / scale, point.y / scale);
      if (!hit || !viewport.contains(hit)) return;
      if (checking || pending().length) {
        setNotice(() => "먼저 이전 파일의 연결을 마쳐 주세요.");
        return;
      }
      const target = hit.closest("[data-node]")?.getAttribute("data-node");
      const registry = () => project.scripts.map((s): [string, string] => [s.id, s.path]);
      const before = registry();
      checking = true;
      setNotice(() => "파일 확인 중…");
      try {
        const files = await inspectFiles(paths, before);
        if (!active || w.state.opening) return;
        if (JSON.stringify(before) !== JSON.stringify(registry()) ||
            (target && !project.nodes.some((n) => n.id === target))) {
          setNotice(() => "등록 목록이나 노드가 바뀌었습니다. 다시 놓아 주세요.");
          return;
        }
        const ids = w.registerFiles(files);
        if (target && ids.length) w.attachFiles(ids, target);
        else setPending(() => ids);
        const skipped = files.length - ids.length;
        setNotice(() => skipped ? "누락 파일 또는 폴더 제외 " + skipped + "개" : "");
      } catch {
        if (active) failed();
      } finally {
        checking = false;
      }
    }, failed);
    return () => { active = false; stop?.(); };
  });
  let viewport: HTMLDivElement | undefined;
  return (
    <>
      <div class={[css.bar, css.toolbar]}>
        <span class={css.grow} />
        <button class={css.tool} aria-label="노드 추가" aria-haspopup="dialog" onClick={() => setAdding(true)}>
          <Plus /><span class={css.toolLabel}>노드 추가</span>
        </button>
        <PresetMenu tool={css.tool} />
      </div>
      <Show when={adding()}>
        <AddNodeDialog kinds={addable()} add={menuHandlers.add} close={() => setAdding(false)} />
      </Show>
      <div class={css.canvas} ref={viewport} tabindex={-1}
        onFocusIn={() => setFocused(true)}
        onFocusOut={e => { if (!viewport?.contains(e.relatedTarget as Node | null)) setFocused(false); }}>
        <svg
          ref={svg} width="100%" height="100%"
          viewBox={[camera().x,camera().y,camera().width,camera().height].join(" ")}
          class={css.svg}
          onContextMenu={e => e.preventDefault()}
          onLostPointerCapture={e => end(e,true)}
          onPointerMove={motion}
          onPointerUp={e => end(e)}
          onPointerCancel={e => end(e,true)}
          onPointerDown={e => { if (e.target === e.currentTarget) begin(e); }}
        >
          <defs>
            <marker
              id="tip"
              markerWidth="6"
              markerHeight="6"
              refX="6"
              refY="3"
              orient="auto"
            >
              <path d="M0 0 L6 3 L0 6Z" fill="context-stroke" />
            </marker>
          </defs>
          <For each={project.edges} keyed={edgeKey}>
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
                  {line => <>
                    <path d={line()} stroke="transparent" stroke-width={rolePair(edge().from,edge().to) ? 36 : 18}/>
                    <path d={line()} stroke="currentColor" stroke-width="1.1"
                      stroke-dasharray={references(w.state.rules, project, edge()) ? "6 4" : "none"}
                      marker-end="url(#tip)"/>
                  </>}
                </For>
              </g>
            )}
          </For>
          <For each={cards()} keyed={(c) => c.key}>
            {(card) => (
              <Card card={placed(card())} receiving={slot()?.parentKey === card().key} connecting={!!draft()} onPointerDown={e => begin(e, card().id, card().host)}
                onConnect={stackable(w.state.rules, node(card().id)?.kind) ? undefined : e => begin(e, card().id, card().host, true)}
                activePort={draft()?.source === card().id && !card().host ? draft()?.from : undefined}
                onDblClick={() => props.edit(card().id)}/>
            )}
          </For>
          {/* Arrow-end handles sit above the cards so a card never hides them. */}
          <For each={project.edges} keyed={edgeKey}>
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
          <Show when={carry()}>{c => <Card card={c()} ghost/>}</Show>
          <Show when={area()}>{r =>
            <rect class={css.area} x={r().x} y={r().y} width={r().width} height={r().height}/>}
          </Show>
          <Show when={draft()}>{active => <>
            <Show when={active().target}>{target =>
              <Show when={active().port !== undefined && !stackable(w.state.rules,node(target())?.kind) && !stackable(w.state.rules,node(active().source)?.kind)}>
                <g class={css.ports}>
                  <circle cx={ports(box(target()))[active().port!]?.x}
                    cy={ports(box(target()))[active().port!]?.y} r="2.5" data-snap="true"/>
                </g>
              </Show>}
            </Show>
            <For each={active().paths} keyed={false}>{line =>
              <path class={css.draft} d={line()} fill="none" marker-end="url(#tip)"/>
            }</For>
          </>}</Show>
        </svg>
        <SaveState />
        <button class={css.fit} aria-label="전체 노드를 중앙에 맞추기" data-tip="전체 노드를 중앙에 맞추기" onClick={fit}><Crosshair /></button>
      </div>
      <div class={[css.status, css.muted]}>
        <span role="status">{notice()}</span>
        <Show when={pending().length > 0}>
          <div class={css.bar}>
            <span>{pending().length}개 등록</span>
            <select aria-label="파일을 연결할 노드" onChange={(e) => {
              const id = e.currentTarget.value;
              if (!id) return;
              w.attachFiles(pending(), id);
              setPending(() => []);
              setNotice(() => "");
            }}>
              <option value="">연결할 노드 선택</option>
              <For each={project.nodes}>
                {(n) => <option value={n.id}>{n.id}</option>}
              </For>
            </select>
            <button onClick={() => { setPending(() => []); setNotice(() => ""); }}>등록만 유지</button>
          </div>
        </Show>
        <span class={css.tips}>Ctrl+드래그로 복사 · Ctrl+드래그 다중 선택 · 노드 가장자리를 끌어 연결</span>
      </div>
    </>
  );
}
