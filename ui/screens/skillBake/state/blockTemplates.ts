import { createSignal } from "solid-js";
import type { AutoSlot, BlockTemplates, Kind, TextBlock } from "../../../services/bake";

/** Default block layouts from skill_bake (block-templates.json); until they arrive a node has no default blocks. */
const [templates, setTemplates] = createSignal<BlockTemplates | undefined>();

export function useTemplates(next: BlockTemplates) {
  setTemplates(() => next);
}

/** The title and lead-in of auto slot `slot`. */
export const slotWords = (slot: AutoSlot) => templates()?.slots[slot];

/** The default blocks for a node of `kind`, with no text yet. */
export function defaultBlocksFor(kind: Kind): TextBlock[] {
  const t = templates();
  const layout = t?.layouts[t.kinds[kind] ?? ""];
  return (layout ?? []).map((b) => ({ ...b }));
}
