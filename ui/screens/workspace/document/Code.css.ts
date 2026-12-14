import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, font } = vars;
export const frame = style({ position: "relative", flex: 1, minHeight: 0 });
export const code = style({});
const syntax = {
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
  "var(--shiki-token-inserted)": color.mint,
  "var(--shiki-token-deleted)": color.danger,
  "var(--shiki-token-changed)": color.gold,
};
for (const [token, color] of Object.entries(syntax)) {
  globalStyle(`${code} [data-syntax="${token}"]`, { color });
}
export const input = style({});
globalStyle(`${frame} :is(pre,textarea)`, {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  margin: 0,
  padding: space.lg,
  fontFamily: font.family.mono,
  fontSize: font.size.md,
  lineHeight: 1.65,
  whiteSpace: "pre",
  tabSize: 4,
  overflow: "auto",
  scrollbarGutter: "stable",
  border: 0,
  fontVariantLigatures: "none",
});
globalStyle(`${frame} textarea`, {
  resize: "none",
  color: "transparent",
  caretColor: color.text,
  background: "transparent",
});
globalStyle(`${frame} pre[aria-hidden=true]`, { pointerEvents: "none" });
