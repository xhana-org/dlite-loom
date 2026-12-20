import { createEffect, createSignal } from "solid-js";
import { canPullFrom, followHorizontalDrag, settlesOpen } from "../../shared/interactions/horizontalPull";

/** One drawer for the shell. Screens opt in with data-drawer-surface. */
export function createSidebarDrawer(mobile: () => boolean) {
  const [open, setOpen] = createSignal(false);
  const [pulling, setPulling] = createSignal(false);
  const [behind, setBehind] = createSignal(false);
  let page: HTMLElement;
  let shade: HTMLElement | undefined;
  let drag: ReturnType<typeof followHorizontalDrag> | undefined;
  let progress = 0;
  const sidebar = () => document.getElementById("workspace-list");

  // Blur immediately for the keyboard. Defer the page-wide inert restyle until the slide ends.
  createEffect(open, shown => {
    const focus = document.activeElement;
    if (shown && focus instanceof HTMLElement && page.contains(focus)) focus.blur();
    let current = true;
    const slides = sidebar()?.getAnimations() ?? [];
    void Promise.allSettled(slides.map(slide => slide.finished)).then(() => {
      if (current) setBehind(() => shown);
    });
    return () => { current = false; };
  });

  function settle(shown: boolean) {
    drag = undefined;
    setPulling(() => false);
    setOpen(() => shown);
  }
  function end(e: TouchEvent) {
    drag?.end(e);
    drag = undefined;
  }
  function begin(e: TouchEvent) {
    end(e);
    if (!mobile() || !(e.target instanceof Element)) return;
    const list = sidebar();
    if (!list) return;
    const closing = open();
    const surface = closing
      ? (e.target === shade ? shade : list)
      : e.target.closest("[data-drawer-surface]");
    if (!canPullFrom(e, surface)) return;

    let width = 0;
    drag = followHorizontalDrag(e, closing ? -1 : 1, {
      move(offset) {
        if (!width) {
          width = list.offsetWidth || window.innerWidth;
          setPulling(() => true);
        }
        progress = Math.min(1, Math.max(0, (closing ? 1 : 0) + offset / width));
        list.style.setProperty("--pull", String(progress));
        shade?.style.setProperty("--pull", String(progress));
      },
      release: speed => settle(settlesOpen(progress, speed)),
    });
  }

  return {
    open, pulling, behind, begin, end,
    move: (e: TouchEvent) => drag?.move(e),
    show: () => settle(true),
    dismiss: () => settle(false),
    pageRef: (el: HTMLElement) => { page = el; },
    shadeRef(el: HTMLElement) {
      shade = el;
      el.style.setProperty("--pull", String(progress));
    },
    keyDown(e: KeyboardEvent) {
      if (!open() || e.key !== "Escape" || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest("dialog,input,[role=dialog],[role=menu]")) return;
      e.preventDefault();
      settle(false);
    },
  };
}
