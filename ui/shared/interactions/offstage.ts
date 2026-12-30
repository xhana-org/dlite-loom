import { createEffect } from "solid-js";

/** Keeps the focus and screen readers out of `element` while it is `away`: off the screen or under a cover, where no pointer
 * gets to it. `inert` does so too, but has every element inside styled anew, which drops frames as the page starts to move. */
export function offstage(element: () => HTMLElement, away: () => boolean) {
  createEffect(away, gone => {
    if (!gone) return;
    const el = element();
    const leave = () => {
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && el.contains(focused)) focused.blur();
    };
    leave();
    el.setAttribute("aria-hidden", "true");
    el.addEventListener("focusin", leave);
    return () => {
      el.removeAttribute("aria-hidden");
      el.removeEventListener("focusin", leave);
    };
  });
}
