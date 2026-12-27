import { createSignal, onSettled } from "solid-js";
import { lifted } from "../../shared/interactions/drag";
import { canPullFrom, framePull, followHorizontalDrag, settlesOpen } from "../../shared/interactions/horizontalPull";

/** One drawer for the shell. Screens opt in with data-drawer-surface. */
export function createSidebarDrawer(mobile: () => boolean) {
  const [open, setOpen] = createSignal(false);
  const [pulling, setPulling] = createSignal(false);
  let shade!: HTMLElement;
  let drag: ReturnType<typeof followHorizontalDrag> | undefined;
  const slide = framePull();
  onSettled(() => () => slide.cancel());

  function settle(shown: boolean) {
    slide.cancel();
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
    const list = document.getElementById("workspace-list");
    if (!list) return;
    const closing = open();
    const surface = closing
      ? (e.target === shade ? shade : list)
      : e.target.closest("[data-drawer-surface]");
    if (!canPullFrom(e, surface, { allowButtons: closing })) return;

    let width = 0, origin = 0, progress = 0;
    const paint = () => {
      list.style.setProperty("--pull", String(progress));
      shade.style.setProperty("--pull", String(progress));
    };
    drag = followHorizontalDrag(e, closing ? -1 : 1, {
      move(offset) {
        if (!width) {
          const bounds = list.getBoundingClientRect();
          width = bounds.width || window.innerWidth;
          // Resume from the visible edge if a new drag interrupts the transition.
          origin = (bounds.right - shade.getBoundingClientRect().left) / width;
          setPulling(() => true);
        }
        progress = Math.min(1, Math.max(0, origin + offset / width));
        slide.schedule(paint);
      },
      release: speed => settle(settlesOpen(progress, speed)),
    });
  }

  return {
    open, pulling, begin, end,
    move: (e: TouchEvent) => {
      if (lifted()) {
        if (pulling()) settle(open());
        else drag = undefined;
        return;
      }
      drag?.move(e);
    },
    show: () => settle(true),
    dismiss: () => settle(false),
    shadeRef: (el: HTMLElement) => { shade = el; },
    keyDown(e: KeyboardEvent) {
      if (!open() || e.key !== "Escape" || e.defaultPrevented) return;
      if (e.target instanceof Element && e.target.closest("dialog,input,[role=dialog],[role=menu]")) return;
      e.preventDefault();
      settle(false);
    },
  };
}
