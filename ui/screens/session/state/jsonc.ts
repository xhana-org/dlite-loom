/** Reads JSONC: JSON with comments and trailing commas. Strings are matched first, so a `//` in a
 * URL stays. Throws as `JSON.parse` does. */
export function parseJsonc(text: string): unknown {
  const string = String.raw`"(?:\\.|[^"\\])*"`;
  const bare = text.replace(/^\uFEFF/, "")
    .replace(new RegExp(String.raw`${string}|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/`, "g"), part => part[0] === '"' ? part : " ");
  return JSON.parse(bare.replace(new RegExp(String.raw`${string}|,(?=\s*[}\]])`, "g"), part => part[0] === '"' ? part : ""));
}
