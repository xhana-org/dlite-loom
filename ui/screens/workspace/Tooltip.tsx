import { onSettled } from "solid-js";
import * as css from "./Workspace.css";

/** A manual popover also sits above modal dialogs and clipped toolbars. */
export function Tooltip() {
  let tip!: HTMLDivElement;
  onSettled(() => {
    let anchor: HTMLElement | null = null;
    let timer: number | undefined;
    const events = new AbortController();
    const options = { capture:true, signal:events.signal };
    function hide() {
      window.clearTimeout(timer);
      if (tip.matches(":popover-open")) tip.hidePopover();
      if (anchor?.getAttribute("aria-describedby") === tip.id) anchor.removeAttribute("aria-describedby");
      anchor = null;
    }
    function show(event: Event) {
      const next = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tip]") : null;
      if (anchor === next) return;
      hide();
      if (!next?.dataset.tip) return;
      anchor = next;
      timer = window.setTimeout(() => {
        if (!next.isConnected || !next.dataset.tip) return hide();
        tip.textContent = next.dataset.tip;
        if (!next.hasAttribute("aria-describedby") && next.getAttribute("aria-label") !== next.dataset.tip)
          next.setAttribute("aria-describedby", tip.id);
        tip.showPopover();
        const rect = next.getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(tip).paddingTop);
        const x = rect.left + (rect.width - tip.offsetWidth) / 2;
        const above = rect.top - gap - tip.offsetHeight;
        tip.style.left = Math.max(gap, Math.min(x, innerWidth - tip.offsetWidth - gap)) + "px";
        tip.style.top = (above >= gap ? above : rect.bottom + gap) + "px";
      }, event.type === "focusin" ? 0 : 400);
    }
    document.addEventListener("pointerover", show, options);
    document.addEventListener("focusin", show, options);
    document.addEventListener("keydown", e => { if (e.key === "Escape") hide(); }, options);
    for (const name of ["focusout","pointerdown","scroll","resize","blur"])
      window.addEventListener(name, hide, options);
    document.addEventListener("pointerout", e => {
      if (!(e.relatedTarget instanceof Node && anchor?.contains(e.relatedTarget))) hide();
    }, options);
    return () => { events.abort(); hide(); };
  });
  return <div id="workspace-tooltip" ref={tip} class={css.tooltip} role="tooltip" popover="manual"/>;
}
