/** Semantic syntax kinds (default foreground & punctuation are intentionally omitted), in the order the host names them:
 * a span's kind travels as its place here (`loom_tree_sitter::Kind`). */
export const SYNTAX_KINDS = ["link", "string", "comment", "constant", "keyword", "parameter", "function", "inserted", "deleted", "changed"] as const;

export type SyntaxKind = typeof SYNTAX_KINDS[number];

/** Compact syntax span within a single line (UTF-16 offsets, ready for CSS.highlights). */
export interface SyntaxSpan {
  /** Inclusive start offset in the line string. */
  start: number;
  /** Exclusive end offset in the line string. */
  end: number;
  /** Semantic token kind (never default foreground or punctuation). */
  kind: SyntaxKind;
}

/** The host's lines of `[start, end, kind]` triples laid flat, as spans. */
export function decodeSpans(lines: readonly (readonly number[])[]): SyntaxSpan[][] {
  return lines.map(flat => {
    const spans: SyntaxSpan[] = [];
    for (let i = 0; i + 2 < flat.length; i += 3) {
      const kind = SYNTAX_KINDS[flat[i + 2]!];
      if (kind) spans.push({ start: flat[i]!, end: flat[i + 1]!, kind });
    }
    return spans;
  });
}
