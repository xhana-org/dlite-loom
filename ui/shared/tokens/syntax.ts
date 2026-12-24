import { vars } from "./theme.css";

const { color, git, palette } = vars;

/** Shiki's css-variables theme tokens → theme colors. A code view applies them to `[data-syntax]` spans. */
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
