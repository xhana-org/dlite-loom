import { style } from "@vanilla-extract/css";
import { vars } from "../../shared/tokens/theme.css";

const { color, font, space, motion, stroke } = vars;
export const layout = style({
  height: "100%",
  display: "flex",
  flexDirection: "column",
});
export const slide = `${motion.duration.base} ${motion.ease.out}`;
export const bar = style({
  display: "flex",
  alignItems: "center",
  gap: space[2],
  padding: space[3],
  flexWrap: "wrap",
  background: color.surface,
  borderBottom: `${stroke[1]} solid ${color.border}`,
});
export const grow = style({
  flex: 1,
  minWidth: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
});
export const muted = style({ color: color.textMuted, fontSize: font.size.xs });
