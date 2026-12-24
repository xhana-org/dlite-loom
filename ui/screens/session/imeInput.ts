export interface HeldKey {
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
}

const ending: Record<string, string> = {
  Enter: "Enter",
  NumpadEnter: "Enter",
  Tab: "Tab",
  Escape: "Escape",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
};

/**
 * A key that ends an IME composition (Enter, Tab, an arrow) arrives as a composing keydown,
 * often with key "Process". Some browsers send it again once the text is committed and some
 * don't, so remember it by its physical code and replay it only if no second keydown comes.
 */
export function createImeGuard() {
  let composing = false;
  let held: HeldKey | null = null;
  let heldTimer = 0;

  return {
    isComposing: () => composing,
    heldKey: () => held?.key ?? null,
    start() {
      composing = true;
    },
    /** Returns true when the keydown belongs to an active IME composition and should not be handled yet. */
    beforeKeyDown(e: KeyboardEvent): boolean {
      if (composing || e.isComposing || e.keyCode === 229) {
        const key = ending[e.code];
        held = key ? { key, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey } : null;
        return true;
      }
      if (held && ending[e.code] === held.key) {
        held = null;
        clearTimeout(heldTimer);
      }
      return false;
    },
    end(onCommit: () => void, onReplay: (key: HeldKey) => void) {
      composing = false;
      onCommit();
      clearTimeout(heldTimer);
      if (held) {
        heldTimer = window.setTimeout(() => {
          const key = held;
          held = null;
          if (key) onReplay(key);
        }, 30);
      }
    },
    /** The text changed under the composition, which is over with it, whether or not the browser says so. */
    reset() {
      composing = false;
      held = null;
      clearTimeout(heldTimer);
    },
    dispose() {
      clearTimeout(heldTimer);
    },
  };
}
