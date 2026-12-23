import { createSignal } from "solid-js";

/** The pinned view the user is in: the one whose handle shows. */
const [focused, setFocused] = createSignal<string | null>(null);
/** The pinned view whose bar is open. */
const [barred, setBarred] = createSignal<string | null>(null);
export { barred, focused };

export function focusPin(id: string | null) {
  setFocused(() => id);
  setBarred(open => open === id ? open : null);
}
export const toggleBar = (id: string) => setBarred(open => open === id ? null : id);
