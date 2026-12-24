import type { Turn } from "../../../services/agents";

export const estimatedTurnHeight = 320;

/** End offsets for immutable turns. Only a mounted turn can replace its estimated height. */
export function turnOffsets(turns: readonly Turn[], heights: WeakMap<Turn, number>) {
  const offsets = [0];
  for (const turn of turns) offsets.push(offsets[offsets.length - 1]! + (heights.get(turn) ?? estimatedTurnHeight));
  return offsets;
}

/** Keep one viewport on either side. At the tail the live response follows the last frozen turn. */
export function turnRange(offsets: readonly number[], top: number | null, height: number) {
  const count = offsets.length - 1;
  const total = offsets[count]!;
  function row(y: number) {
    let lo = 0, hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid + 1]! <= y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  const start = row(top === null ? total - 2 * height : top - height);
  const end = top === null ? count : Math.min(count, row(top + 2 * height) + 1);
  return { start, end, before: offsets[start]!, after: total - offsets[end]! };
}
