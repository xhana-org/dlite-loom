import type { Accessor, Setter } from "solid-js";
import type { Block, ChatCursor, ChatView, Turn } from "../../../services/terminal";

/** A turn can move to another row or into history without changing its entries. */
export const entryKey=(owner:number|null,index:number)=>`${owner}/${index}`;

export type LiveEntry = Block & { id: string };

export function liveEntries(blocks:Block[]): LiveEntry[] {
  let owner:number|null=null, index=0;
  return blocks.filter(b=>b.kind!=="prompt"&&b.kind!=="status").map(b=>{
    if(owner!==b.owner){owner=b.owner;index=0}
    // Only classified blocks take a slot in the frozen turn.
    const id=b.entry==null?`row/${b.start}`:entryKey(owner,index++);
    return {...b,id};
  });
}

/** Adds what one chat read brought to the frozen turns held, and returns the cursor for the next read. */
export function keep(archived:Accessor<Turn[]>, setArchived:Setter<Turn[]>, cursor:ChatCursor, view:ChatView):ChatCursor{
  const history=view.history;
  const held=history.epoch===cursor.epoch?archived():[];
  if(history.epoch===cursor.epoch&&!history.turns.length&&(!held.length||held[0]!.id>=history.first)){
    return {...cursor,tail:view.seq};
  }
  const kept=held.filter(t=>t.id>=history.first);
  const next=[...kept,...history.turns];
  if(kept.length!==archived().length||history.turns.length)setArchived(()=>next);
  // From the list just built: Solid reads the old value right after a set.
  return {epoch:history.epoch,turn:next.at(-1)?.id??null,tail:view.seq};
}
