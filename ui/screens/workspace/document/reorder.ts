import * as local from "./Document.css";

export function attachGrip(block:HTMLElement, save:()=>void) {
  const grip = document.createElement("button");
  grip.type = "button";
  grip.dataset.source = "";
  grip.contentEditable = "false";
  grip.className = local.grip;
  grip.setAttribute("aria-label","블록 이동");
  grip.ondblclick = e => e.stopPropagation();
  let drag: {pointer:number; siblings:HTMLElement[]; index:number; frame:number; y:number} | undefined;
  const parent = () => block.parentElement!;
  function showSlot() {
    if (!drag || !block.isConnected) return;
    const scroller = parent().parentElement!;
    const bounds = scroller.getBoundingClientRect();
    const dy = drag.y < bounds.top+32 ? -9 : drag.y > bounds.bottom-32 ? 9 : 0;
    if (dy) scroller.scrollTop += dy;
    const siblings = drag.siblings;
    const at = siblings.findIndex(el => {
      const rect = el.getBoundingClientRect();
      return drag!.y < rect.top + rect.height / 2;
    });
    const index = at < 0 ? siblings.length : at;
    if (drag.index !== index) {
      for (const sibling of siblings) delete sibling.dataset.drop;
      drag.index = index;
      const anchor = siblings[index] ?? siblings.at(-1);
      if (anchor) anchor.dataset.drop = at < 0 ? "after" : "before";
    }
    drag.frame = dy ? requestAnimationFrame(showSlot) : 0;
  }
  function finish(e:PointerEvent, commit:boolean) {
    if (!drag || drag.pointer !== e.pointerId) return;
    const {siblings,index,frame} = drag;
    drag = undefined;
    cancelAnimationFrame(frame);
    delete block.dataset.moving;
    delete parent().dataset.dragging;
    for (const sibling of siblings) delete sibling.dataset.drop;
    if (!commit || index < 0 || !siblings.length) return;
    const before = siblings[index] ?? null;
    if (block.nextElementSibling === before) return;
    parent().insertBefore(block,before);
    save();
  }
  grip.onpointerdown = e => {
    e.stopPropagation();
    e.preventDefault();
    if (drag || e.button !== 0) return;
    window.getSelection()?.removeAllRanges();
    const siblings = Array.from(parent().children).filter((node): node is HTMLElement =>
      node instanceof HTMLElement && node !== block && !node.hidden && node.hasAttribute("data-sortable"));
    drag = {pointer:e.pointerId,siblings,index:-1,frame:0,y:e.clientY};
    grip.setPointerCapture(e.pointerId);
    parent().dataset.dragging = "true";
    block.dataset.moving = "true";
  };
  grip.onpointermove = e => {
    if (!drag || e.pointerId !== drag.pointer) return;
    drag.y = e.clientY;
    if (!drag.frame) showSlot();
  };
  grip.onpointerup = e => finish(e,true);
  grip.onpointercancel = e => finish(e,false);
  grip.onlostpointercapture = e => finish(e,false);
  block.dataset.sortable = "true";
  block.prepend(grip);
}
