// What a Markdown file needs over a chat reply: its front matter, and links and pictures that go by where it lies.

export const isMarkdown = (path: string) => /\.(md|mdx|markdown)$/i.test(path);

/** The file's front matter as a YAML code block, which Markdown would read as a rule and a heading. */
export function withFrontMatter(text: string): string {
  const found = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return found ? "~~~yaml\n" + found[1] + "\n~~~\n\n" + text.slice(found[0].length) : text;
}

function decoded(target: string) {
  try { return decodeURIComponent(target); } catch { return target; }
}

/** A link's path without its `#part` and `?query`, as written in the file. */
export const linkPath = (target: string) => decoded(target.replace(/[?#].*$/, ""));
/** The heading a link's `#part` names, as `slug` makes it. */
export const linkPart = (target: string) => { const at = target.indexOf("#"); return at < 0 ? "" : decoded(target.slice(at + 1)).toLowerCase(); };
/** A heading's name in links, as GitHub makes it. */
export const slug = (heading: string) => heading.trim().toLowerCase().replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "").replace(/\s/g, "-");

export const isAbsolute = (path: string) => /^(?:[A-Za-z]:[\\/]|[\\/~]|file:)/.test(path);

/** `path`, which lies by the file `from`, on its own. */
export function beside(from: string, path: string): string {
  if (isAbsolute(path)) return path;
  const sep = from.includes("\\") ? "\\" : "/";
  const parts = from.split(/[\\/]/).slice(0, -1);
  for (const part of path.split(/[\\/]/)) {
    if (part === "..") { if (parts.length > 1) parts.pop(); }
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join(sep);
}
