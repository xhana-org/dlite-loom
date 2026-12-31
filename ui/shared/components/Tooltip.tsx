import Info from "@lucide/solid/icons/info";
import { createEffect, createSignal, onSettled, Show, type Component } from "solid-js";
import { isGestureClaimed } from "../interactions/gesture";
import * as css from "./Tooltip.css";

export interface TooltipAction {
  label: string;
  onClick?: () => void;
  icon?: Component | null;
}

export interface TooltipContent {
  title: string;
  description?: string | null;
  icon?: Component | null;
  action?: TooltipAction | null;
}

const richTips = new WeakMap<HTMLElement, TooltipContent>();

/** Attaches a structured tooltip (title, optional description, icon and action link) to an element. */
export function tip(content: TooltipContent | null | undefined) {
  return (el: HTMLElement) => {
    if (content) {
      richTips.set(el, content);
      el.dataset.tip = content.title;
    } else {
      richTips.delete(el);
      delete el.dataset.tip;
    }
  };
}

const isInteractiveControl = (el: HTMLElement) =>
  Boolean(el.closest("button, a, input, textarea, select, summary, [role=button]"));

/** A manual popover also sits above modal dialogs and clipped toolbars. It opens after a 0.4 s hover,
 * at once on keyboard focus or click/tap (for non-control elements), or after a 0.4 s long press on touch. */
export function Tooltip() {
  let tipEl!: HTMLDivElement;
  const [shown, setShown] = createSignal<{ anchor: HTMLElement; content: TooltipContent } | null>(null);
  const isRich = () => Boolean(shown()?.content.description || shown()?.content.icon || shown()?.content.action);
  const isInteractive = () => Boolean(shown()?.content.action);
  let closeNow: () => void = () => setShown(() => null);

  createEffect(shown, current => {
    if (!current || !current.anchor.isConnected) return;
    if (!tipEl.matches(":popover-open")) tipEl.showPopover();
    const rect = current.anchor.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(tipEl).paddingTop);
    const x = rect.left + (rect.width - tipEl.offsetWidth) / 2;
    const above = rect.top - gap - tipEl.offsetHeight;
    tipEl.style.left = Math.max(gap, Math.min(x, innerWidth - tipEl.offsetWidth - gap)) + "px";
    tipEl.style.top = (above >= gap ? above : rect.bottom + gap) + "px";
  });

  onSettled(() => {
    let anchor: HTMLElement | null = null;
    let timer: number | undefined;
    let hideTimer: number | undefined;
    // A tip a long press opened: it stays up after the finger lifts, and that press is no click.
    let pressed = false;
    // A tip opened by click/tap: stays open until clicking outside, toggling the anchor, Escape, or scroll.
    let pinned = false;
    let press: { x:number; y:number; tap:boolean } | null = null;
    const events = new AbortController();
    const options = { capture:true, signal:events.signal };
    const HOLD_MS = 400;
    const LEAVE_MS = 150;
    function cancelHide() {
      window.clearTimeout(hideTimer);
    }
    function hide() {
      window.clearTimeout(timer);
      cancelHide();
      if (tipEl.matches(":popover-open")) tipEl.hidePopover();
      if (anchor?.getAttribute("aria-describedby") === tipEl.id) anchor.removeAttribute("aria-describedby");
      anchor = null;
      pressed = false;
      pinned = false;
      setShown(() => null);
    }
    closeNow = hide;
    function read(el: HTMLElement): TooltipContent | null {
      const rich = richTips.get(el);
      if (rich) return rich;
      return el.dataset.tip ? { title: el.dataset.tip } : null;
    }
    function reveal(next: HTMLElement) {
      if (!next.isConnected) return hide();
      const content = read(next);
      if (!content) return hide();
      if (!next.hasAttribute("aria-describedby") && (content.description || next.getAttribute("aria-label") !== content.title))
        next.setAttribute("aria-describedby", tipEl.id);
      setShown(() => ({ anchor: next, content }));
    }
    const tipped = (event: Event) =>
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tip]") : null;
    function show(event: Event) {
      if (event instanceof PointerEvent && event.pointerType !== "mouse") return;
      // Focus a tap or click gave is not keyboard focus: the press or hover decides.
      if (event.type === "focusin" && event.target instanceof Element && !event.target.matches(":focus-visible")) return;
      if (event.target instanceof Node && tipEl.contains(event.target)) { cancelHide(); return; }
      if (pinned) return;
      const next = tipped(event);
      if (anchor === next) { cancelHide(); return; }
      hide();
      if (!next || !read(next)) return;
      anchor = next;
      timer = window.setTimeout(() => reveal(next), event.type === "focusin" ? 0 : HOLD_MS);
    }
    function down(event: PointerEvent) {
      if (event.target instanceof Node && tipEl.contains(event.target)) return;
      press = null;
      const next = tipped(event);
      if (event.pointerType === "mouse") {
        if (next && read(next) && !isInteractiveControl(next)) {
          if (pinned && anchor === next) { hide(); return; }
          hide();
          pinned = true;
          anchor = next;
          reveal(next);
          return;
        }
        hide();
        return;
      }
      if (next && read(next) && !isInteractiveControl(next)) {
        if (pinned && anchor === next) { hide(); return; }
        hide();
        press = { x:event.clientX, y:event.clientY, tap:true };
        anchor = next;
        timer = window.setTimeout(() => {
          if (isGestureClaimed()) { hide(); return; }
          pressed = true; pinned = true; press = null; reveal(next);
        }, HOLD_MS);
        return;
      }
      hide();
      if (!next || !read(next)) return;
      press = { x:event.clientX, y:event.clientY, tap:false };
      anchor = next;
      timer = window.setTimeout(() => {
        if (isGestureClaimed()) { hide(); return; }
        pressed = true; press = null; reveal(next);
      }, HOLD_MS);
    }
    function move(event: PointerEvent) {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) {
        press = null;
        hide();
      }
    }
    function up() {
      if (isGestureClaimed()) {
        press = null;
        hide();
        return;
      }
      if (press?.tap && anchor) {
        const target = anchor;
        press = null;
        window.clearTimeout(timer);
        pinned = true;
        reveal(target);
        return;
      }
      press = null;
      if (!pressed && !pinned) hide();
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
      window.addEventListener(name, e => {
        if (name === "focusout" && e instanceof FocusEvent && e.relatedTarget instanceof Node && tipEl.contains(e.relatedTarget)) return;
        hide();
      }, options);
    document.addEventListener("pointerout", e => {
      if (e.pointerType !== "mouse" || pinned) return;
      if (e.relatedTarget instanceof Node && (anchor?.contains(e.relatedTarget) || tipEl.contains(e.relatedTarget))) return;
      if (shown()?.content.action) {
        cancelHide();
        hideTimer = window.setTimeout(hide, LEAVE_MS);
      } else {
        hide();
      }
    }, options);
    return () => { events.abort(); hide(); };
  });
  return <div id="workspace-tooltip" ref={tipEl} class={css.tooltip}
    data-rich={isRich() ? "yes" : undefined}
    data-interactive={isInteractive() ? "yes" : undefined}
    role="tooltip" popover="manual">
    <Show when={shown()} keyed>{state => {
      const Icon = state.content.icon;
      const ActionIcon = state.content.action?.icon ?? Info;
      const hasDescription = Boolean(state.content.description);
      const hasAction = Boolean(state.content.action);
      return <div class={css.body}>
        <div class={css.head}>
          {Icon && <span class={css.glyph} aria-hidden="true"><Icon /></span>}
          <span class={css.title} data-strong={hasDescription || hasAction ? "yes" : undefined}>{state.content.title}</span>
          {state.content.action && <button type="button" class={css.action} onClick={() => {
            const run = state.content.action?.onClick;
            closeNow();
            run?.();
          }}>
            <ActionIcon aria-hidden="true" />
            <span>{state.content.action.label}</span>
          </button>}
        </div>
        {hasDescription && <p class={css.description}>{state.content.description}</p>}
      </div>;
    }}</Show>
  </div>;
}
