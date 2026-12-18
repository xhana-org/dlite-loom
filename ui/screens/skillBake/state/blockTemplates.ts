import { createSignal } from "solid-js";
import type { Block, BlockTemplates, Kind } from "../../../services/bake";

/** Default block layouts from skill_bake (block-templates.json); until they arrive a node has no default blocks. */
const [templates, setTemplates] = createSignal<BlockTemplates | undefined>();

export function useTemplates(next: BlockTemplates) {
  setTemplates(() => next);
}

/** Whether an app-made block's heading follows the schema: empty or one of skill_bake's heading keys. */
export function isHeadingKey(heading: string) {
  return heading === "" || !!templates()?.headings.includes(heading);
}

/** The default blocks for a node, with empty text: every YAML document takes the `YamlEntry` layout. */
export function defaultBlocksFor(kind: Kind, yaml = false): Block[] {
  const t = templates();
  const layout = t?.layouts[t.kinds[yaml ? "YamlEntry" : kind] ?? ""];
  return (layout ?? []).map((b) => b.kind === "text" ? { ...b, body: "" } : { ...b, description: "" });
}
