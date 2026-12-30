import type { Turn } from "../../../services/agents";

export const estimatedTurnHeight = 320;
export const REPIN_DISTANCE = 128;
/** A sent prompt rests 18% from the top of the feed (82% height from the bottom). */
export const RAISE_TOP_RATIO = 0.18;

/** Target scrollTop for a raised prompt: rests at 82% viewport height when there is content above to push. */
export function raisedScrollTop(start: number, viewportHeight: number): number {
  if (start <= 0 || viewportHeight <= 0) return 0;
  return Math.max(0, start - viewportHeight * RAISE_TOP_RATIO);
}

/** CSS height expression for clearance under a raised prompt so maxScrollTop reaches raisedScrollTop(). */
export function raisedClearanceRoom(
  start: number,
  clearanceOffsetTop: number,
  paddingTop: number,
  paddingBottom: number,
): string {
  if (start <= 0) return "0px";
  const cqh = +((1 - RAISE_TOP_RATIO) * 100).toFixed(4);
  const adjust = +(paddingTop - RAISE_TOP_RATIO * (paddingTop + paddingBottom) - (clearanceOffsetTop - start)).toFixed(2);
  return `calc(${cqh}cqh + ${adjust}px)`;
}

/** Directional hysteresis for chat tail-following:
 * - While pinned, unpin immediately on any upward scroll away from the very bottom (never on content growth alone).
 * - While unpinned, re-pin only when scrolling downward into the bottom band. */
export function nextPinned(
  pinned: boolean,
  previousTop: number,
  nextTop: number,
  scrollHeight: number,
  clientHeight: number,
): boolean {
  const distance = scrollHeight - nextTop - clientHeight;
  if (pinned) return !(nextTop < previousTop - 1 && distance > 2);
  return nextTop > previousTop && distance <= REPIN_DISTANCE;
}

/** End offsets for immutable turns. Only a mounted turn can replace its estimated height. */
export function turnOffsets(turns: readonly Turn[], heights: WeakMap<Turn, number>) {
  const offsets = [0];
  for (const turn of turns) offsets.push(offsets[offsets.length - 1]! + (heights.get(turn) ?? estimatedTurnHeight));
  return offsets;
}

type Range = { start: number; end: number; before: number; after: number };

/** `range` with turns `from` to `to` in it as well. */
export function keepTurns(offsets: readonly number[], range: Range, from: number, to: number): Range {
  const start = Math.min(range.start, from), end = Math.max(range.end, to + 1);
  if (start === range.start && end === range.end) return range;
  return { start, end, before: offsets[start]!, after: offsets[offsets.length - 1]! - offsets[end]! };
}

/** Refill three screens at once. A fling can skip the entire previous window. */
export function turnRange(offsets: readonly number[], top: number | null, height: number, previous?: Range): Range {
  const count = offsets.length - 1;
  const total = offsets[count]!;
  const y = top ?? total - height;
  if (previous && previous.end <= count) {
    const { start, end } = previous;
    const before = offsets[start]!, bottom = offsets[end]!;
    if ((!start || before <= y - height) && (end === count || bottom >= y + 2 * height)) {
      const after = total - bottom;
      return before === previous.before && after === previous.after ? previous : { start, end, before, after };
    }
  }
  function row(y: number) {
    let lo = 0, hi = count;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid + 1]! <= y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  const start = row(y - 3 * height);
  const end = top === null ? count : Math.min(count, row(y + 4 * height) + 1);
  return { start, end, before: offsets[start]!, after: total - offsets[end]! };
}
