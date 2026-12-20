import { createSignal, Show } from "solid-js";
import * as css from "./Divider.css";

type Edge = "left" | "right" | "bottom" | "";
type Gesture = { pointer:number; origin:number; size:number; start:number; edge:Edge; restored:boolean };

export function createDivider(vertical = false) {
  const [edge, setEdge] = createSignal<Edge>("");
  let handle!: HTMLButtonElement;
  /** The box whose own style reads the share (the parent unless `reads` names another). */
  let reader: HTMLElement | undefined;
  let ratio = vertical ? 55 : 50;
  let drag: Gesture | undefined;

  function layout(value:number, collapsed:Edge = "") {
    const parent = handle.parentElement!;
    ratio = value;
    (reader ?? parent).style.setProperty(vertical ? "--graph" : "--board",value+"%");
    parent.dataset.collapsed = collapsed;
    setEdge(collapsed);
  }
  function collapse() {
    layout(ratio,vertical ? "bottom" : "right");
    handle.focus({preventScroll:true});
  }
  function coordinate(e:PointerEvent) {
    return vertical ? e.clientY : e.clientX;
  }
  function start(e:PointerEvent) {
    if (drag || e.button !== 0) return;
    const parent = handle.parentElement!;
    const size = vertical ? Math.min(parent.clientHeight,window.innerHeight) : parent.clientWidth;
    drag = {pointer:e.pointerId,origin:coordinate(e),size:Math.max(1,size),start:ratio,edge:edge(),restored:false};
    if (!drag.edge) parent.dataset.resizing = "true";
    handle.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent) {
    if (!drag || drag.pointer !== e.pointerId || drag.restored) return;
    const distance = coordinate(e)-drag.origin;
    if (drag.edge) {
      if ((drag.edge === "left" ? distance : -distance) >= 4) {
        drag.restored = true;
        layout(drag.start);
      }
      return;
    }
    const next = drag.start + distance * 100 / drag.size;
    if (next > 80) layout(drag.start,vertical ? "bottom" : "right");
    else if (!vertical && next < 20) layout(drag.start,"left");
    else layout(Math.max(20,next));
  }
  function end(e:PointerEvent, cancel = false) {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (cancel) layout(drag.start,drag.edge);
    else if (drag.edge && !drag.restored) layout(drag.start);
    delete handle.parentElement!.dataset.resizing;
    drag = undefined;
  }
  function keyboard(e:KeyboardEvent) {
    const decrease = vertical ? "ArrowUp" : "ArrowLeft";
    const increase = vertical ? "ArrowDown" : "ArrowRight";
    if (e.key !== decrease && e.key !== increase) return;
    e.preventDefault();
    if (edge()) layout(ratio);
    else if (vertical && ratio >= 80 && e.key === increase) collapse();
    else layout(Math.min(80,Math.max(20,ratio+(e.key === decrease ? -2 : 2))));
  }
  return {
    vertical,edge,collapse,start,move,end,keyboard,
    attach(el:HTMLButtonElement) { handle = el; },
    reads(el:HTMLElement) { reader = el; },
    activate(e:MouseEvent) { if (!e.detail && edge()) layout(ratio); },
  };
}

export function Divider(props:{control?:ReturnType<typeof createDivider>}) {
  const control = props.control ?? createDivider();
  return <button ref={el => control.attach(el)} class={control.vertical ? css.horizontalBar : css.divider}
    data-raw-controls=""
    data-edge={control.edge()}
    aria-label={control.vertical ? (control.edge() ? "속성 패널 펼치기" : "속성 패널 높이 조정")
      : control.edge() ? "패널 복원" : "패널 너비 조정"}
    onPointerDown={control.start} onPointerMove={control.move} onPointerUp={e => control.end(e)}
    onPointerCancel={e => control.end(e,true)} onLostPointerCapture={e => control.end(e,true)}
    onClick={control.activate} onKeyDown={control.keyboard}>
    <Show when={control.edge()}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
        <path d={control.vertical ? "M4 13l6-6 6 6" : control.edge() === "left" ? "M7 4l6 6-6 6" : "M13 4l-6 6 6 6"}
          stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
      </svg>
    </Show>
  </button>;
}
