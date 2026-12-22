/** Moves the focus `by` places among `items` from the one that has it (before the first when none
 * has), stopping at the ends, or going round them with `loop`. */
export function stepFocus(items: readonly HTMLElement[], by: number, loop = false) {
  const to = items.indexOf(document.activeElement as HTMLElement) + by;
  items[loop ? (to + items.length) % items.length : Math.max(0, Math.min(items.length - 1, to))]?.focus();
}
