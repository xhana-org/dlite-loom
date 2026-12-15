import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, font, radius, space, stroke } = vars;

const border = stroke[1] + " solid " + color.border;
export const screen = style({
  display: "flex",
  flexDirection: "column",
  height: "100%",
  minHeight: 0,
  background: color.bg,
});
export const settings = style({
  display: "grid",
  gridTemplateColumns: "auto minmax(0,1fr)",
  gap: `${space[2]} ${space[3]}`,
  alignItems: "center",
  padding: `${space[3]} 4%`,
  borderBottom: border,
  borderTop: border,
  background: color.surface,
  fontSize: font.size.xs,
});
globalStyle(settings + " > label", {
  color: color.textMuted,
  whiteSpace: "nowrap",
});
export const row = style({
  display: "flex",
  gap: space[2],
  alignItems: "center",
  flexWrap: "wrap",
  minWidth: 0,
});
export const path = style({
  fontFamily: font.family.mono,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  minWidth: 0,
  flex: "0 1 auto",
});
export const track = style({
  color: color.textMuted,
  fontVariantNumeric: "tabular-nums",
});
export const notice = style({
  margin: `${space[2]} 4% 0`,
  padding: `${space[2]} ${space[3]}`,
  border: `${stroke[1]} solid ${color.danger}`,
  borderRadius: radius.sm,
  color: color.danger,
  whiteSpace: "pre-wrap",
  fontFamily: font.family.mono,
  fontSize: font.size.xs,
  display: "flex",
  gap: space[2],
});
export const empty = style({ color: color.textMuted, padding: space[3] });
export const problem = style({ flex: 1 });
