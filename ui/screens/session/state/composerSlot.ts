import { createSignal } from "solid-js";

// The free place above the composer, left of the session's state. The chat on screen says where it
// is; the stage lays the view pinned there over it, so the view stays put as the sessions change.

/** In px, from the corner of the box the chat fills. */
export type Slot = { x: number; y: number; width: number; height: number };

// `latest` is the same value outside signals, so a chat takes back only its own (UI 4-2).
let latest: { owner: object; slot: Slot } | null = null;
const [composerSlot, publish] = createSignal<Slot | null>(null);
export { composerSlot };

export function offerSlot(owner: object, slot: Slot) {
  const kept = latest?.owner === owner ? latest.slot : null;
  if (kept && kept.x === slot.x && kept.y === slot.y && kept.width === slot.width && kept.height === slot.height) return;
  latest = { owner, slot };
  publish(() => slot);
}
export function withdrawSlot(owner: object) {
  if (latest?.owner !== owner) return;
  latest = null;
  publish(() => null);
}
