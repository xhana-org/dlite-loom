import type { Accessor, Setter } from "solid-js";
import type { ChatCursor, ChatView, Turn } from "../../../services/terminal";

/** Adds what one chat read brought to the frozen turns held, and returns the cursor for the next read. */
export function keep(archived:Accessor<Turn[]>, setArchived:Setter<Turn[]>, cursor:ChatCursor, view:ChatView):ChatCursor{
  const history=view.history;
  const held=history.epoch===cursor.epoch?archived():[];
  const kept=held.filter(t=>t.id>=history.first);
  const next=[...kept,...history.turns];
  if(kept.length!==archived().length||history.turns.length)setArchived(()=>next);
  // From the list just built: Solid reads the old value right after a set.
  return {epoch:history.epoch,turn:next.at(-1)?.id??null,tail:view.seq};
}
