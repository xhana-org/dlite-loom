import { syntaxSpans } from "../services/syntax";
import { decodeSpans, type SyntaxKind, type SyntaxSpan } from "./syntaxKinds.ts";

export type { SyntaxKind, SyntaxSpan };

/** Texts up to this long are kept with their spans, so the same chat block drawn again asks no one. */
const KEPT_TEXT = 16 * 1024;
const KEPT = 200;
const kept = new Map<string, SyntaxSpan[][] | null>();

/**
 * Highlights `text` in the language of `pathOrLang` (a file path or a language name), on the host. With `range`, only
 * lines [from, to) come back (still parsed from the top). Null when no language adapter knows it, or the host cannot be
 * reached: the text stays plain.
 */
export async function highlightLines(text: string, pathOrLang: string, range?: readonly [number, number]): Promise<SyntaxSpan[][] | null> {
  if (!text || !pathOrLang.trim()) return null;
  const key = text.length <= KEPT_TEXT ? `${pathOrLang}\n${range?.join(",") ?? ""}\n${text}` : null;
  if (key !== null && kept.has(key)) {
    const spans = kept.get(key)!;
    kept.delete(key);
    kept.set(key, spans);
    return spans;
  }
  let spans: SyntaxSpan[][] | null;
  try {
    const lines = await syntaxSpans(pathOrLang, text, range?.[0], range?.[1]);
    spans = lines ? decodeSpans(lines) : null;
  } catch {
    return null;
  }
  if (key !== null) {
    kept.set(key, spans);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  }
  return spans;
}
