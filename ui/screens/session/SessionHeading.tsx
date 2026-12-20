import { onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { hostStatus } from "../../services/host";
import * as css from "./SessionHeading.css";

/** Keep the full line readable between the two floating controls. */
export function SessionHeading(props: { connected: boolean; children: JSX.Element }) {
  const online = () => hostStatus().link === "open" && props.connected;
  let viewport!: HTMLDivElement;
  let drag: { id: number; x: number; scroll: number } | undefined;
  onSettled(() => {
    function measure() {
      viewport.toggleAttribute("data-gesture", viewport.scrollWidth > viewport.clientWidth);
    }
    const resize = new ResizeObserver(measure);
    const content = new MutationObserver(() => {
      viewport.scrollLeft = 0;
      measure();
    });
    resize.observe(viewport);
    content.observe(viewport, { childList: true, characterData: true, subtree: true });
    return () => { resize.disconnect(); content.disconnect(); };
  });

  function begin(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0 || viewport.scrollWidth <= viewport.clientWidth) return;
    viewport.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, scroll: viewport.scrollLeft };
  }

  function move(e: PointerEvent) {
    if (drag?.id === e.pointerId) viewport.scrollLeft = drag.scroll + drag.x - e.clientX;
  }

  return <header class={css.heading}>
    <span class={css.led} role="status" data-online={online() ? "yes" : "no"}
      aria-label={online() ? "연결됨" : "연결되지 않음"} />
    <div ref={viewport} class={css.viewport} onPointerDown={begin} onPointerMove={move}
      onLostPointerCapture={() => { drag = undefined; }}
      onScroll={() => viewport.toggleAttribute("data-scrolled", viewport.scrollLeft > 0)}>
      {props.children}
    </div>
  </header>;
}
