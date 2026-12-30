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
