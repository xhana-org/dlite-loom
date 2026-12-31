import { call } from "./host";

/** Lines `from..to` (from 0; all when absent) of `text`, in the language of `lang`, a path or a language name. */
export type SyntaxAsk = { lang:string; text:string; from?:number; to?:number };
/** Up to 32 asks at once, answered in order: per line `[start, end, kind]` triples laid flat (UTF-16 offsets; the kind's
 * place in `SYNTAX_KINDS`), or null when no language adapter knows the language or the text is too large. */
export const syntaxSpans = (asks:SyntaxAsk[]) => call<(number[][]|null)[]>("syntax_spans",{asks});
