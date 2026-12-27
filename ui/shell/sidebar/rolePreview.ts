import { createEffect, createSignal } from "solid-js";
import type { Tab } from "../../services/workspaces";
import { followHorizontalDrag, settlesOpen } from "../../shared/interactions/horizontalPull.ts";

const AUTO_DISMISS_MS = 3200;

/** A parent reveals its own identity and those of its direct workers. */
export function showsIdentity(tab: Tab, target: string | null) {
  return target !== null && (tab.id === target || tab.parent === target);
}

export function createRolePreview(transitionMs: number) {
  const [hovered, hover] = createSignal<string | null>(null);
  const [dragging, setDragging] = createSignal<string | null>(null);
  const [peeked, peek] = createSignal<{ id: string; settling: boolean } | null>(null);
  createEffect(peeked, open => {
    if (!open) return;
    const timer = setTimeout(() => peek(() => null), AUTO_DISMISS_MS + (open.settling ? transitionMs : 0));
    return () => clearTimeout(timer);
  });

  /** Drag the two labels as a single strip. Workers follow the parent's fraction of travel. */
  function swipe(
    start: TouchEvent,
    tab: Tab,
    width: number,
    paint: (progress: number) => void,
    onRelease?: (open: boolean) => void,
  ) {
    const open = peeked()?.id ?? null;
    const restoring = showsIdentity(tab, open);
    const target = restoring ? open! : tab.id;
    const direction = restoring ? -1 : 1;
    const origin = restoring ? 1 : 0;
    let progress = origin, active = false, released = false;
    const drag = followHorizontalDrag(start, direction, {
      move(offset) {
        if (!active) {
          active = true;
          peek(() => null);
          setDragging(() => target);
        }
        progress = Math.max(0, Math.min(1, origin + offset / Math.max(1, width)));
        paint(progress);
      },
      release(speed) {
        setDragging(() => null);
        const staysOpen = released ? settlesOpen(progress, speed) : restoring;
        if (staysOpen) peek(() => ({ id: target, settling: progress < 1 }));
        onRelease?.(staysOpen);
      },
    });
    return {
      restoring,
      target,
      move: drag.move,
      end(e: TouchEvent) {
        released = e.type === "touchend";
        return drag.end(e);
      },
    };
  }

  return {
    swipe,
    hover: (id: string | null) => hover(() => id),
    dismiss: () => peek(() => null),
    peeked: () => peeked()?.id ?? null,
    dragging: (tab: Tab) => showsIdentity(tab, dragging()),
    visible: (tab: Tab) => showsIdentity(tab, hovered() ?? peeked()?.id ?? null),
  };
}
