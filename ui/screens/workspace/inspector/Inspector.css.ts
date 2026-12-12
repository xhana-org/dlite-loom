import { style, globalStyle } from "@vanilla-extract/css";
import { vars as v } from "../../../shared/tokens/theme.css";
const p = v.space;
export const section = style({
  display: "grid",
  gridTemplateColumns: "minmax(0,1fr)",
  gap: p.md,
  padding: p.md,
  borderBottom: `1px solid ${v.color.border}`,
});
export const row = style({ display: "flex", alignItems: "center", gap: p.xs });
export const item = style({
  display: "grid",
  gap: p.xs,
  gridTemplateColumns: "minmax(0,1fr)",
  fontSize: v.font.size.sm,
});
globalStyle(`${section} label`, {
  display: "grid",
  gap: p.xs,
  color: v.color.textMuted,
  fontSize: v.font.size.sm,
});
globalStyle(`${section} button`, {
  overflow: "hidden",
  textOverflow: "ellipsis",
});
globalStyle(`${row} button`, { padding: `${p.xs} ${p.sm}` });
export const script = style({
  minHeight: "7em",
  resize: "vertical",
  selectors: { "textarea&": { fontFamily: v.font.family.mono } },
});
export const danger = style({
  selectors: { "button&:enabled": { color: v.color.danger } },
});
