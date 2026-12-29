/** Engine-neutral semantic syntax kinds (default foreground & punctuation are intentionally omitted). */
export type SyntaxKind =
  | "link"
  | "string"
  | "comment"
  | "constant"
  | "keyword"
  | "parameter"
  | "function"
  | "inserted"
  | "deleted"
  | "changed";

/** Compact syntax span within a single line (UTF-16 offsets, ready for CSS.highlights & future Rust IPC). */
export interface SyntaxSpan {
  /** Inclusive start offset in the line string. */
  start: number;
  /** Exclusive end offset in the line string. */
  end: number;
  /** Semantic token kind (never default foreground or punctuation). */
  kind: SyntaxKind;
}

/** Maps Shiki css-variables token names to semantic `SyntaxKind`. Unmapped tokens render in default text color. */
export const shikiColorToKind: Readonly<Record<string, SyntaxKind>> = {
  "var(--shiki-token-link)": "link",
  "var(--shiki-token-string)": "string",
  "var(--shiki-token-string-expression)": "string",
  "var(--shiki-token-comment)": "comment",
  "var(--shiki-token-constant)": "constant",
  "var(--shiki-token-keyword)": "keyword",
  "var(--shiki-token-parameter)": "parameter",
  "var(--shiki-token-function)": "function",
  "var(--shiki-token-inserted)": "inserted",
  "var(--shiki-token-deleted)": "deleted",
  "var(--shiki-token-changed)": "changed",
};
