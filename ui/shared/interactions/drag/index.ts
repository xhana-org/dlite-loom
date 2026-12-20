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
// - 출처: onPointerDown에서 dragSource(e, { kind, id }). 출처 목록은 누른 곳에서 위로 올라가며 그 kind를 받는 첫 자리.
// - 미리보기: 출처 목록 안에서는 이웃이 비켜서고, 그 kind를 받는 다른 자리 위에서는 그 자리에 테두리만.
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
}

type Zone = { name: ZoneName; el: HTMLElement; binding: ZoneBinding };
const zones = new WeakMap<Element, Zone[]>();

/** 목록 요소를 받는 자리로 단다. ref에서 부른다. */
export function dropZone(el: HTMLElement, name: ZoneName, binding: ZoneBinding) {
  zones.set(el, [...(zones.get(el) ?? []), { name, el, binding }]);
  el.dataset.dropZone = "";
}

/** 누른 항목을 끌기 시작한다(마우스는 조금 움직이면, 터치는 길게 누르면). */
export function dragSource(e: PointerEvent, item: DragItem, options: SourceOptions = {}) {
  const home = zoneFor(e.currentTarget as Element, item);
  if (!home) return;
  let session: ReturnType<typeof lift>;
  press(e, {
    start: () => {
      session = lift(home, item);
      if (session) options.lift?.();
      return session !== undefined;
    },
    move: (ev, dx, dy) => session?.move(ev, home.binding.axis === "x" ? dx : dy),
    end: commit => session?.end(commit),
    hold: options.hold,
  });
}

function zoneFor(from: Element | null, item: DragItem): Zone | undefined {
  for (let at = from?.closest("[data-drop-zone]"); at; at = at.parentElement?.closest("[data-drop-zone]")) {
    const zone = zones.get(at)?.find(z => (DROP_ZONES[z.name].accepts as readonly DragKind[]).includes(item.kind));
    if (zone) return zone;
  }
  return undefined;
}

const blocksOf = (zone: Zone, item: DragItem) =>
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

function lift(home: Zone, item: DragItem) {
  if (!home.el.isConnected) return undefined;
  const blocks = blocksOf(home, item);
  const ids = blocks.map(idOf);
  const from = ids.indexOf(item.id);
  if (from < 0) return undefined;
  const axis = home.binding.axis ?? "y";
  const horizontal = axis === "x";
  const spans = blocks.map(block => spanOf(block, horizontal));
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
  let target: Zone = home;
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
  const aim = (next: Zone) => {
    if (next === target) return;
    if (target !== home) delete target.el.dataset.dropTarget;
    if (next !== home) next.el.dataset.dropTarget = "";
    target = next;
  };

  function position(delta: number) {
    const offset = delta + scroller[scroll] - scrollStart;
    for (const el of dragged) el.style.setProperty(`--drag-${axis}`, `${offset}px`);
    if (target !== home) return;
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
    if (!speed || target !== home || !home.el.isConnected) return;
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
    move(ev: PointerEvent, delta: number) {
      const hit = zoneFor(document.elementFromPoint(ev.clientX, ev.clientY), item);
      aim(hit && hit !== home && (hit.binding.accept?.(item, false) ?? true) ? hit : home);
      position(delta);
      if (target === home) {
        if (limit) scrollEdge(horizontal ? ev.clientX : ev.clientY, delta);
      } else {
        shift(from);
        const across = target.binding.axis === "x";
        at = insertionIndex(blocksOf(target, item).map(b => spanOf(b, across).mid), across ? ev.clientX : ev.clientY);
      }
    },
    end(commit: boolean) {
      if (frame) cancelAnimationFrame(frame);
      const dest = target;
      shift(from);
      aim(home);
      for (const el of dragged) {
        el.style.removeProperty(`--drag-${axis}`);
        delete el.dataset.dragging;
      }
      delete home.el.dataset.reordering;
      if (!commit || !dest.el.isConnected) return;
      if (dest !== home) dest.binding.onDrop(item, at, blocksOf(dest, item).map(idOf));
      else if (at !== from && (home.binding.accept?.(item, true) ?? true)) home.binding.onDrop(item, at, ids);
    },
  };
}
