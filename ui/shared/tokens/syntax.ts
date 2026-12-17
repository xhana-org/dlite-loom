import { vars } from "./theme.css";

const { color, git } = vars;

/** Shiki's css-variables theme tokens → theme colors. A code view applies them to `[data-syntax]` spans. */
export const syntaxColors: Record<string, string> = {
  "var(--shiki-foreground)": color.text,
  "var(--shiki-token-link)": color.accent,
  "var(--shiki-token-string)": color.mint,
  "var(--shiki-token-comment)": color.textMuted,
  "var(--shiki-token-constant)": color.accent,
  "var(--shiki-token-keyword)": color.danger,
  "var(--shiki-token-parameter)": color.gold,
  "var(--shiki-token-function)": color.violet,
  "var(--shiki-token-string-expression)": color.mint,
  "var(--shiki-token-punctuation)": color.text,
  "var(--shiki-token-inserted)": git.added,
  "var(--shiki-token-deleted)": git.removed,
  "var(--shiki-token-changed)": color.gold,
};
