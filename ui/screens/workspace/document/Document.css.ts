import { style, globalStyle } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";
export const frame = style({ position: "relative", flex: 1, minHeight: 0 });
export const issues = style({
  color: v.color.danger,
  padding: v.space.sm,
  maxHeight: "30%",
  overflow: "auto",
});
export const code = style({});
export const input = style({});
globalStyle(`${frame} :is(pre,textarea)`, {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  margin: 0,
  padding: v.space.lg,
  fontFamily: v.font.family.mono,
  fontSize: v.font.size.md,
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
  caretColor: v.color.text,
  background: "transparent",
});
globalStyle(`${frame} pre[aria-hidden=true]`, { pointerEvents: "none" });
globalStyle(`${code} [data-color="#79B8FF" i]`, { color: v.color.accent });
globalStyle(`${code} [data-color="#9ECBFF" i]`, { color: v.color.mint });
globalStyle(`${code} [data-color="#F97583" i]`, { color: v.color.danger });
globalStyle(`${code} [data-color="#B392F0" i]`, { color: v.color.violet });
globalStyle(`${code} [data-color="#6A737D" i]`, { color: v.color.textMuted });

export const catalog = style({
  selectors: {
    "textarea&": {
      fontFamily: v.font.family.mono, tabSize: 4, resize: "none",
      border: "none", borderRadius: 0, lineHeight: 1.7, whiteSpace: "pre",
    },
  },
});
