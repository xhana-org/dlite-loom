import { createEffect, createSignal } from "solid-js";
import type { Tab } from "../../services/workspaces";
import { followHorizontalDrag } from "../../shared/interactions/horizontalPull.ts";

/** A parent reveals its own identity and those of its direct workers. */
export function showsIdentity(tab: Tab, target: string | null) {
  return target !== null && (tab.id === target || tab.parent === target);
}

export function createRolePreview() {
  const [hovered, hover] = createSignal<string | null>(null);
  const [peeked, peek] = createSignal<string | null>(null);
  createEffect(peeked, id => {
    if (!id) return;
    const timer = setTimeout(() => peek(() => null), 2000);
    return () => clearTimeout(timer);
  });

  function swipe(start: TouchEvent, tab: Tab, consume: () => void) {
    const restoring = showsIdentity(tab, peeked());
    const direction = restoring ? -1 : 1;
    let crossed = false;
    const drag = followHorizontalDrag(start, direction, {
      move(offset) {
        consume();
        crossed = offset * direction >= 0;
      },
      release() {},
    });
    return {
      restoring,
      move: drag.move,
      end(e: TouchEvent) {
        const handled = drag.end(e);
        if (handled && crossed && e.type === "touchend") peek(() => restoring ? null : tab.id);
        return handled;
      },
    };
  }

  return {
    swipe,
    hover: (id: string | null) => hover(() => id),
    dismiss: () => peek(() => null),
    visible: (tab: Tab) => showsIdentity(tab, hovered() ?? peeked()),
  };
}
