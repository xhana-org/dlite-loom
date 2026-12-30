import { createEffect, onSettled } from "solid-js";
import { offerSlot, withdrawSlot } from "../state/composerSlot";
import * as css from "./ComposerSlot.css";

/** Keeps the free place beside the session's state, and tells the stage where it is, measured while the chat shows. */
export function ComposerSlot(props: { tab: string; active: boolean; /** What gives and takes the height above it. */ feed: () => HTMLElement }) {
  let slot!: HTMLDivElement;
  onSettled(() => { const { tab } = props; return () => withdrawSlot(tab); });
  createEffect(() => ({ tab: props.tab, active: props.active }), ({ tab, active }) => {
    if (!active) return;
    const measure = () => {
      const box = slot.closest("[data-page]")?.getBoundingClientRect(), at = slot.getBoundingClientRect();
      if (box && at.width) offerSlot(tab, { x: at.left - box.left, y: at.top - box.top, width: at.width, height: at.height });
    };
    // It moves without a new size when the composer grows inside the floating bottom dock.
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    observer.observe(props.feed());
    const dock = slot.parentElement?.parentElement;
    if (dock) observer.observe(dock);
    return () => observer.disconnect();
  });
  return <div ref={slot} class={css.slot} />;
}
