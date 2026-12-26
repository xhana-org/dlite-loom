import "./textSelection.css";
import { responsive } from "../tokens/responsive";

// Selecting text by touch in a scroller marked `data-text-region`. The page hears neither where the finger on a
// handle is nor when it lifts, only that the selection changed; the browser does the scrolling (textSelection.css.ts).

const root = document.documentElement;

/** Text of a region is selected by touch now. */
export const selectingText = () => root.dataset.selecting !== undefined;

const regionOf = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest("[data-text-region]") ?? null;

/** Follows the selection for as long as the app is up; returns the stop. */
export function watchTextSelection() {
  const touch = window.matchMedia(responsive.touch);
  function changed() {
    const selection = document.getSelection();
    if (touch.matches && selection && !selection.isCollapsed && regionOf(selection.anchorNode)) root.dataset.selecting = "";
    else delete root.dataset.selecting;
  }
  /** A touch the page hears is no handle's: everything takes it again, and one outside the text lets the selection go. */
  function pressed(e: PointerEvent) {
    if (!selectingText()) return;
    delete root.dataset.selecting;
    if (!regionOf(e.target as Node | null)) document.getSelection()?.removeAllRanges();
  }
  document.addEventListener("selectionchange", changed);
  window.addEventListener("pointerdown", pressed, true);
  return () => {
    document.removeEventListener("selectionchange", changed);
    window.removeEventListener("pointerdown", pressed, true);
    delete root.dataset.selecting;
  };
}
