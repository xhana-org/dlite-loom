// What a phone's Back closes in the terminal shown, the one opened last first.
const open: (() => void)[] = [];

/** Has Back call `close` until the returned release. */
export function holdBack(close: () => void) {
  open.push(close);
  return () => {
    const at = open.indexOf(close);
    if (at >= 0) open.splice(at, 1);
  };
}

/** Closes the last one; false when there is none. */
export function takeBack() {
  const close = open.at(-1);
  close?.();
  return !!close;
}
