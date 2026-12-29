import { createSignal } from "solid-js";
import { press } from "../press";
import { DROP_ZONES, type DragKind, type ZoneName } from "./specs";
import { edgeSpeed, insertionIndex, listIndex, listShifts } from "./list";
import "./drag.css";

// 끌어 놓기 기계장치 — 누르기는 press.ts, 받는 자리 표는 specs.ts.
// 아는 것: 끌리는 { kind, id }, 포인터 아래에서 그 kind를 받는 가장 안쪽 자리. 아무것도 지우거나 옮기지 않는다:
// 놓이면 받는 자리의 onDrop(item, at, ids)만 부르고, 데이터가 바뀌면 화면이 따라온다.
//
// - 자리: dropZone(목록 요소, 표의 이름, { onDrop, accept?, blocks? }). 한 요소에 kind가 다른 자리 여럿을 달 수 있다.
//   항목은 기본으로 그 요소의 직계 자식 중 data-drag-id를 단 것. 여러 줄이 한 덩어리로 움직이면 blocks가 묶음을 준다.
// - 영역: dropArea(요소, 표의 이름, { over, drop }). 순서가 아니라 위치로 받는 넓은 자리. 놓일 곳은 영역이 판정한다.
// - 출처: onPointerDown에서 dragSource(e, { kind, id }). 출처 목록은 누른 곳에서 위로 올라가며 그 kind를 받는 첫 자리.
//   목록에 서지 않는 것은 손잡이로 끈다: options.float이 준 요소가 그대로 떠서 따라간다.
// - 미리보기: 출처 목록 안에서는 이웃이 비켜서고, 다른 자리 위에서는 놓일 곳에 상자 하나.
//   받는 자리가 없는 곳에서는 출처 목록이 받는다(목록 밖으로 살짝 나가도 놓친 게 되지 않게).

export type DragItem = { kind: DragKind; id: string };

export interface ZoneBinding {
  axis?: "x" | "y";
  /** 놓였다. at은 ids(이 목록의 항목 id, 출처 목록이면 끌기를 시작할 때의 순서)에서의 자리 — 출처 목록이면 옮긴 뒤의 자리.
   * 출처 목록에서 제자리면 불리지 않는다. */
  onDrop: (item: DragItem, at: number, ids: string[]) => void;
  /** 표의 kind보다 좁힐 때만 — 판정은 받는 쪽이 한다. sameList는 이 자리가 출처 목록인지. */
  accept?: (item: DragItem, sameList: boolean) => boolean;
  /** 항목 묶음(목록 순서대로). 묶음마다 첫 요소의 data-drag-id가 그 항목의 id. 없으면 직계 자식 하나씩. */
  blocks?: (item: DragItem) => HTMLElement[][];
}

export interface SourceOptions {
  /** 잡혔다 — 같은 행의 다른 제스처(스와이프 등)를 거둘 때. */
  lift?: () => void;
  /** 터치로 길게 누른 뒤 움직이지 않고 뗐다(그 행의 메뉴). */
  hold?: (x: number, y: number) => void;
  /** 목록 안에서 줄 서는 대신 떠서 끌릴 요소. */
  float?: () => HTMLElement | null;
  /** overflow 컨테이너 밖으로도 자유롭게 떠서 끌릴 요소의 고정 위치 사본. */
  copy?: () => HTMLElement | null;
}

export type Point = { x: number; y: number };
export interface AreaBinding {
  /** 끌린 것이 위에 있다: 놓일 곳(창 기준). 그 위치에서는 받지 않으면 null. */
  over: (item: DragItem, point: Point) => DOMRect | null;
  /** 마지막 over가 받은 위치에 놓였다. */
  drop: (item: DragItem, point: Point) => void;
}

type List = { name: ZoneName; el: HTMLElement; binding: ZoneBinding };
type Area = { name: ZoneName; el: HTMLElement; area: AreaBinding };
type Zone = List | Area;

/** 잡혀 있는 것: 잡힌 때부터 놓을 때까지. */
const [lifted, setLifted] = createSignal<DragItem | null>(null);
/** 출처 목록을 벗어나 끌리고 있는 것. */
const [carried, setCarried] = createSignal<DragItem | null>(null);
export { carried, lifted };
const zones = new WeakMap<Element, Zone[]>();

/** 목록 요소를 받는 자리로 단다. ref에서 부른다. */
export function dropZone(el: HTMLElement, name: ZoneName, binding: ZoneBinding) {
  bind({ name, el, binding });
}

/** 요소를 위치로 받는 영역으로 단다. ref에서 부른다. */
export function dropArea(el: HTMLElement, name: ZoneName, area: AreaBinding) {
  bind({ name, el, area });
}

function bind(zone: Zone) {
  zones.set(zone.el, [...(zones.get(zone.el) ?? []), zone]);
  zone.el.dataset.dropZone = "";
}

/** 누른 항목을 끌기 시작한다(마우스는 조금 움직이면, 터치는 길게 누르면). */
export function dragSource(e: PointerEvent, item: DragItem, options: SourceOptions = {}) {
  const free = !!(options.float || options.copy);
  const home = free ? undefined : zonesFrom(e.currentTarget as Element, item).find(zone => "binding" in zone);
  if (!home && !free) return;
  let session: ReturnType<typeof lift>;
  const grab = { x: e.clientX, y: e.clientY };
  press(e, {
    start: () => {
      const copied = options.copy?.() ?? null;
      const ghost = copied ? floatFixedCopy(copied, grab) : undefined;
      session = lift(home, item, grab, ghost ? null : (options.float?.() ?? null), ghost);
      if (session) options.lift?.();
      else ghost?.land();
      return session !== undefined;
    },
    move: (ev, dx, dy) => session?.move(ev, dx, dy),
    end: commit => session?.end(commit),
    hold: options.hold,
  });
}

/** 그 kind를 받는 자리, 안쪽부터. */
function zonesFrom(from: Element | null, item: DragItem): Zone[] {
  const found: Zone[] = [];
  for (let at = from?.closest("[data-drop-zone]"); at; at = at.parentElement?.closest("[data-drop-zone]")) {
    found.push(...zones.get(at)?.filter(z => (DROP_ZONES[z.name].accepts as readonly DragKind[]).includes(item.kind)) ?? []);
  }
  return found;
}

const blocksOf = (zone: List, item: DragItem) =>
  zone.binding.blocks?.(item) ?? [...zone.el.querySelectorAll<HTMLElement>(":scope > [data-drag-id]")].map(el => [el]);
const idOf = (block: HTMLElement[]) => block[0]?.dataset.dragId ?? "";
const spanOf = (block: HTMLElement[], horizontal: boolean) => {
  const start = block[0]!.getBoundingClientRect()[horizontal ? "left" : "top"];
  const end = block[block.length - 1]!.getBoundingClientRect()[horizontal ? "right" : "bottom"];
  return { start, end, mid: (start + end) / 2 };
};

/** 목록을 실제로 굴리는 조상(자기 자신 포함) — 끄는 동안 굴러간 만큼 손가락 자리를 보정한다. */
function scrollerOf(el: HTMLElement, horizontal: boolean): HTMLElement {
  for (let at: HTMLElement | null = el; at; at = at.parentElement) {
    const overflow = getComputedStyle(at)[horizontal ? "overflowX" : "overflowY"];
    if ((overflow === "auto" || overflow === "scroll") && (horizontal ? at.scrollWidth > at.clientWidth : at.scrollHeight > at.clientHeight)) return at;
  }
  return document.scrollingElement as HTMLElement ?? document.documentElement;
}

/** 떠서 끌리는 요소의 최대 크기(px): 큰 것은 놓을 곳을 가리지 않게 줄어든다. */
const FLOAT = { width: 360, height: 240 };

/** 요소를 제자리에서 띄워 포인터가 온 만큼 옮긴다. 줄어들어도 잡은 점(grab)은 포인터에 붙어 있다. */
function float(el: HTMLElement, grab: Point) {
  const { left, top, width, height } = el.getBoundingClientRect();
  el.dataset.afloat = "";
  el.style.transformOrigin = `${grab.x - left}px ${grab.y - top}px`;
  el.style.scale = String(Math.min(1, FLOAT.width / width, FLOAT.height / height));
  return {
    move(dx: number, dy: number) { el.style.translate = `${dx}px ${dy}px`; },
    land() {
      delete el.dataset.afloat;
      el.style.removeProperty("transform-origin");
      el.style.removeProperty("scale");
      el.style.removeProperty("translate");
    },
  };
}

/** 목록은 제 항목을 잘라 내고 가려지기도 하니, 밖에서는 잡힌 모습 그대로의 사본이 뜬다. from은 잡힐 때의 자리.
 * 물려받는 모양이 같도록 가장 바깥 자리 안에 둔다. */
function floatCopy(row: HTMLElement, from: DOMRect, grab: Point) {
  const copy = row.cloneNode(true) as HTMLElement;
  delete copy.dataset.dragId;
  copy.inert = true;
  copy.style.cssText = `position: fixed; left: ${from.left}px; top: ${from.top}px; width: ${from.width}px; height: ${from.height}px`;
  let host = row.closest("[data-drop-zone]")!;
  for (let at: Element | null | undefined = host; at; at = at.parentElement?.closest("[data-drop-zone]")) host = at;
  host.append(copy);
  return { ...float(copy, grab), land: () => copy.remove() };
}

function floatFixedCopy(source: HTMLElement, grab: Point) {
  const from = source.getBoundingClientRect();
  const copy = source.cloneNode(true) as HTMLElement;
  delete copy.dataset.dragId;
  copy.inert = true;
  copy.style.cssText = `position: fixed; left: ${from.left}px; top: ${from.top}px; width: ${from.width}px; height: ${from.height}px; margin: 0`;
  document.body.append(copy);
  return { ...float(copy, grab), land: () => copy.remove() };
}

/** 놓일 곳을 알리는 상자. 화면에 하나뿐이다. */
const landing = document.createElement("div");
landing.dataset.landing = "";
function land(box: DOMRect | null) {
  if (!box) return landing.remove();
  for (const side of ["left", "top", "width", "height"] as const) landing.style[side] = `${box[side]}px`;
  if (!landing.isConnected) document.body.append(landing);
}

/** 끌기 하나: 포인터 아래의 자리를 찾아 알리고, 출처 목록이 있으면 그 안의 순서 바꾸기를 겸한다. */
function lift(
  home: List | undefined,
  item: DragItem,
  grab: Point,
  held: HTMLElement | null,
  fixed?: ReturnType<typeof float>,
) {
  const row = home && liftRow(home, item);
  if (home ? !row : !held && !fixed) return undefined;
  let target: Zone | undefined = home;
  let point: Point = { x: 0, y: 0 };
  let at = 0;
  let afloat = fixed ?? (held ? float(held, grab) : undefined);

  let out = false;
  const carry = (next: boolean) => {
    if (next === out) return;
    out = next;
    if (!out) { afloat?.land(); afloat = undefined; }
    if (out) document.documentElement.dataset.carrying = "";
    else delete document.documentElement.dataset.carrying;
    setCarried(() => out ? item : null);
  };
  /** 안쪽부터 묻는다. 아무도 받지 않으면 출처 목록이 받는다. */
  function aim() {
    let box: DOMRect | null = null;
    target = zonesFrom(document.elementFromPoint(point.x, point.y), item).find(zone =>
      zone === home || ("area" in zone ? box = zone.area.over(item, point) : zone.binding.accept?.(item, false) ?? true)) ?? home;
    if (target && "binding" in target && target !== home) [at, box] = between(target);
    land(box);
  }
  /** 다른 목록에서 끼워질 자리와 그 틈. 빈 목록은 전체. */
  function between(list: List): [number, DOMRect] {
    const across = list.binding.axis === "x", zone = list.el.getBoundingClientRect();
    const spans = othersOf(list).map(b => spanOf(b, across));
    const at = insertionIndex(spans.map(s => s.mid), across ? point.x : point.y);
    const line = spans[at]?.start ?? spans.at(-1)?.end;
    return [at, line === undefined ? zone : across ? new DOMRect(line - 2, zone.top, 4, zone.height) : new DOMRect(zone.left, line - 2, zone.width, 4)];
  }
  const othersOf = (list: List) => blocksOf(list, item).filter(block => idOf(block) !== item.id);

  setLifted(() => item);
  if (!home) carry(true);
  return {
    move(ev: PointerEvent, dx: number, dy: number) {
      point = { x: ev.clientX, y: ev.clientY };
      aim();
      // 끄는 동안 출처 목록이 가려지면 그 안에 있는 것이 아니다.
      carry(!home || target !== home || !home.el.checkVisibility({ visibilityProperty: true }));
      // 다른 목록으로 가는 항목은 제 목록에서 따라간다. 영역 위이거나 제 목록이 가려졌으면 사본이 뜬다.
      if (out && row && !afloat && (target === home || "area" in target!)) afloat = row.copy(grab);
      afloat?.move(dx, dy);
      row?.move(point, dx, dy, !out);
    },
    end(commit: boolean) {
      const dest = target, within = !out;
      land(null);
      carry(false);
      setLifted(() => null);
      row?.end(commit && within);
      if (!commit || !dest || dest === home || !dest.el.isConnected) return;
      if ("area" in dest) dest.area.drop(item, point);
      else dest.binding.onDrop(item, at, othersOf(dest).map(idOf));
    },
  };
}

/** 출처 목록 안의 움직임: 잡힌 항목은 따라가고 이웃은 비켜선다. */
function liftRow(home: List, item: DragItem) {
  if (!home.el.isConnected) return undefined;
  const blocks = blocksOf(home, item);
  const ids = blocks.map(idOf);
  const from = ids.indexOf(item.id);
  if (from < 0) return undefined;
  const axis = home.binding.axis ?? "y";
  const horizontal = axis === "x";
  const spans = blocks.map(block => spanOf(block, horizontal));
  const start = blocks[from]![0]!.getBoundingClientRect();
  const mids = spans.map(s => s.mid);
  const gap = spans.length > 1 ? Math.max(0, spans[1]!.start - spans[0]!.end) : 0;
  const step = spans[from]!.end - spans[from]!.start + gap;
  const scroller = scrollerOf(home.el, horizontal);
  const scroll = horizontal ? "scrollLeft" : "scrollTop";
  const scrollStart = scroller[scroll];
  const limit = scroller === home.el
    ? horizontal ? scroller.scrollWidth - scroller.clientWidth : scroller.scrollHeight - scroller.clientHeight
    : 0;
  let frame = 0;
  const dragged = blocks[from]!;
  let inside = true;
  let at = from;
  // 묶음의 첫 줄이 테두리를 받고, 나머지 줄은 함께 따라만 간다.
  dragged.forEach((el, i) => { el.dataset.dragging = i ? "follow" : ""; });
  home.el.dataset.reordering = "";

  const shift = (to: number) => listShifts(blocks.length, from, to, step).forEach((offset, i) => {
    for (const el of blocks[i]!) {
      if (offset) el.style.setProperty(`--shift-${axis}`, `${offset}px`);
      else el.style.removeProperty(`--shift-${axis}`);
    }
  });

  function position(delta: number) {
    const offset = delta + scroller[scroll] - scrollStart;
    for (const el of dragged) el.style.setProperty(`--drag-${axis}`, `${offset}px`);
    if (!inside) return;
    const next = listIndex(mids, from, mids[from]! + offset);
    shift(next);
    at = next;
  }

  // Keep the original scroll range: a translated ghost can extend the scrollable box.
  let speed = 0, scrollDelta = 0, last = 0, scrollPosition = 0;
  function scrollEdge(pointer: number, delta: number) {
    const box = scroller.getBoundingClientRect();
    const start = horizontal ? box.left : box.top;
    const end = horizontal ? box.right : box.bottom;
    speed = edgeSpeed(pointer, start, end);
    scrollDelta = delta;
    if (!speed || frame) return;
    scrollPosition = scroller[scroll];
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function tick(now: number) {
    frame = 0;
    if (!speed || !inside || !home.el.isConnected) return;
    const elapsed = Math.max(0, Math.min(32, now - last));
    last = now;
    const next = Math.max(0, Math.min(limit, scrollPosition + speed * elapsed));
    if (next === scrollPosition && elapsed) return;
    scrollPosition = next;
    scroller[scroll] = next;
    position(scrollDelta);
    frame = requestAnimationFrame(tick);
  }

  return {
    copy: (grab: Point) => floatCopy(dragged[0]!, start, grab),
    /** `within`: 출처 목록이 받는 중이다. */
    move(point: Point, dx: number, dy: number, within: boolean) {
      inside = within;
      const delta = horizontal ? dx : dy;
      position(delta);
      if (!inside) shift(from);
      else if (limit) scrollEdge(horizontal ? point.x : point.y, delta);
    },
    end(commit: boolean) {
      if (frame) cancelAnimationFrame(frame);
      shift(from);
      for (const el of dragged) {
        el.style.removeProperty(`--drag-${axis}`);
        delete el.dataset.dragging;
      }
      delete home.el.dataset.reordering;
      if (commit && home.el.isConnected && at !== from && (home.binding.accept?.(item, true) ?? true)) home.binding.onDrop(item, at, ids);
    },
  };
}
