import { call } from "./host";

/** The syntax of lines `from..to` (from 0; all when absent) of `text`, in the language of `lang`, a path or a language
 * name: per line `[start, end, kind]` triples laid flat (UTF-16 offsets; the kind's place in `SYNTAX_KINDS`). Null
 * when no language adapter knows the language. */
export const syntaxSpans = (lang:string, text:string, from?:number, to?:number) =>
  call<number[][]|null>("syntax_spans",{lang,text,from,to});
