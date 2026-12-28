import { onSettled, Show } from "solid-js";
import { Portal, type JSX } from "@solidjs/web";
import { hostStatus } from "../../services/host";
import { Led } from "../../shared/components/Led";
import { windowTitleSlot } from "../../shared/state/windowTitle";
import * as css from "./SessionHeading.css";

function HeadingBar(props: { connected: boolean; inTitleBar: boolean; children: JSX.Element }) {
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

  return <header class={css.heading} data-in-titlebar={props.inTitleBar ? "" : undefined}
    data-tauri-drag-region={props.inTitleBar ? "" : undefined}>
    <span class={css.led}><Led state={online() ? "on" : "off"} label={online() ? "연결됨" : "연결되지 않음"}/></span>
    <div ref={viewport} class={css.viewport} data-tauri-drag-region={props.inTitleBar ? "" : undefined}
      onPointerDown={begin} onPointerMove={move}
      onLostPointerCapture={() => { drag = undefined; }}
      onScroll={() => viewport.toggleAttribute("data-scrolled", viewport.scrollLeft > 0)}>
      {props.children}
    </div>
  </header>;
}

/** Keep the full line readable between the two floating controls, or dock it into the desktop title bar. */
export function SessionHeading(props: { connected: boolean; active: boolean; children: JSX.Element }) {
  return <Show when={windowTitleSlot()} fallback={<HeadingBar connected={props.connected} inTitleBar={false}>{props.children}</HeadingBar>}>
    {slot => <Show when={props.active}>
      <Portal mount={slot()}>
        <HeadingBar connected={props.connected} inTitleBar={true}>{props.children}</HeadingBar>
      </Portal>
    </Show>}
  </Show>;
}
