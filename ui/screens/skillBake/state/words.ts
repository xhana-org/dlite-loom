import type { Words } from "../../../services/bake";

/** The text the editor shows for a field: its `text`, the truth as the user wrote it. */
export const shown = (w: Words | undefined) => w?.text ?? "";

/** The field with `text` written. Its English stays: the app knows when the text moved past it. An emptied text has
 * nothing left to translate. */
export const rewrite = (w: Words | undefined, text: string): Words =>
  w?.text === text ? w : w?.en !== undefined && text.trim() ? { text, en: w.en } : { text };

/** The field with its English written: the text stays the truth, an emptied translation is dropped, and a field
 * with no text has nothing to translate. */
export const translate = (w: Words | undefined, en: string): Words =>
  !w?.text.trim() ? w ?? { text: "" } : en.trim() ? { text: w.text, en } : { text: w.text };
