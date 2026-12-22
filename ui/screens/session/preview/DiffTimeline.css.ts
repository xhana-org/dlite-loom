import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, space, stroke } = vars;
export const timeline = style({
  flex: 1, minHeight: 0, display: "flex", flexDirection: "column",
  color: color.textMuted, fontSize: font.size.xs,
});
export const viewport = style({
  flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain",
  overflowAnchor: "none", scrollbarGutter: "stable",
});
export const bar = style({
  display: "flex", alignItems: "center", justifyContent: "space-between",
  minHeight: space[8], gap: space[2], paddingInline: space[3],
  borderBottom: `${stroke[1]} solid ${color.border}`, overflowWrap: "anywhere",
});
export const latest = style({});
globalStyle(`button.${latest}${latest}`, {
  flexShrink: 0, color: color.accent, fontSize: font.size.xs, cursor: "pointer",
  background: color.surface, padding: `${space[1]} ${space[2]}`,
});
export const file = style({
  display: "flex", alignItems: "center", gap: space[2], fontVariantNumeric: "tabular-nums",
  padding: `${space[2]} ${space[3]}`, whiteSpace: "nowrap",
});
export const path = style({
  flex: 1, overflowWrap: "anywhere", whiteSpace: "normal", color: color.text, fontFamily: font.family.mono,
});
export const note = style({ margin: 0, padding: space[3], textAlign: "center" });
