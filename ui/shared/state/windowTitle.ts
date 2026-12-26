import { createSignal } from "solid-js";

const [slot, setSlot] = createSignal<HTMLElement | null>(null);

/** Desktop title-bar slot where the active screen's heading docks. */
export const windowTitleSlot = slot;
export function setWindowTitleSlot(el: HTMLElement | null) {
  setSlot(() => el);
}
