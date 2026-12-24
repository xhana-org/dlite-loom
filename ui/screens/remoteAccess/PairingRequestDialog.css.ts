import { globalStyle, style } from "@vanilla-extract/css";
import { mix, tint } from "../../shared/tokens/color";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, radius, space, size } = vars;

export const body = style({
  display: "flex",
  flexDirection: "column",
  gap: space[3],
});

export const device = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1],
  padding: space[3],
  borderRadius: radius.xl,
  background: tint(color.bg, 60),
});
globalStyle(`${device} > b`, {
  fontSize: font.size.base,
  fontWeight: font.weight.semibold,
  overflowWrap: "anywhere",
});
globalStyle(`${device} > span`, {
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

export const scope = style({
  display: "flex",
  flexDirection: "column",
  gap: space[1.5],
});
export const scopeRow = style({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: space[3],
});
globalStyle(`${scopeRow} > b`, {
  fontSize: font.size.sm,
  fontWeight: font.weight.semibold,
});
export const hint = style({
  margin: 0,
  color: color.textMuted,
  fontSize: font.size.xs,
  lineHeight: 1.5,
});

export const failure = style({
  margin: 0,
  color: color.danger,
  fontSize: font.size.xs,
});

export const actions = style({
  display: "grid",
  gridAutoFlow: "column",
  gridAutoColumns: "minmax(0,1fr)",
  gap: space[2],
  marginTop: space[3],
});
globalStyle(`${actions} > button`, {
  height: size[10],
  paddingInline: space[3],
  border: 0,
  borderRadius: radius.full,
  background: tint(color.text, 6),
  color: color.textMuted,
  fontSize: font.size.sm,
  fontWeight: font.weight.medium,
  cursor: "pointer",
});
globalStyle(`${actions} > button:hover:enabled`, {
  background: tint(color.text, 9),
  color: color.text,
});
globalStyle(`${actions} > button[data-primary]`, {
  background: color.accent,
  color: color.onAccent,
  fontWeight: font.weight.semibold,
});
globalStyle(`${actions} > button[data-primary]:hover:enabled`, {
  background: mix(color.text, 14, color.accent),
  color: color.onAccent,
});
globalStyle(`${actions} > button:disabled`, {
  opacity: 0.5,
  cursor: "default",
});
