import { press } from "../press";
import { DROP_ZONES, type DragKind, type ZoneName } from "./specs";
import { insertionIndex, listIndex, listShifts } from "./list";
import "./drag.css";

// 끌어 놓기 기계장치 — 누르기는 press.ts, 받는 자리 표는 specs.ts.
// 아는 것: 끌리는 { kind, id }, 포인터 아래에서 그 kind를 받는 가장 안쪽 자리. 아무것도 지우거나 옮기지 않는다:
// 놓이면 받는 자리의 onDrop(item, at)만 부르고, 데이터가 바뀌면 화면이 따라온다.
//
// - 자리: dropZone(목록 요소, 표의 이름, { onDrop, accept? }). 항목은 그 요소의 직계 자식 중 data-drag-id를 단 것.
// - 출처: onPointerDown에서 dragSource(e, { kind, id }). 출처 목록은 누른 곳에서 위로 올라가며 그 kind를 받는 첫 자리.
// - 미리보기: 출처 목록 안에서는 이웃이 비켜서고, 그 kind를 받는 다른 자리 위에서는 그 자리에 테두리만.
//   받는 자리가 없는 곳에서는 출처 목록이 받는다(목록 밖으로 살짝 나가도 놓친 게 되지 않게).

export type DragItem = { kind: DragKind; id: string };

export interface ZoneBinding {
  /** 놓였다. at은 ids(이 목록의 항목 id, 출처 목록이면 끌기를 시작할 때의 순서)에서의 자리 — 출처 목록이면 옮긴 뒤의 자리.
   * 출처 목록에서 제자리면 불리지 않는다. */
  onDrop: (item: DragItem, at: number, ids: string[]) => void;
  /** 표의 kind보다 좁힐 때만 — 판정은 받는 쪽이 한다. sameList는 이 자리가 출처 목록인지. */
  accept?: (item: DragItem, sameList: boolean) => boolean;
}

type Zone = { name: ZoneName; el: HTMLElement; binding: ZoneBinding };
const zones = new WeakMap<Element, Zone>();

/** 목록 요소를 받는 자리로 단다. ref에서 부른다. */
export function dropZone(el: HTMLElement, name: ZoneName, binding: ZoneBinding) {
  zones.set(el, { name, el, binding });
  el.dataset.dropZone = name;
}

/** 누른 항목을 끌기 시작한다(마우스는 조금 움직이면, 터치는 길게 누르면). */
export function dragSource(e: PointerEvent, item: DragItem) {
  const home = zoneFor(e.currentTarget as Element, item);
  if (!home) return;
  let session: ReturnType<typeof lift>;
  press(e, {
    start: () => (session = lift(home, item)) !== undefined,
    move: (ev, _dx, dy) => session?.move(ev, dy),
    end: commit => session?.end(commit),
  });
}

function zoneFor(from: Element | null, item: DragItem): Zone | undefined {
  for (let at = from?.closest("[data-drop-zone]"); at; at = at.parentElement?.closest("[data-drop-zone]")) {
    const zone = zones.get(at);
    if (zone && (DROP_ZONES[zone.name].accepts as readonly DragKind[]).includes(item.kind)) return zone;
  }
  return undefined;
}

const itemsOf = (zone: Zone) => [...zone.el.querySelectorAll<HTMLElement>(":scope > [data-drag-id]")];
const midsOf = (nodes: HTMLElement[]) => nodes.map(n => { const r = n.getBoundingClientRect(); return r.top + r.height / 2; });

function lift(home: Zone, item: DragItem) {
  const nodes = itemsOf(home);
  const ids = nodes.map(n => n.dataset.dragId ?? "");
  const from = ids.indexOf(item.id);
  if (from < 0 || !home.el.isConnected) return undefined;
  const rects = nodes.map(n => n.getBoundingClientRect());
  const mids = rects.map(r => r.top + r.height / 2);
  const gap = rects.length > 1 ? Math.max(0, rects[1]!.top - rects[0]!.bottom) : 0;
  const step = rects[from]!.height + gap;
  const scrollStart = home.el.scrollTop;
  const dragged = nodes[from]!;
  let target: Zone = home;
  let at = from;
  dragged.dataset.dragging = "";
  home.el.dataset.reordering = "";

  const shift = (to: number) => listShifts(nodes.length, from, to, step).forEach((offset, i) => {
    if (offset) nodes[i]!.style.setProperty("--shift-y", `${offset}px`);
    else nodes[i]!.style.removeProperty("--shift-y");
  });
  const aim = (next: Zone) => {
    if (next === target) return;
    delete target.el.dataset.dropTarget;
    if (next !== home) next.el.dataset.dropTarget = "";
    target = next;
  };

  return {
    move(ev: PointerEvent, dy: number) {
      const offset = dy + home.el.scrollTop - scrollStart;
      dragged.style.setProperty("--drag-y", `${offset}px`);
      const hit = zoneFor(document.elementFromPoint(ev.clientX, ev.clientY), item);
      aim(hit && hit !== home && (hit.binding.accept?.(item, false) ?? true) ? hit : home);
      if (target === home) {
        at = listIndex(mids, from, mids[from]! + offset);
        shift(at);
      } else {
        shift(from);
        at = insertionIndex(midsOf(itemsOf(target)), ev.clientY);
      }
    },
    end(commit: boolean) {
      shift(from);
      aim(home);
      dragged.style.removeProperty("--drag-y");
      delete dragged.dataset.dragging;
      delete home.el.dataset.reordering;
      if (!commit || !target.el.isConnected) return;
      if (target !== home) target.binding.onDrop(item, at, itemsOf(target).map(n => n.dataset.dragId ?? ""));
      else if (at !== from && (home.binding.accept?.(item, true) ?? true)) home.binding.onDrop(item, at, ids);
    },
  };
}
