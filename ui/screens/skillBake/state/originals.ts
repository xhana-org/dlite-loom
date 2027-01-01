import type { Preset, TextBlock, Words } from "../../../services/bake";
import { at } from "./graph.ts";

/** What a document says: its line and its blocks. How it is set, stacked and joined is no part of it. */
export type Said = { description?: Words; blocks?: TextBlock[] };

/** What document `path` says in the pipeline the app ships. A node of the user's own has none. */
export function originalOf(shipped: Preset, path: string): Said | undefined {
  const found = at(shipped, path);
  return found && "node" in found ? found.node as Said : undefined;
}

const words = (w: Words | undefined) => [w?.text ?? "", w?.en ?? ""];

/** Whether two documents say the same. */
export const sameSaid = (a: Said, b: Said) => {
  const all = (s: Said) => JSON.stringify([words(s.description), (s.blocks ?? []).map((block) => [words(block.title), words(block.body)])]);
  return all(a) === all(b);
};
