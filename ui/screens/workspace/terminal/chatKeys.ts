/** Where a key pressed in the chat composer goes. While the agent shows a menu, the keys that
 * move and pick in it reach the agent whatever the composer holds, and the draft stays. Esc
 * always does: the composer has no use for it, and it is the agent's stop key. */
export function chatKey(e:{key:string;shiftKey:boolean;ctrlKey:boolean;altKey:boolean;metaKey:boolean},menu:boolean)
  :"agent"|"send"|"draft"{
  if(e.key==="Enter"&&!e.shiftKey)return menu?"agent":"send";
  if(e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return "draft";
  if(e.key==="Escape"||menu&&e.key.startsWith("Arrow"))return "agent";
  return "draft";
}
