import type { ChatCursor, Reading, Turn } from "../../../services/agents";

/** What a reader holds of an agent session's conversation, and the cursor to read on from. */
export type Held = { cursor:ChatCursor; turns:Turn[] };

export const EMPTY:Held = { cursor:{ epoch:0, turn:null, tail:0 }, turns:[] };

/** Adds what one read brought to the frozen turns held. A new epoch starts over; turns before
 * `first` were dropped by the history's cap. Returns the same list when nothing changed. */
export function keep(held:Held, read:Reading):Held{
  const history=read.history;
  const same=history.epoch===held.cursor.epoch;
  let kept = same ? held.turns : [];
  if (kept.length && kept[0]!.id < history.first) kept = kept.filter(t => t.id >= history.first);
  const turns=kept.length===held.turns.length&&same&&!history.turns.length?held.turns:[...kept,...history.turns];
  return { cursor:{ epoch:history.epoch, turn:turns.at(-1)?.id??null, tail:read.seq }, turns };
}
