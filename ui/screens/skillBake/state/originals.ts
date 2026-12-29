import type { Doc, Preset, TextBlock, Words } from "../../../services/bake";
import { at, idOf } from "./graph.ts";

/** What a document says: its line and its blocks. How it is set, stacked and joined is no part of it. */
export type Said = { description?: Words; blocks?: TextBlock[] };

/** What document `path` says in the pipeline the app ships. A command says the same on any list, so one on a list the
 * shipped pipeline has not is found among the app's `commands`. A node of the user's own has none. */
export function originalOf(shipped: Preset, commands: Readonly<Record<string, Doc>>, path: string): Said | undefined {
  const found = at(shipped, path);
  if (found && "node" in found) return found.node as Said;
  const id = idOf(path);
  return /(^|\.)commands(-\d+)?\.[^.]+$/.test(path) && Object.hasOwn(commands, id) ? commands[id] : undefined;
}

const words = (w: Words | undefined) => [w?.text ?? "", w?.en ?? ""];

/** Whether two documents say the same. */
export const sameSaid = (a: Said, b: Said) => {
  const all = (s: Said) => JSON.stringify([words(s.description), (s.blocks ?? []).map((block) => [words(block.title), words(block.body)])]);
  return all(a) === all(b);
};
