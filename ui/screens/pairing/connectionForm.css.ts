import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, space, size, stroke, container } = vars;


export const page = style({
  height: "100%",
  display: "flex",
  justifyContent: "center",
  alignItems: "flex-start",
  padding: `max(${space[5]}, env(safe-area-inset-top)) ${space[5]} max(${space[5]}, env(safe-area-inset-bottom))`,
  overflowY: "auto",
});
export const card = style({
  width: `min(100%, ${container.md})`,
  marginTop: "8vh",
  display: "flex",
  flexDirection: "column",
  gap: space[3],
  padding: space[5],
  background: color.surface,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius["3xl"],
});
globalStyle(`${card} h1`, { margin: 0, fontSize: font.size.base });
globalStyle(`${card} h2`, {
  margin: 0,
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
});
globalStyle(`${card} p, ${card} ol`, {
  margin: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});
globalStyle(`${card} ol`, { paddingLeft: "1.2em" });
globalStyle(`${card} button, ${card} input`, {
  minHeight: size[12],
  fontSize: font.size.base,
  fontFamily: "inherit",
  color: color.text,
  background: color.bg,
  border: `${stroke[1]} solid ${color.border}`,
  borderRadius: radius.lg,
  padding: `0 ${space[3]}`,
});
globalStyle(`${card} button:disabled`, { opacity: 0.5 });
globalStyle(`${card} input:focus-visible, ${card} button:focus-visible`, {
  outline: `${stroke[2]} solid ${color.focus}`,
  outlineOffset: stroke[1],
});
export const form = style({
  display: "flex",
  flexDirection: "column",
  gap: space[2],
});
globalStyle(`${form} label`, {
  display: "flex",
  flexDirection: "column",
  gap: space[1],
  fontSize: font.size.xs,
});
export const primary = style({});
globalStyle(`${card} button.${primary}`, {
  background: color.accent,
  color: color.ink,
  borderColor: color.accent,
  fontWeight: font.weight.semibold,
});
export const danger = style({ color: color.danger });
