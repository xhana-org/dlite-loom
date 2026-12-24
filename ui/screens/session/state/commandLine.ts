import type { Input } from "../../../services/terminal";

// The command line at the shell's prompt as the input field knows it between two screens: what was sent
// is applied at once, and the shell's own screen has the last word (useTerminalSession.ts).

/** `cursor` counts characters (code points), as the shell moves over them. */
export type CommandLine = { text: string; cursor: number };
export const EMPTY_LINE: CommandLine = { text: "", cursor: 0 };

const chars = (text: string) => [...text];
/** What a one-line field cannot hold. */
export const oneLine = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ");

function spliced(line: CommandLine, at: number, erase: number, text: string): CommandLine {
  const all = chars(line.text), put = chars(text);
  const end = Math.min(all.length, Math.max(0, at)), start = Math.max(0, end - erase);
  all.splice(start, end - start, ...put);
  return { text: all.join(""), cursor: start + put.length };
}

const isEnter = (input: Input) => "Submit" in input || "Key" in input && input.Key.key === "Enter";

/** The command `input` runs on this line; null when it does not enter one. */
export function entered(line: CommandLine, input: Input): string | null {
  if (!isEnter(input)) return null;
  return "Submit" in input ? spliced(line, line.cursor, 0, input.Submit).text : line.text;
}

/** The line after `input`; null when only the shell knows (its completion, its own history). */
export function afterInput(line: CommandLine, input: Input): CommandLine | null {
  if (isEnter(input)) return EMPTY_LINE;
  if ("Text" in input) return spliced(line, line.cursor, 0, input.Text);
  if ("Paste" in input) return /[\x00-\x1f]/.test(input.Paste) ? null : spliced(line, line.cursor, 0, input.Paste);
  if ("Edit" in input) return spliced(line, line.cursor + input.Edit.shift, input.Edit.erase, input.Edit.text);
  if (!("Key" in input)) return line;
  const { key, ctrl, alt, shift } = input.Key;
  if (ctrl && !alt && key.toLowerCase() === "c") return EMPTY_LINE;
  if (ctrl || alt || shift) return null;
  const length = chars(line.text).length;
  switch (key) {
    case "Backspace": return line.cursor ? spliced(line, line.cursor, 1, "") : line;
    case "Delete": return line.cursor < length ? { ...spliced(line, line.cursor + 1, 1, ""), cursor: line.cursor } : line;
    case "ArrowLeft": return { ...line, cursor: Math.max(0, line.cursor - 1) };
    case "ArrowRight": return { ...line, cursor: Math.min(length, line.cursor + 1) };
    case "Home": return { ...line, cursor: 0 };
    case "End": return { ...line, cursor: length };
    default: return null;
  }
}

/** The one input that makes the shell's `line` read `text`; null when it already does. */
export function lineEdit(line: CommandLine, text: string): Input | null {
  if (line.text === text) return null;
  const from = chars(line.text), to = chars(text);
  const shorter = Math.min(from.length, to.length);
  let head = 0, tail = 0;
  while (head < shorter && from[head] === to[head]) head++;
  while (tail < shorter - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  const shift = from.length - tail - line.cursor, erase = from.length - tail - head;
  const put = to.slice(head, to.length - tail).join("");
  return shift || erase ? { Edit: { shift, erase, text: put } } : { Text: put };
}

/** How many suggestions are listed at most. */
const MAX_SUGGESTIONS = 50;

/** The commands of `history` (oldest first) that fit what is typed, best first: those that start with it,
 * then those that have it somewhere, each newest first. */
export function suggest(history: readonly string[], typed: string): string[] {
  const query = typed.trim().toLowerCase();
  const starts: string[] = [], has: string[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const command = history[i]!, at = command.toLowerCase().indexOf(query);
    if (at < 0 || command === typed) continue;
    (at ? has : starts).push(command);
  }
  return [...starts, ...has].slice(0, MAX_SUGGESTIONS);
}
