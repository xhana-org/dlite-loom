/** One line of a file change: kept (" "), removed ("-") or added ("+"). */
export type DiffLine = { kind: " " | "-" | "+"; text: string };

/** The lines a tool changed, between the unchanged lines they share at the start and end, with
 * up to `context` unchanged lines around. No old text: the whole file is new. */
export function lineDiff(oldText: string | null | undefined, newText: string, context = 3): DiffLine[] {
  const after = newText.split("\n");
  if (oldText == null) return after.map(text => ({ kind: "+", text }));
  const before = oldText.split("\n");
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let endBefore = before.length, endAfter = after.length;
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) {
    endBefore--;
    endAfter--;
  }
  const line = (kind: DiffLine["kind"]) => (text: string) => ({ kind, text });
  return [
    ...before.slice(Math.max(0, start - context), start).map(line(" ")),
    ...before.slice(start, endBefore).map(line("-")),
    ...after.slice(start, endAfter).map(line("+")),
    ...before.slice(endBefore, endBefore + context).map(line(" ")),
  ];
}
