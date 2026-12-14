import { globalStyle, style } from "@vanilla-extract/css";
import { vars } from "../../../shared/tokens/theme.css";

const { color, space, font, radius } = vars;

const border = "1px solid " + color.border;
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
  gap: `${space.sm} ${space.md}`,
  alignItems: "center",
  padding: `${space.md} 4%`,
  borderBottom: border,
  background: color.surface,
  fontSize: font.size.sm,
});
globalStyle(settings + " > label", {
  color: color.textMuted,
  whiteSpace: "nowrap",
});
export const row = style({
  display: "flex",
  gap: space.sm,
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
  margin: `${space.sm} 4% 0`,
  padding: `${space.sm} ${space.md}`,
  border: `1px solid ${color.danger}`,
  borderRadius: radius.sm,
  color: color.danger,
  whiteSpace: "pre-wrap",
  fontFamily: font.family.mono,
  fontSize: font.size.sm,
  display: "flex",
  gap: space.sm,
});
export const empty = style({ color: color.textMuted, padding: space.md });
export const problem = style({ flex: 1 });
