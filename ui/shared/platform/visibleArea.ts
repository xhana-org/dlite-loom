// The part of the page in sight. iOS lays the on-screen keyboard over the page and pans the page under it;
// where the keyboard shrinks the page itself, nothing is hidden and both lengths stay 0.

const TOP = "--hidden-top", BOTTOM = "--hidden-bottom";

/** How much of the page is out of sight past each edge. */
export const hiddenTop = `var(${TOP}, 0px)`;
export const hiddenBottom = `var(${BOTTOM}, 0px)`;
/** Room for the home indicator, which the keyboard covers. */
export const homeInset = `max(0px, env(safe-area-inset-bottom) - ${hiddenBottom})`;

/** A pinch hides the edges too, but is for looking closer: the page stays as it is. */
export function hiddenEdges(view: Pick<VisualViewport, "offsetTop" | "height" | "scale">, pageHeight: number) {
  if (Math.abs(view.scale - 1) > 0.01) return { top: 0, bottom: 0 };
  const top = Math.max(0, view.offsetTop);
  return { top, bottom: Math.max(0, pageHeight - top - view.height) };
}

/** Keeps both lengths on the root element for as long as the page lives. */
export function followVisibleArea() {
  const view = window.visualViewport, root = document.documentElement;
  if (!view) return;
  const follow = () => {
    const { top, bottom } = hiddenEdges(view, root.clientHeight);
    root.style.setProperty(TOP, `${top}px`);
    root.style.setProperty(BOTTOM, `${bottom}px`);
  };
  view.addEventListener("resize", follow);
  view.addEventListener("scroll", follow);
  follow();
}
