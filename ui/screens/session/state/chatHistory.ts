import type { ChatCursor, Reading, Turn } from "../../../services/agents";

/** What a reader holds of an agent session's conversation, and the cursor to read on from. */
export type Held = { cursor:ChatCursor; turns:Turn[]; first:number };

export const EMPTY:Held = { cursor:{ epoch:0, turn:null, tail:0 }, first:0, turns:[] };

/** Adds what one read brought to the frozen turns held. A new epoch starts over; turns before
 * `first` were dropped by the history's cap. Returns the same list when nothing changed. */
export function keep(held:Held, read:Reading):Held{
  const history=read.history;
  const same=history.epoch===held.cursor.epoch;
  let kept = same ? held.turns : [];
  if (kept.length && kept[0]!.id < history.first) kept = kept.filter(t => t.id >= history.first);
  const turns=kept.length===held.turns.length&&same&&!history.turns.length?held.turns:[...kept,...history.turns];
  return { first:history.first, cursor:{ epoch:history.epoch, turn:turns.at(-1)?.id??null, tail:read.seq }, turns };
}

/** Undefined requests a fresh snapshot. No partial patch is exposed to the view. */
export function mergeLive(held: Held, live: Turn | null, read: Reading): Turn | null | undefined {
  const patch = read.patch;
  if (!patch) {
    return held.cursor.epoch === read.history.epoch && held.cursor.tail === read.seq ? live : read.tail;
  }
  if (!live || held.cursor.epoch !== read.history.epoch || patch.base !== held.cursor.tail ||
      patch.id !== live.id || patch.len < live.entries.length) return undefined;
  if (!patch.entries.length) return patch.len === live.entries.length ? live : undefined;
  const entries = live.entries.slice();
  for (const [index, entry] of patch.entries) {
    if (index < 0 || index > entries.length || index >= patch.len) return undefined;
    entries[index] = entry;
  }
  return entries.length === patch.len ? { ...live, entries } : undefined;
}

/** A history page may race a live update. Only prepend a contiguous page of the current epoch. */
export function prepend(held: Held, history: Reading["history"]): Held {
  const before = held.turns[0]?.id;
  if (history.epoch !== held.cursor.epoch || before == null) return held;
  const first = Math.max(held.first, history.first);
  const page = history.turns.filter(turn => turn.id >= first && turn.id < before);
  if (page.length && page.every((turn, i) => turn.id === before - page.length + i)) {
    return { ...held, first, turns: [...page, ...held.turns] };
  }
  return first === held.first ? held : { ...held, first };
}
