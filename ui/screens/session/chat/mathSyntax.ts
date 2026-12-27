import type MarkdownIt from "markdown-it";

const delimiters = [
  { open: "$$", close: "$$", display: true },
  { open: "\\[", close: "\\]", display: true },
  { open: "\\(", close: "\\)", display: false },
  { open: "$", close: "$", display: false },
];

// null stops the search at another construct. -1 continues on the next display line.

function closingAt(src: string, start: number, end: number, { open, close }: typeof delimiters[number]) {
  for (let pos = start; pos < end; pos++) {
    if (pos + close.length <= end && src.startsWith(close, pos)) return pos;
    if (src[pos] === "`" || (open !== close && src.startsWith(open, pos))) return null;
    if (src[pos] === "\\") pos++;
  }
  return -1;
}

/** Claim TeX before Markdown escapes, emphasis and link detection can change its source. */
export function mathSyntax(md: InstanceType<typeof MarkdownIt>) {
  md.inline.ruler.before("escape", "math", (state, silent) => {
    const { src, pos, posMax } = state;
    const pair = delimiters.find(d => src.startsWith(d.open, pos));
    if (!pair) return false;
    const { open, close, display } = pair;
    const start = pos + open.length;
    if (open === "$" && (src[pos - 1] === "$" || /\s/.test(src[start] ?? ""))) return false;
    const end = closingAt(src, start, posMax, pair);
    if (end === null || end <= start) return false;
    if (open === "$" && (/\s/.test(src[end - 1]!) || /[\d$]/.test(src[end + 1] ?? ""))) return false;
    if (!silent) {
      const token = state.push("math", "", 0);
      token.content = src.slice(pos, end + close.length);
      token.markup = open;
      token.block = display;
    }
    state.pos = end + close.length;
    return true;
  });

  // A display can contain blank lines, indentation and Markdown-looking operators.
  md.block.ruler.before("fence", "math", (state, first, limit, silent) => {
    if (state.sCount[first]! - state.blkIndent >= 4) return false;
    const start = state.bMarks[first]! + state.tShift[first]!;
    const pair = delimiters.find(d => d.display && state.src.startsWith(d.open, start));
    if (!pair) return false;
    for (let line = first; line < limit; line++) {
      if (!state.isEmpty(line) && state.sCount[line]! < state.blkIndent) break;
      const from = line === first ? start + pair.open.length : state.bMarks[line]! + state.tShift[line]!;
      const end = closingAt(state.src, from, state.eMarks[line]!, pair);
      if (end === null) return false;
      if (end < 0) continue;
      if (state.src.slice(end + pair.close.length, state.eMarks[line]).trim()) return false;
      if (silent) return true;
      const token = state.push("math", "", 0);
      token.map = [first, line + 1];
      token.content = state.getLines(first, line + 1, state.blkIndent, false).trim();
      token.markup = pair.open;
      state.line = line + 1;
      return true;
    }
    return false;
  }, { alt: ["paragraph", "reference", "blockquote", "list"] });

  md.renderer.rules.math = (tokens, idx) => {
    const token = tokens[idx]!;
    const mode = token.block ? "display" : "inline";
    return '<span data-math="' + mode + '" data-trim="' + token.markup.length + '">' +
      md.utils.escapeHtml(token.content) + "</span>";
  };
}
