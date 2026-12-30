import { createSignal } from "solid-js";
import { shownSessionId } from "./views";

// The free place above the composer, left of the session's state. Each chat says where its own
// is; the stage lays the view pinned there over it, so the view stays put as the sessions change.

/** In px, from the corner of the box the chat fills. */
export type Slot = { x: number; y: number; width: number; height: number };

function createSlot() {
  const [slot, set] = createSignal<Slot | null>(null, { name: "composerSlot" });
  return { slot, set };
}
// By session tab, each as last measured: a change of tab reads the other's in the same flush, with nothing to take back (UI 4-7).
const slots = new Map<string, ReturnType<typeof createSlot>>();
function slotOf(tab: string) {
  let own = slots.get(tab);
  if (!own) slots.set(tab, own = createSlot());
  return own;
}

/** The place in the shown session's chat; null when it has none. */
export function composerSlot() {
  const tab = shownSessionId();
  return tab === null ? null : slotOf(tab).slot();
}
export function offerSlot(tab: string, slot: Slot) {
  slotOf(tab).set(kept => kept && kept.x === slot.x && kept.y === slot.y && kept.width === slot.width && kept.height === slot.height ? kept : slot);
}
/** The chat of `tab` no longer has the place. */
export const withdrawSlot = (tab: string) => { slotOf(tab).set(() => null); };
