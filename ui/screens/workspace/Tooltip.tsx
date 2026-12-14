import { onSettled } from "solid-js";
import * as css from "./Tooltip.css";

/** A manual popover also sits above modal dialogs and clipped toolbars. It opens after a 0.4 s hover,
 * at once on keyboard focus, or after a 0.4 s long press on touch. */
export function Tooltip() {
  let tip!: HTMLDivElement;
  onSettled(() => {
    let anchor: HTMLElement | null = null;
    let timer: number | undefined;
    // A tip a long press opened: it stays up after the finger lifts, and that press is no click.
    let pressed = false;
    let press: { x:number; y:number } | null = null;
    const events = new AbortController();
    const options = { capture:true, signal:events.signal };
    const HOLD_MS = 400;
    function hide() {
      window.clearTimeout(timer);
      if (tip.matches(":popover-open")) tip.hidePopover();
      if (anchor?.getAttribute("aria-describedby") === tip.id) anchor.removeAttribute("aria-describedby");
      anchor = null;
      pressed = false;
    }
    function reveal(next: HTMLElement) {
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
    }
    const tipped = (event: Event) =>
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tip]") : null;
    function show(event: Event) {
      if (event instanceof PointerEvent && event.pointerType !== "mouse") return;
      // Focus a tap or click gave is not keyboard focus: the press or hover decides.
      if (event.type === "focusin" && event.target instanceof Element && !event.target.matches(":focus-visible")) return;
      const next = tipped(event);
      if (anchor === next) return;
      hide();
      if (!next?.dataset.tip) return;
      anchor = next;
      timer = window.setTimeout(() => reveal(next), event.type === "focusin" ? 0 : HOLD_MS);
    }
    function down(event: PointerEvent) {
      hide();
      press = null;
      const next = tipped(event);
      if (event.pointerType === "mouse" || !next?.dataset.tip) return;
      press = { x:event.clientX, y:event.clientY };
      anchor = next;
      timer = window.setTimeout(() => { pressed = true; press = null; reveal(next); }, HOLD_MS);
    }
    function move(event: PointerEvent) {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) hide();
    }
    function up() {
      press = null;
      if (!pressed) hide();
    }
    function swallow(event: Event) {
      if (!pressed) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.type === "click") pressed = false;
    }
    document.addEventListener("pointerover", show, options);
    document.addEventListener("focusin", show, options);
    document.addEventListener("keydown", e => { if (e.key === "Escape") hide(); }, options);
    window.addEventListener("pointerdown", down, options);
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", up, options);
    window.addEventListener("click", swallow, options);
    window.addEventListener("contextmenu", swallow, options);
    for (const name of ["focusout","pointercancel","scroll","resize","blur"])
      window.addEventListener(name, hide, options);
    document.addEventListener("pointerout", e => {
      if (e.pointerType !== "mouse") return;
      if (!(e.relatedTarget instanceof Node && anchor?.contains(e.relatedTarget))) hide();
    }, options);
    return () => { events.abort(); hide(); };
  });
  return <div id="workspace-tooltip" ref={tip} class={css.tooltip} role="tooltip" popover="manual"/>;
}
