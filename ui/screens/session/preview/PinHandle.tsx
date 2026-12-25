import GripVertical from "@lucide/solid/icons/grip-vertical";
import { createEffect, onSettled, Show } from "solid-js";
import { localDesktop } from "../../../services/host";
import { onWebFocused } from "../../../services/web";
import { carried, dragSource } from "../../../shared/interactions/drag";
import { barred, focused, focusPin, toggleBar } from "../state/pinFocus";
import { titleOf } from "../state/previewView";
import { viewOf } from "../state/views";
import * as css from "./PinHandle.css";

const paneOf = (id: string) => document.querySelector<HTMLElement>(`[data-pin="${id}"]`);
const pinAt = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLElement>("[data-pin]")?.dataset.pin ?? null : null;

type Spot = { x: number; y: number };

/** Halfway down the pane's left edge: outside it, or inside when there is no room, past the end of where the pane is
 * kept or over another pane. A native page would cover the handle, so it goes above the pane's corner when both are under one. */
function spotFor(el: HTMLElement, width: number, height: number): Spot {
  const pane = el.getBoundingClientRect(), start = el.closest("[data-drop-zone]")?.getBoundingClientRect().left ?? 0;
  const pages = [...document.querySelectorAll("[data-web]")].filter(el => el.checkVisibility({ visibilityProperty: true })).map(el => el.getBoundingClientRect());
  const others = [...document.querySelectorAll("[data-pin], [data-drag-id]")].filter(other => !other.contains(el) && other.checkVisibility({ visibilityProperty: true })).map(other => other.getBoundingClientRect());
  const y = pane.top + (pane.height - height) / 2;
  const spots: Spot[] = [{ x: pane.left - width, y }, { x: pane.left, y }, { x: pane.left, y: pane.top - height }];
  const free = ({ x, y }: Spot) => x >= start && y >= 0 &&
    ![...pages, ...others].some(p => x < p.right && x + width > p.left && y < p.bottom && y + height > p.top);
  return spots.find(free) ?? { x: Math.max(0, pane.left), y: Math.max(0, y) };
}

/** The one handle: on the pinned view the user is in. Dragged, it moves the view; pressed, it opens the view's bar. */
export function PinHandle() {
  onSettled(() => {
    const enter = (e: Event) => {
      if (e.target instanceof Element && e.target.closest("[data-pin-handle], [role=menu]")) return;
      focusPin(pinAt(e.target));
    };
    // Focus going into a frame reaches the page only as the window losing it.
    const blur = () => { if (document.activeElement instanceof HTMLIFrameElement) focusPin(pinAt(document.activeElement)); };
    document.addEventListener("pointerdown", enter, true);
    document.addEventListener("focusin", enter);
    window.addEventListener("blur", blur);
    const web = localDesktop ? onWebFocused(id => focusPin(paneOf(id) ? id : null)) : null;
    return () => {
      document.removeEventListener("pointerdown", enter, true);
      document.removeEventListener("focusin", enter);
      window.removeEventListener("blur", blur);
      void web?.then(stop => stop());
    };
  });
  return <Show when={!carried() && focused()} keyed>{id => <Handle id={id} />}</Show>;
}

function Handle(props: { id: string }) {
  let handle!: HTMLButtonElement;
  const title = () => { const open = viewOf(props.id); return open ? titleOf(open.view) : ""; };
  // It stays on the edge for as long as it shows: the pane may be moved or resized from anywhere.
  createEffect(() => props.id, id => {
    let frame = 0, last = "";
    const follow = () => {
      const pane = paneOf(id);
      const spot = pane?.checkVisibility({ visibilityProperty: true }) ? spotFor(pane, handle.offsetWidth, handle.offsetHeight) : null;
      const next = spot ? `translate(${spot.x}px, ${spot.y}px)` : "";
      if (next !== last || !spot) {
        last = next;
        handle.style.transform = next;
        handle.style.visibility = spot ? "visible" : "hidden";
      }
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  });
  return <button ref={handle} type="button" class={css.handle} data-pin-handle aria-label={title() + " 패널"} aria-expanded={barred() === props.id ? "true" : "false"}
    onPointerDown={e => { if (e.isPrimary) dragSource(e, { kind: "view", id: props.id }, { float: () => paneOf(props.id)?.closest<HTMLElement>("[data-page], [data-drag-id]") ?? null }); }}
    onClick={() => toggleBar(props.id)}>
    <GripVertical aria-hidden="true" />
  </button>;
}
