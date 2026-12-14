import { globalStyle, style } from "@vanilla-extract/css";
import { neutral, vars } from "../../shared/tokens/theme.css";

const { color, space, control, font, radius } = vars;


export const page = style({
  minHeight: "100%",
  display: "flex",
  justifyContent: "center",
  alignItems: "flex-start",
  padding: `max(${space.lg}, env(safe-area-inset-top)) ${space.lg} max(${space.lg}, env(safe-area-inset-bottom))`,
  overflowY: "auto",
});
export const card = style({
  width: "min(420px, 100%)",
  marginTop: "8vh",
  display: "flex",
  flexDirection: "column",
  gap: space.md,
  padding: space.lg,
  background: color.surface,
  border: `1px solid ${neutral.border}`,
  borderRadius: radius.panel,
});
globalStyle(`${card} h1`, { margin: 0, fontSize: font.size.lg });
globalStyle(`${card} h2`, {
  margin: 0,
  fontSize: font.size.md,
  fontWeight: 600,
});
globalStyle(`${card} p, ${card} ol`, {
  margin: 0,
  color: color.textMuted,
  fontSize: font.size.sm,
  lineHeight: 1.5,
});
globalStyle(`${card} ol`, { paddingLeft: "1.2em" });
globalStyle(`${card} button, ${card} input`, {
  minHeight: control.touchTarget,
  fontSize: font.size.lg,
  fontFamily: "inherit",
  color: color.text,
  background: color.bg,
  border: `1px solid ${neutral.border}`,
  borderRadius: radius.md,
  padding: `0 ${space.md}`,
});
globalStyle(`${card} button:disabled`, { opacity: 0.5 });
globalStyle(`${card} input:focus-visible, ${card} button:focus-visible`, {
  outline: `2px solid ${control.focus}`,
  outlineOffset: 1,
});
export const form = style({
  display: "flex",
  flexDirection: "column",
  gap: space.sm,
});
globalStyle(`${form} label`, {
  display: "flex",
  flexDirection: "column",
  gap: space.xs,
  fontSize: font.size.sm,
});
export const primary = style({});
globalStyle(`${card} button.${primary}`, {
  background: color.accentCalm,
  color: control.ink,
  borderColor: color.accentCalm,
  fontWeight: 600,
});
export const danger = style({ color: color.danger });
