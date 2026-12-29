import type { SyntaxKind } from "../syntaxKinds";
import { vars } from "./theme.css";

export type { SyntaxKind };

const { color, git, palette } = vars;

/** Semantic syntax kind → theme color token. Used by both `::highlight(syn-*)` and `[data-syntax]` fallbacks. */
export const syntaxKindColors: Record<SyntaxKind, string> = {
  link: color.accent,
  string: palette.mint,
  comment: color.textMuted,
  constant: color.accent,
  keyword: color.danger,
  parameter: palette.gold,
  function: palette.violet,
  inserted: git.added,
  deleted: git.removed,
  changed: palette.gold,
};

/** Legacy Shiki css-variables map kept for standalone Shiki views (e.g. skillBake/document/Code.tsx). */
export const syntaxColors: Record<string, string> = {
  "var(--shiki-foreground)": color.text,
  "var(--shiki-token-link)": color.accent,
  "var(--shiki-token-string)": palette.mint,
  "var(--shiki-token-comment)": color.textMuted,
  "var(--shiki-token-constant)": color.accent,
  "var(--shiki-token-keyword)": color.danger,
  "var(--shiki-token-parameter)": palette.gold,
  "var(--shiki-token-function)": palette.violet,
  "var(--shiki-token-string-expression)": palette.mint,
  "var(--shiki-token-punctuation)": color.text,
  "var(--shiki-token-inserted)": git.added,
  "var(--shiki-token-deleted)": git.removed,
  "var(--shiki-token-changed)": palette.gold,
};
