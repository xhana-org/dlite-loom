import { call } from "./host";

/** One place: `file` relative to the answer's `root`, line and column from 0 (UTF-16), the last line of its
 * declaration (`line` for a reference), and its lines from `first`. */
export type CodeHit = { file:string; line:number; column:number; end:number; kind:string; tier:string; first:number; lines:string[] };
export type CodeFound = { root:string; name:string; total:number; hits:CodeHit[] };
export type CodeQuery = "definition" | "references" | "implementations";

/** The symbol at `line`, `column` (from 0) of the file at `path`, looked up in the repository the file is in. */
export const findCode = (query:CodeQuery, path:string, line:number, column:number) =>
  call<CodeFound>(`code_${query}`, {path, line, column});
