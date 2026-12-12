// Single keydown entry point (SUI:runtime 2.3). Chords use KeyboardEvent.code, the
// physical key, so they work regardless of IME state (Korean/English) or layout.
// "Mod" is Ctrl or Meta, so the same table serves Windows, Linux and macOS.
export type Shortcuts = Partial<Record<string, (e: KeyboardEvent) => void>>;

const layers: Shortcuts[] = [];

export function chord(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">) {
  return (e.ctrlKey || e.metaKey ? "Mod+" : "") + (e.altKey ? "Alt+" : "") +
    (e.shiftKey ? "Shift+" : "") + e.code;
}

function typing(target: EventTarget | null) {
  return target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

function dispatch(e: KeyboardEvent) {
  if (e.defaultPrevented || !e.code) return;
  const key = chord(e);
  // Plain keys belong to text fields and IME composition; Mod chords always route.
  if (!key.startsWith("Mod+") && key !== "Escape" && (typing(e.target) || e.isComposing)) return;
  for (let i = layers.length - 1; i >= 0; i--) {
    const handler = layers[i]?.[key];
    if (!handler) continue;
    e.preventDefault();
    handler(e);
    return;
  }
}

// Later registrations are inner scopes and win; unhandled chords fall through outward.
export function register(table: Shortcuts) {
  if (!layers.length) window.addEventListener("keydown", dispatch);
  layers.push(table);
  return () => {
    const index = layers.indexOf(table);
    if (index >= 0) layers.splice(index, 1);
    if (!layers.length) window.removeEventListener("keydown", dispatch);
  };
}

/** Same handler under several chords (e.g. Delete and Backspace). */
export function bind(chords: readonly string[], handler: (e: KeyboardEvent) => void): Shortcuts {
  return Object.fromEntries(chords.map((key) => [key, handler]));
}

/** Display form of a chord for menus: "Mod+KeyA" → "Ctrl+A". Mod reads as Ctrl because
 * the hint is only text; routing above still accepts Meta. */
export function chordLabel(key: string) {
  return key.split("+").map((part) =>
    part === "Mod" ? "Ctrl"
    : part === "Equal" || part === "NumpadAdd" ? "="
    : part === "Minus" || part === "NumpadSubtract" ? "-"
    : part === "Delete" ? "Del"
    : part === "Escape" ? "Esc"
    : part.replace(/^(Key|Digit)/, "")).join("+");
}
