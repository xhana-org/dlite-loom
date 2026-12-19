import type { Words } from "../../../services/bake";

/** The text the editor shows for a field: its `text`, the truth as the user wrote it. */
export const shown = (w: Words | undefined) => w?.text ?? "";

/** The field with `text` written: unchanged text keeps its English, changed text drops it until it is translated again. */
export const rewrite = (w: Words | undefined, text: string): Words => (w?.text === text ? w : { text });

/** The field with its English written: the text stays the truth, an emptied translation is dropped, and a field
 * with no text has nothing to translate. */
export const translate = (w: Words | undefined, en: string): Words =>
  !w?.text.trim() ? w ?? { text: "" } : en.trim() ? { text: w.text, en } : { text: w.text };
