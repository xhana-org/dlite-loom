import type { AgentEntry, ChatCursor, ChatTextCursor, Reading, Turn } from "../../../services/agents";

/** What a reader holds of an agent session's conversation, and the cursor to read on from. */
export type Held = { cursor:ChatCursor; turns:Turn[]; first:number };

export const CHAT_PAGE = 8;

/** Only drop a prefix. The live cursor and the host's oldest available id stay valid. */
export function trimHistory(held: Held, count: number): Held {
  const drop = Math.min(count, held.turns.length - CHAT_PAGE);
  return drop > 0 ? { ...held, turns: held.turns.slice(drop) } : held;
}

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

// The host slices UTF-8. Cache the extent by immutable entry, so each suffix is encoded just once.
const utf8 = new TextEncoder();
const byteLengths = new WeakMap<AgentEntry, number>();

export function textCursor(live: Turn | null): ChatTextCursor | undefined {
  const last = live?.entries.at(-1);
  if (!live || !last || (last.kind !== "message" && last.kind !== "thought") || !last.text) return;
  const bytes = byteLengths.get(last) ?? utf8.encode(last.text).length;
  byteLengths.set(last, bytes);
  return { index: live.entries.length - 1, kind: last.kind, bytes };
}

/** Undefined requests a fresh snapshot. No partial patch is exposed to the view. */
export function mergeLive(held: Held, live: Turn | null, read: Reading): Turn | null | undefined {
  const patch = read.patch;
  if (!patch) {
    return held.cursor.epoch === read.history.epoch && held.cursor.tail === read.seq ? live : read.tail;
  }
  if (!live || held.cursor.epoch !== read.history.epoch || patch.base !== held.cursor.tail || read.seq <= patch.base ||
      patch.id !== live.id || patch.len < live.entries.length) return undefined;
  if (!patch.append && !patch.entries.length) return patch.len === live.entries.length ? live : undefined;
  const entries = live.entries.slice();
  if (patch.append) {
    const [at, suffix] = patch.append;
    const cursor = textCursor(live);
    if (!at || !cursor || cursor.index !== at.index || cursor.kind !== at.kind || cursor.bytes !== at.bytes ||
        typeof suffix !== "string" || !suffix) return undefined;
    const last = entries[at.index];
    if (!last || last.kind !== at.kind) return undefined;
    const extended = { ...last, text: last.text + suffix };
    byteLengths.set(extended, at.bytes + utf8.encode(suffix).length);
    entries[at.index] = extended;
  }
  for (const [index, entry] of patch.entries) {
    if (index === patch.append?.[0].index) return undefined;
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
