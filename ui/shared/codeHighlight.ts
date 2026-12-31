import { syntaxSpans, type SyntaxAsk } from "../services/syntax";
import { decodeSpans, type SyntaxKind, type SyntaxSpan } from "./syntaxKinds.ts";

export type { SyntaxKind, SyntaxSpan };

/** Texts up to this long are kept with their spans, so the same chat block drawn again asks no one. */
const KEPT_TEXT = 16 * 1024;
const KEPT = 200;
const kept = new Map<string, SyntaxSpan[][] | null>();

/** Asks made in one task go to the host together, in calls of at most this many and about this much text. */
const CALL_ASKS = 32;
const CALL_TEXT = 4 * 1024 * 1024;
let gathered: { ask: SyntaxAsk; resolve: (lines: number[][] | null) => void; reject: (reason: unknown) => void }[] = [];

function send() {
  const all = gathered;
  gathered = [];
  for (let start = 0; start < all.length;) {
    let end = start + 1, text = all[start]!.ask.text.length;
    while (end < all.length && end - start < CALL_ASKS && text + all[end]!.ask.text.length <= CALL_TEXT) text += all[end++]!.ask.text.length;
    const part = all.slice(start, end);
    syntaxSpans(part.map(p => p.ask)).then(
      answers => part.forEach((p, i) => p.resolve(answers[i] ?? null)),
      reason => part.forEach(p => p.reject(reason)));
    start = end;
  }
}

function ask(ask: SyntaxAsk) {
  return new Promise<number[][] | null>((resolve, reject) => {
    if (!gathered.length) queueMicrotask(send);
    gathered.push({ ask, resolve, reject });
  });
}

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
    const lines = await ask({ lang: pathOrLang, text, from: range?.[0], to: range?.[1] });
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
